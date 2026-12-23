using AttendanceSystem.Application.Abstractions;
using AttendanceSystem.DeviceIntegration;
using AttendanceSystem.Domain.Entities;
using AttendanceSystem.Domain.Enums;
using AttendanceSystem.Domain.Exceptions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AttendanceSystem.WebApi.Controllers;

[ApiController]
[Route("api/v1/punches")]
[Authorize(Roles = "Admin,HR")]
public sealed class PunchesController : ControllerBase
{
    private readonly IAttendanceDbContext _db;

    public PunchesController(IAttendanceDbContext db) => _db = db;

    public record BatchPunchItem(Guid DeviceId, string DeviceUserCode, DateTime PunchTimeUtc, PunchType PunchType, string? ExternalId);
    public record BatchPunchRequest(IReadOnlyList<BatchPunchItem> Punches);

    /// <summary>
    /// استقبال دفعة حركات خام مع منع التكرار Idempotent عبر ExternalId أو SHA-256 DedupeHash (BE-08)
    /// </summary>
    [HttpPost("batch")]
    public async Task<IActionResult> IngestBatch([FromBody] BatchPunchRequest request, CancellationToken ct)
    {
        var inserted = 0;
        var duplicates = 0;

        foreach (var item in request.Punches)
        {
            var hash = DedupeHashHelper.ComputeHash(item.DeviceId, item.DeviceUserCode, item.PunchTimeUtc, item.PunchType, item.ExternalId);
            var exists = await _db.RawPunches.AnyAsync(p =>
                (p.DeviceId == item.DeviceId && p.DedupeHash == hash) ||
                (!string.IsNullOrWhiteSpace(item.ExternalId) && p.DeviceId == item.DeviceId && p.ExternalId == item.ExternalId), ct);

            if (exists) { duplicates++; continue; }

            var identity = await _db.EmployeeDeviceIdentities
                .FirstOrDefaultAsync(i => i.DeviceUserCode == item.DeviceUserCode && (i.DeviceId == item.DeviceId || i.DeviceId == null), ct);

            _db.RawPunches.Add(new RawPunch
            {
                DeviceId = item.DeviceId,
                DeviceUserCode = item.DeviceUserCode,
                EmployeeId = identity?.EmployeeId,
                ExternalId = item.ExternalId,
                DedupeHash = hash,
                PunchTimeUtc = DateTime.SpecifyKind(item.PunchTimeUtc, DateTimeKind.Utc),
                LocalPunchTime = item.PunchTimeUtc,
                PunchType = item.PunchType,
                Source = PunchSource.Device,
                ReceivedAtUtc = DateTime.UtcNow,
            });
            inserted++;
        }

        await _db.SaveChangesAsync(ct);
        return Ok(new { insertedCount = inserted, duplicateCount = duplicates });
    }
}

[ApiController]
[Route("api/v1/periods")]
[Authorize(Roles = "Admin,HR")]
public sealed class PeriodsController : ControllerBase
{
    private readonly IAttendanceDbContext _db;
    private readonly ICurrentUserContext _currentUser;

    public PeriodsController(IAttendanceDbContext db, ICurrentUserContext currentUser)
    {
        _db = db;
        _currentUser = currentUser;
    }

    public record PeriodActionRequest(string Reason);

    /// <summary>
    /// إقفال فترة الحضور ومنع أي تعديل عليها بخطأ 409 Conflict (BE-14)
    /// </summary>
    [HttpPost("{id:guid}/close")]
    public async Task<IActionResult> ClosePeriod(Guid id, [FromBody] PeriodActionRequest body, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(body.Reason))
            return BadRequest(new ProblemDetails { Status = 400, Title = "السبب إلزامي", Detail = "يجب إدخال سبب واضح لإقفال الفترة." });

        var period = await _db.AttendancePeriods.FirstOrDefaultAsync(p => p.Id == id, ct);
        if (period is null) return NotFound();
        if (period.IsClosed) throw new PeriodClosedException("الفترة مقفلة مسبقاً.");

        _currentUser.PendingAuditReason = body.Reason;
        period.IsClosed = true;
        period.ClosedBy = _currentUser.UserId;
        period.ClosedAtUtc = DateTime.UtcNow;

        await _db.SaveChangesAsync(ct);
        return Ok(period);
    }

    [HttpPost("{id:guid}/reopen")]
    public async Task<IActionResult> ReopenPeriod(Guid id, [FromBody] PeriodActionRequest body, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(body.Reason))
            return BadRequest(new ProblemDetails { Status = 400, Title = "سبب إعادة الفتح إلزامي", Detail = "يجب توثيق سبب إعادة فتح الفترة المقفلة." });

        var period = await _db.AttendancePeriods.FirstOrDefaultAsync(p => p.Id == id, ct);
        if (period is null) return NotFound();

        _currentUser.PendingAuditReason = body.Reason;
        period.IsClosed = false;
        period.ReopenedReason = body.Reason;
        await _db.SaveChangesAsync(ct);
        return Ok(period);
    }
}

[ApiController]
[Route("api/v1/reports")]
[Authorize(Roles = "Admin,HR,Payroll,Auditor")]
public sealed class ReportsController : ControllerBase
{
    private readonly IAttendanceDbContext _db;
    private readonly ICurrentUserContext _currentUser;

    public ReportsController(IAttendanceDbContext db, ICurrentUserContext currentUser)
    {
        _db = db;
        _currentUser = currentUser;
    }

    /// <summary>
    /// تصدير ملخص الرواتب للفترات المعتمدة والمقفلة فقط مع التسجيل في AuditLog (BE-15)
    /// </summary>
    [HttpGet("payroll-export")]
    public async Task<IActionResult> ExportPayroll([FromQuery] Guid periodId, CancellationToken ct)
    {
        var period = await _db.AttendancePeriods.FirstOrDefaultAsync(p => p.Id == periodId, ct);
        if (period is null) return NotFound();
        if (!period.IsClosed)
            return Conflict(new ProblemDetails
            {
                Status = 409,
                Title = "الفترة غير مقفلة",
                Detail = "لا يُسمح بتصدير ملف الرواتب إلا للفترات المعتمدة والمقفلة فقط.",
            });

        var days = await _db.AttendanceDays
            .Where(d => d.BranchId == period.BranchId && d.WorkDate >= period.FromDate && d.WorkDate <= period.ToDate)
            .GroupBy(d => d.EmployeeId)
            .Select(g => new
            {
                EmployeeId = g.Key,
                WorkedMinutes = g.Sum(x => x.WorkedMinutes),
                LateMinutes = g.Sum(x => x.LateMinutes),
                EarlyOutMinutes = g.Sum(x => x.EarlyOutMinutes),
                OvertimeMinutes = g.Sum(x => x.OvertimeMinutes),
                AbsentDays = g.Count(x => x.Status == AttendanceDayStatus.Absent),
                LeaveDays = g.Count(x => x.Status == AttendanceDayStatus.OnLeave),
            })
            .ToListAsync(ct);

        _db.AuditLogs.Add(new AuditLog
        {
            ActorId = _currentUser.UserId,
            Action = "ExportPayrollReport",
            EntityName = nameof(AttendancePeriod),
            EntityId = period.Id.ToString(),
            Reason = $"تصدير ملخص رواتب الفترة المقفلة {period.Code}",
            IpAddress = _currentUser.IpAddress,
        });
        await _db.SaveChangesAsync(ct);

        return Ok(new { period = period.Code, rows = days });
    }
}
