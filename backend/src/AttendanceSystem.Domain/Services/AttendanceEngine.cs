using AttendanceSystem.Domain.Entities;
using AttendanceSystem.Domain.Enums;
using AttendanceSystem.Domain.Exceptions;

namespace AttendanceSystem.Domain.Services;

public record EnginePunchInput(Guid Id, DateTime PunchTimeUtc, PunchType PunchType);
public record EngineRequestInput(string Category, DateTime FromUtc, DateTime ToUtc, string Label);
public record EngineExceptionOutput(ExceptionType ExceptionType, string Description);

public record AttendanceEngineInput(
    Guid EmployeeId,
    DateOnly WorkDate,
    TimeZoneInfo BranchTimeZone,
    Shift? Shift,
    bool IsRestDay,
    bool IsHoliday,
    bool IsPeriodClosed,
    bool EvaluationWindowEnded,
    IReadOnlyList<EnginePunchInput> Punches,
    IReadOnlyList<EngineRequestInput> ApprovedRequests,
    int DoublePunchThresholdSeconds = 120);

public record AttendanceEngineOutput(
    DateOnly WorkDate,
    Guid? ShiftId,
    int PolicyVersion,
    DateTime? FirstInUtc,
    DateTime? LastOutUtc,
    int WorkedMinutes,
    int LateMinutes,
    int EarlyOutMinutes,
    int OvertimeMinutes,
    OvertimeApprovalStatus OvertimeApprovalStatus,
    int BreakMinutes,
    AttendanceDayStatus Status,
    IReadOnlyList<EngineExceptionOutput> Exceptions,
    int DedupedPunchCount);

/// <summary>
/// محرك احتساب الدوام النقي (BE-11) — دالة نقية Pure Function معزولة تماماً عن البنية التحتية
/// </summary>
public sealed class AttendanceEngine
{
    public AttendanceEngineOutput Evaluate(AttendanceEngineInput input)
    {
        // 1. حارس إقفال الفترة
        if (input.IsPeriodClosed)
            throw new PeriodClosedException();

        var exceptions = new List<EngineExceptionOutput>();
        var shift = input.Shift;
        var hasShift = shift is not null && !input.IsRestDay;
        var policyVersion = shift?.Version ?? 0;

        DateTime windowStartUtc;
        DateTime windowEndUtc;
        DateTime shiftStartUtc = default;
        DateTime shiftEndUtc = default;

        if (shift is not null)
        {
            var localStart = input.WorkDate.ToDateTime(shift.StartTime, DateTimeKind.Unspecified);
            var endDate = shift.CrossesMidnight ? input.WorkDate.AddDays(1) : input.WorkDate;
            var localEnd = endDate.ToDateTime(shift.EndTime, DateTimeKind.Unspecified);
            if (localEnd <= localStart) localEnd = localEnd.AddDays(1);

            shiftStartUtc = TimeZoneInfo.ConvertTimeToUtc(localStart, input.BranchTimeZone);
            shiftEndUtc = TimeZoneInfo.ConvertTimeToUtc(localEnd, input.BranchTimeZone);
            windowStartUtc = shiftStartUtc.AddMinutes(-shift.EarlyWindowMinutes);
            windowEndUtc = shiftEndUtc.AddMinutes(shift.LateWindowMinutes);
        }
        else
        {
            windowStartUtc = TimeZoneInfo.ConvertTimeToUtc(input.WorkDate.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified), input.BranchTimeZone);
            windowEndUtc = TimeZoneInfo.ConvertTimeToUtc(input.WorkDate.ToDateTime(TimeOnly.MaxValue, DateTimeKind.Unspecified), input.BranchTimeZone);
        }

        // 3. فرز الحركات ودمج المكررات السريعة (< دقيقتين)
        var sorted = input.Punches
            .Where(p => p.PunchTimeUtc >= windowStartUtc && p.PunchTimeUtc <= windowEndUtc)
            .OrderBy(p => p.PunchTimeUtc)
            .ToList();

        var cleaned = new List<EnginePunchInput>();
        var deduped = 0;
        foreach (var punch in sorted)
        {
            if (cleaned.Count > 0 && Math.Abs((punch.PunchTimeUtc - cleaned[^1].PunchTimeUtc).TotalSeconds) < input.DoublePunchThresholdSeconds)
            {
                deduped++;
                exceptions.Add(new EngineExceptionOutput(
                    ExceptionType.DoublePunch,
                    $"حركة مزدوجة متقاربة خلال أقل من {input.DoublePunchThresholdSeconds} ثانية."));
                continue;
            }
            cleaned.Add(punch);
        }

        // 2. العطل الرسمية والإجازات والمأموريات
        if (input.IsHoliday && cleaned.Count == 0)
            return Empty(input.WorkDate, shift?.Id, policyVersion, AttendanceDayStatus.Holiday, exceptions, deduped);

        var approvedLeaves = input.ApprovedRequests.Where(r => r.Category == "Leave").ToList();
        if (approvedLeaves.Count > 0)
        {
            if (cleaned.Count > 0)
            {
                exceptions.Add(new EngineExceptionOutput(ExceptionType.RequestConflict, $"تعارض حركة بصمة مع طلب إجازة معتمد ({approvedLeaves[0].Label})."));
                var first = cleaned[0].PunchTimeUtc;
                var last = cleaned.Count > 1 ? cleaned[^1].PunchTimeUtc : (DateTime?)null;
                var worked = last.HasValue ? Math.Max(0, (int)Math.Round((last.Value - first).TotalMinutes)) : 0;
                return new AttendanceEngineOutput(input.WorkDate, shift?.Id, policyVersion, first, last, worked, 0, 0, 0, OvertimeApprovalStatus.None, 0, AttendanceDayStatus.Exception, exceptions, deduped);
            }
            return Empty(input.WorkDate, shift?.Id, policyVersion, AttendanceDayStatus.OnLeave, exceptions, deduped);
        }

        if (input.ApprovedRequests.Any(r => r.Category == "Mission") && cleaned.Count == 0)
            return Empty(input.WorkDate, shift?.Id, policyVersion, AttendanceDayStatus.Mission, exceptions, deduped, shift?.RequiredWorkMinutes ?? 480);

        if (!hasShift || shift is null)
        {
            if (cleaned.Count > 0)
            {
                exceptions.Add(new EngineExceptionOutput(ExceptionType.UnscheduledWork, "حركات بصمة في يوم راحة أو بدون وردية."));
                return new AttendanceEngineOutput(input.WorkDate, null, 0, cleaned[0].PunchTimeUtc, cleaned.Count > 1 ? cleaned[^1].PunchTimeUtc : null, 0, 0, 0, 0, OvertimeApprovalStatus.None, 0, AttendanceDayStatus.Exception, exceptions, deduped);
            }
            return Empty(input.WorkDate, null, 0, AttendanceDayStatus.RestDay, exceptions, deduped);
        }

        if (cleaned.Count == 0)
        {
            if (!input.EvaluationWindowEnded)
                exceptions.Add(new EngineExceptionOutput(ExceptionType.MissingPunch, "لم تنتهِ نافذة المعالجة بعد."));
            return Empty(input.WorkDate, shift.Id, policyVersion, input.EvaluationWindowEnded ? AttendanceDayStatus.Absent : AttendanceDayStatus.Exception, exceptions, deduped);
        }

        // 4. منع اختلاق وقت مفقود عند وجود حركة وحيدة
        if (cleaned.Count == 1)
        {
            var only = cleaned[0];
            var isOut = only.PunchType == PunchType.CheckOut;
            exceptions.Add(new EngineExceptionOutput(ExceptionType.MissingPunch, isOut ? "حركة دخول مفقودة." : "حركة خروج مفقودة."));
            return new AttendanceEngineOutput(
                input.WorkDate, shift.Id, policyVersion,
                isOut ? null : only.PunchTimeUtc,
                isOut ? only.PunchTimeUtc : null,
                0, 0, 0, 0, OvertimeApprovalStatus.None, 0, AttendanceDayStatus.Exception, exceptions, deduped);
        }

        // 5. احتساب المؤشرات الزمنية
        var firstIn = cleaned[0].PunchTimeUtc;
        var lastOut = cleaned[^1].PunchTimeUtc;
        var breakMinutes = shift.Breaks.Where(b => !b.IsPaid).Sum(b => b.DurationMinutes);
        var permissionMinutes = input.ApprovedRequests
            .Where(r => r.Category == "Permission" && r.ToUtc > r.FromUtc)
            .Sum(r => (int)Math.Round((r.ToUtc - r.FromUtc).TotalMinutes));

        var elapsed = Math.Max(0, (int)Math.Round((lastOut - firstIn).TotalMinutes));
        var workedMinutes = Math.Max(0, elapsed - breakMinutes);
        int late = 0, earlyOut = 0, overtime = 0;

        if (shift.Type == ShiftType.Flexible)
        {
            var deficit = Math.Max(0, shift.RequiredWorkMinutes - workedMinutes - permissionMinutes);
            if (deficit > shift.GraceInMinutes) earlyOut = ApplyRounding(deficit, shift.RoundingMinutes);
            var extra = Math.Max(0, workedMinutes - shift.RequiredWorkMinutes);
            if (extra >= shift.OvertimeMinMinutes) overtime = ApplyRounding(extra, shift.RoundingMinutes);
        }
        else
        {
            var graceInDeadline = shiftStartUtc.AddMinutes(shift.GraceInMinutes);
            if (firstIn > graceInDeadline)
            {
                var rawLate = shift.LateFromShiftStart
                    ? (firstIn - shiftStartUtc).TotalMinutes
                    : (firstIn - graceInDeadline).TotalMinutes;
                late = ApplyRounding(Math.Max(0, rawLate - permissionMinutes), shift.RoundingMinutes);
            }

            var graceOutFloor = shiftEndUtc.AddMinutes(-shift.GraceOutMinutes);
            if (lastOut < graceOutFloor)
            {
                var rawEarly = (shiftEndUtc - lastOut).TotalMinutes;
                earlyOut = ApplyRounding(Math.Max(0, rawEarly - permissionMinutes), shift.RoundingMinutes);
            }

            if (lastOut > shiftEndUtc)
            {
                var rawOt = (lastOut - shiftEndUtc).TotalMinutes;
                if (rawOt >= shift.OvertimeMinMinutes)
                    overtime = ApplyRounding(rawOt, shift.RoundingMinutes);
            }
        }

        var status = late > 0 ? AttendanceDayStatus.Late : AttendanceDayStatus.Present;
        var otStatus = overtime > 0
            ? (shift.RequiresOvertimeApproval ? OvertimeApprovalStatus.PendingApproval : OvertimeApprovalStatus.Approved)
            : OvertimeApprovalStatus.None;

        return new AttendanceEngineOutput(input.WorkDate, shift.Id, policyVersion, firstIn, lastOut, workedMinutes, late, earlyOut, overtime, otStatus, breakMinutes, status, exceptions, deduped);
    }

    private static int ApplyRounding(double minutes, int unit) =>
        unit <= 1 ? Math.Max(0, (int)Math.Round(minutes)) : Math.Max(0, (int)Math.Floor(minutes / unit) * unit);

    private static AttendanceEngineOutput Empty(DateOnly date, Guid? shiftId, int version, AttendanceDayStatus status, List<EngineExceptionOutput> ex, int deduped, int worked = 0) =>
        new(date, shiftId, version, null, null, worked, 0, 0, 0, OvertimeApprovalStatus.None, 0, status, ex, deduped);
}
