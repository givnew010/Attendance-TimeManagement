using AttendanceSystem.Application.Abstractions;
using AttendanceSystem.Domain.Entities;
using AttendanceSystem.Domain.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace AttendanceSystem.BackgroundWorkers;

/// <summary>
/// خدمة خلفية لمزامنة الأجهزة بتدرج زمني (Exponential Backoff: 1م، 5م، 15م) وعزل الأخطاء (BE-09)
/// </summary>
public sealed class DeviceSyncBackgroundWorker : BackgroundService
{
    private static readonly TimeSpan[] BackoffSchedule =
    {
        TimeSpan.FromMinutes(1),
        TimeSpan.FromMinutes(5),
        TimeSpan.FromMinutes(15),
    };

    private readonly IServiceProvider _services;
    private readonly ILogger<DeviceSyncBackgroundWorker> _logger;

    public DeviceSyncBackgroundWorker(IServiceProvider services, ILogger<DeviceSyncBackgroundWorker> logger)
    {
        _services = services;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await ProcessDueJobsAsync(stoppingToken);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "خطأ عام أثناء دورة معالجة مهام المزامنة الخلفية.");
            }
            await Task.Delay(TimeSpan.FromSeconds(30), stoppingToken);
        }
    }

    private async Task ProcessDueJobsAsync(CancellationToken ct)
    {
        using var scope = _services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<IAttendanceDbContext>();
        var adapter = scope.ServiceProvider.GetRequiredService<IDeviceAdapter>();
        var protector = scope.ServiceProvider.GetRequiredService<IConnectionConfigProtector>();

        var now = DateTime.UtcNow;
        var dueJobs = await db.IntegrationJobs
            .Where(j => (j.Status == IntegrationJobStatus.Queued || j.Status == IntegrationJobStatus.Retrying)
                        && (j.NextRetryAtUtc == null || j.NextRetryAtUtc <= now))
            .Take(20)
            .ToListAsync(ct);

        foreach (var job in dueJobs)
        {
            // عزل كل جهاز بحيث لا يؤثر فشل جهاز واحد على بقية الأجهزة أو سرعة الـ API
            try
            {
                job.Status = IntegrationJobStatus.Running;
                var device = await db.AttendanceDevices.FirstOrDefaultAsync(d => d.Id == job.DeviceId, ct);
                if (device is null) continue;

                var config = new DeviceConfig(
                    device.Id,
                    device.DeviceCode,
                    device.IpAddress,
                    device.ConnectionType.ToString(),
                    protector.Decrypt(device.EncryptedConnectionConfig));

                var health = await adapter.CheckConnectionAsync(config, ct);
                if (!health.IsOnline)
                    throw new InvalidOperationException(health.ErrorMessage ?? "تعذر الاتصال بالجهاز.");

                device.Status = DeviceStatus.Online;
                device.ClockDriftSeconds = health.ClockDriftSeconds;
                device.LastContactAtUtc = now;
                device.LastSyncAtUtc = now;

                job.Status = IntegrationJobStatus.Succeeded;
                job.FinishedAtUtc = DateTime.UtcNow;
                job.ErrorDetails = null;
            }
            catch (Exception ex)
            {
                job.ErrorDetails = ex.Message;
                job.FinishedAtUtc = DateTime.UtcNow;

                if (job.Attempt < BackoffSchedule.Length)
                {
                    job.NextRetryAtUtc = DateTime.UtcNow.Add(BackoffSchedule[job.Attempt - 1]);
                    job.Attempt++;
                    job.Status = IntegrationJobStatus.Retrying;
                }
                else
                {
                    job.Status = IntegrationJobStatus.Failed;
                    _logger.LogWarning("فشل دائم لمهمة المزامنة {JobId} للجهاز {DeviceId} بعد استنفاد المحاولات.", job.Id, job.DeviceId);
                }
            }
        }

        if (dueJobs.Count > 0)
            await db.SaveChangesAsync(ct);
    }
}
