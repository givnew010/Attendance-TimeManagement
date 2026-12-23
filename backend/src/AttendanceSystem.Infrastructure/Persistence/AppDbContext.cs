using AttendanceSystem.Application.Abstractions;
using AttendanceSystem.Domain.Entities;
using AttendanceSystem.Domain.Enums;
using AttendanceSystem.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;

namespace AttendanceSystem.Infrastructure.Persistence;

/// <summary>
/// سياق EF Core مع القيود الفريدة والفهارس، وGlobal Query Filter لعزل النطاق التنظيمي (BE-02, BE-03, BE-14)
/// </summary>
public sealed class AppDbContext : DbContext, IAttendanceDbContext
{
    private readonly ICurrentUserContext _currentUser;

    public AppDbContext(DbContextOptions<AppDbContext> options, ICurrentUserContext currentUser)
        : base(options)
    {
        _currentUser = currentUser;
    }

    public DbSet<Company> Companies => Set<Company>();
    public DbSet<Branch> Branches => Set<Branch>();
    public DbSet<Department> Departments => Set<Department>();
    public DbSet<Employee> Employees => Set<Employee>();
    public DbSet<EmployeeTransferHistory> EmployeeTransferHistories => Set<EmployeeTransferHistory>();
    public DbSet<EmployeeDeviceIdentity> EmployeeDeviceIdentities => Set<EmployeeDeviceIdentity>();
    public DbSet<AttendanceDevice> AttendanceDevices => Set<AttendanceDevice>();
    public DbSet<RawPunch> RawPunches => Set<RawPunch>();
    public DbSet<Shift> Shifts => Set<Shift>();
    public DbSet<ShiftBreak> ShiftBreaks => Set<ShiftBreak>();
    public DbSet<WorkSchedule> WorkSchedules => Set<WorkSchedule>();
    public DbSet<ScheduleDay> ScheduleDays => Set<ScheduleDay>();
    public DbSet<Holiday> Holidays => Set<Holiday>();
    public DbSet<AttendanceDay> AttendanceDays => Set<AttendanceDay>();
    public DbSet<AttendanceException> AttendanceExceptions => Set<AttendanceException>();
    public DbSet<LeaveRequest> LeaveRequests => Set<LeaveRequest>();
    public DbSet<PermissionRequest> PermissionRequests => Set<PermissionRequest>();
    public DbSet<OvertimeRecord> OvertimeRecords => Set<OvertimeRecord>();
    public DbSet<Approval> Approvals => Set<Approval>();
    public DbSet<AttendancePeriod> AttendancePeriods => Set<AttendancePeriod>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<IntegrationJob> IntegrationJobs => Set<IntegrationJob>();
    public DbSet<ApplicationUser> Users => Set<ApplicationUser>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        base.OnModelCreating(b);

        // القيود الفريدة المطلوبة في DoD (BE-02)
        b.Entity<Company>().HasIndex(x => x.Code).IsUnique();
        b.Entity<Branch>().HasIndex(x => x.Code).IsUnique();
        b.Entity<Department>(e =>
        {
            e.HasIndex(x => x.Code).IsUnique();
            e.HasOne(x => x.Parent).WithMany(x => x.Children).HasForeignKey(x => x.ParentId).OnDelete(DeleteBehavior.Restrict);
        });

        b.Entity<Employee>(e =>
        {
            e.HasIndex(x => x.EmployeeNo).IsUnique();
            e.HasIndex(x => new { x.BranchId, x.DepartmentId, x.Status });
            // Global Query Filter لعزل بيانات الفروع/الأقسام/الموظف على مستوى الخلفية (BE-03)
            e.HasQueryFilter(emp =>
                _currentUser.Role == UserRole.Admin ||
                _currentUser.Role == UserRole.HR ||
                _currentUser.Role == UserRole.Payroll ||
                _currentUser.Role == UserRole.Auditor ||
                (_currentUser.Role == UserRole.Supervisor &&
                    _currentUser.AuthorizedBranchIds.Contains(emp.BranchId) &&
                    (_currentUser.AuthorizedDepartmentIds.Count == 0 || _currentUser.AuthorizedDepartmentIds.Contains(emp.DepartmentId))) ||
                (_currentUser.Role == UserRole.Employee && emp.Id == _currentUser.EmployeeId));
        });

        b.Entity<EmployeeDeviceIdentity>(e =>
        {
            e.HasIndex(x => new { x.DeviceId, x.DeviceUserCode }).IsUnique();
        });

        b.Entity<AttendanceDevice>(e =>
        {
            e.HasIndex(x => x.DeviceCode).IsUnique();
            e.HasIndex(x => x.SerialNo).IsUnique();
        });

        b.Entity<RawPunch>(e =>
        {
            e.HasIndex(x => new { x.DeviceId, x.ExternalId }).IsUnique().HasFilter("[ExternalId] IS NOT NULL");
            e.HasIndex(x => new { x.DeviceId, x.DedupeHash }).IsUnique();
            e.HasIndex(x => x.PunchTimeUtc);
        });

        b.Entity<Shift>().HasIndex(x => new { x.Code, x.Version }).IsUnique();

        b.Entity<AttendanceDay>(e =>
        {
            e.HasIndex(x => new { x.EmployeeId, x.WorkDate }).IsUnique();
            e.HasQueryFilter(day =>
                _currentUser.Role == UserRole.Admin ||
                _currentUser.Role == UserRole.HR ||
                _currentUser.Role == UserRole.Payroll ||
                _currentUser.Role == UserRole.Auditor ||
                (_currentUser.Role == UserRole.Supervisor &&
                    _currentUser.AuthorizedBranchIds.Contains(day.BranchId) &&
                    (_currentUser.AuthorizedDepartmentIds.Count == 0 || _currentUser.AuthorizedDepartmentIds.Contains(day.DepartmentId))) ||
                (_currentUser.Role == UserRole.Employee && day.EmployeeId == _currentUser.EmployeeId));
        });

        b.Entity<AttendancePeriod>().HasIndex(x => x.Code).IsUnique();
        b.Entity<ApplicationUser>().HasIndex(x => x.Username).IsUnique();
        b.Entity<RefreshToken>().HasIndex(x => x.TokenHash).IsUnique();
    }

    public override async Task<int> SaveChangesAsync(CancellationToken ct = default)
    {
        // حارس منع تعديل/حذف RawPunch وAuditLog (Immutable Append-Only)
        foreach (var entry in ChangeTracker.Entries())
        {
            if ((entry.Entity is RawPunch || entry.Entity is AuditLog) &&
                (entry.State == EntityState.Modified || entry.State == EntityState.Deleted))
            {
                throw new ImmutableEntityException(entry.Entity.GetType().Name);
            }

            // حارس منع تعديل AttendanceDay داخل فترة مقفلة (BE-14: 409 Conflict)
            if (entry.Entity is AttendanceDay day &&
                (entry.State == EntityState.Added || entry.State == EntityState.Modified || entry.State == EntityState.Deleted))
            {
                var closed = await AttendancePeriods.AnyAsync(
                    p => p.BranchId == day.BranchId && p.IsClosed && day.WorkDate >= p.FromDate && day.WorkDate <= p.ToDate, ct);
                if (closed)
                    throw new PeriodClosedException();
            }
        }

        return await base.SaveChangesAsync(ct);
    }
}
