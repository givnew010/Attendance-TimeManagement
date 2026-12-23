using System.Text;
using System.Threading.RateLimiting;
using AttendanceSystem.Application.Abstractions;
using AttendanceSystem.BackgroundWorkers;
using AttendanceSystem.DeviceIntegration;
using AttendanceSystem.Domain.Exceptions;
using AttendanceSystem.Domain.Services;
using AttendanceSystem.Infrastructure.Persistence;
using AttendanceSystem.Infrastructure.Security;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;

var builder = WebApplication.CreateBuilder(args);

// ProblemDetails (RFC 7807) الموحد (BE-01)
builder.Services.AddProblemDetails();
builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(opt =>
{
    opt.SwaggerDoc("v1", new OpenApiInfo { Title = "Attendance & Time Management API", Version = "v1" });
    opt.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        In = ParameterLocation.Header,
        Name = "Authorization",
        Type = SecuritySchemeType.Http,
        Scheme = "Bearer",
        BearerFormat = "JWT",
    });
});

// Rate Limiting لحماية نقاط المصادقة من التخمين (BE-03)
builder.Services.AddRateLimiter(opt =>
{
    opt.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    opt.AddFixedWindowLimiter("auth", limiter =>
    {
        limiter.PermitLimit = 10;
        limiter.Window = TimeSpan.FromMinutes(1);
        limiter.QueueLimit = 0;
    });
});

// JWT Bearer Authentication
var jwtSecret = builder.Configuration["Jwt:SecretKey"] ?? throw new InvalidOperationException("يجب ضبط Jwt:SecretKey عبر متغيرات البيئة.");
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(opt =>
    {
        opt.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = builder.Configuration["Jwt:Issuer"] ?? "MadarAttendance",
            ValidAudience = builder.Configuration["Jwt:Audience"] ?? "MadarAttendanceClient",
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSecret)),
        };
    });
builder.Services.AddAuthorization();

// Dependency Injection لجميع الطبقات
builder.Services.AddHttpContextAccessor();
builder.Services.AddSingleton<AttendanceEngine>();
builder.Services.AddSingleton<IPasswordHasher, PasswordHasherService>();
builder.Services.AddSingleton<IConnectionConfigProtector>(
    new AesConnectionConfigProtector(builder.Configuration["Security:ConfigKey"] ?? throw new InvalidOperationException("يجب ضبط Security:ConfigKey.")));
builder.Services.AddHttpClient<IDeviceAdapter, StandardPushPullDeviceAdapter>();
builder.Services.AddScoped<AuditSaveChangesInterceptor>();
builder.Services.AddDbContext<AppDbContext>((sp, opt) =>
{
    opt.UseSqlServer(builder.Configuration.GetConnectionString("DefaultConnection"));
    opt.AddInterceptors(sp.GetRequiredService<AuditSaveChangesInterceptor>());
});
builder.Services.AddScoped<IAttendanceDbContext>(sp => sp.GetRequiredService<AppDbContext>());
builder.Services.AddHostedService<DeviceSyncBackgroundWorker>();

var app = builder.Build();

// معالجة الاستثناءات الموحدة بصيغة RFC 7807 (PeriodClosedException -> 409 Conflict)
app.UseExceptionHandler(handler =>
{
    handler.Run(async context =>
    {
        var ex = context.Features.Get<IExceptionHandlerFeature>()?.Error;
        var status = ex switch
        {
            PeriodClosedException => StatusCodes.Status409Conflict,
            ImmutableEntityException => StatusCodes.Status409Conflict,
            UnauthorizedAccessException => StatusCodes.Status403Forbidden,
            _ => StatusCodes.Status500InternalServerError,
        };
        context.Response.StatusCode = status;
        await context.Response.WriteAsJsonAsync(new ProblemDetails
        {
            Status = status,
            Title = status == 409 ? "تعارض في حالة السجل أو الفترة" : "خطأ أثناء معالجة الطلب",
            Detail = ex?.Message ?? "حدث خطأ غير متوقع.",
            Instance = context.Request.Path,
        });
    });
});

app.UseSwagger();
app.UseSwaggerUI();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.Run();
