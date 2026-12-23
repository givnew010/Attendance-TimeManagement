using System.Text.Json;
using AttendanceSystem.Application.Abstractions;
using AttendanceSystem.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace AttendanceSystem.Infrastructure.Persistence;

/// <summary>
/// معترض SaveChanges التلقائي لتسجيل القيم قبل/بعد في AuditLog غير القابل للتعديل (BE-04)
/// </summary>
public sealed class AuditSaveChangesInterceptor : SaveChangesInterceptor
{
    private static readonly HashSet<Type> AuditedTypes = new()
    {
        typeof(Employee),
        typeof(Shift),
        typeof(AttendanceDay),
        typeof(AttendanceException),
        typeof(AttendancePeriod),
        typeof(LeaveRequest),
        typeof(PermissionRequest),
        typeof(Approval),
    };

    private readonly ICurrentUserContext _currentUser;

    public AuditSaveChangesInterceptor(ICurrentUserContext currentUser)
    {
        _currentUser = currentUser;
    }

    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData eventData,
        InterceptionResult<int> result,
        CancellationToken cancellationToken = default)
    {
        var context = eventData.Context;
        if (context is null) return base.SavingChangesAsync(eventData, result, cancellationToken);

        var logs = new List<AuditLog>();
        foreach (var entry in context.ChangeTracker.Entries())
        {
            if (!AuditedTypes.Contains(entry.Entity.GetType())) continue;
            if (entry.State is EntityState.Detached or EntityState.Unchanged) continue;

            var before = entry.State == EntityState.Added
                ? null
                : JsonSerializer.Serialize(entry.OriginalValues.Properties.ToDictionary(p => p.Name, p => entry.OriginalValues[p]));
            var after = entry.State == EntityState.Deleted
                ? null
                : JsonSerializer.Serialize(entry.CurrentValues.Properties.ToDictionary(p => p.Name, p => entry.CurrentValues[p]));

            var entityId = (entry.Entity as BaseEntity)?.Id.ToString() ?? string.Empty;
            logs.Add(new AuditLog
            {
                ActorId = _currentUser.UserId,
                Action = $"{entry.State}_{entry.Entity.GetType().Name}",
                EntityName = entry.Entity.GetType().Name,
                EntityId = entityId,
                BeforeJson = before,
                AfterJson = after,
                Reason = _currentUser.PendingAuditReason ?? "تحديث تشغيلي عبر النظام",
                IpAddress = _currentUser.IpAddress,
                CreatedAtUtc = DateTime.UtcNow,
            });
        }

        if (logs.Count > 0)
        {
            context.Set<AuditLog>().AddRange(logs);
        }

        return base.SavingChangesAsync(eventData, result, cancellationToken);
    }
}
