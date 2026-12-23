using AttendanceSystem.Domain.Entities;
using AttendanceSystem.Domain.Enums;
using AttendanceSystem.Domain.Exceptions;
using AttendanceSystem.Domain.Services;
using Xunit;

namespace AttendanceSystem.Tests;

public sealed class AttendanceEngineTests
{
    private readonly AttendanceEngine _engine = new();
    private readonly TimeZoneInfo _riyadh = TimeZoneInfo.CreateCustomTimeZone("Asia/Riyadh", TimeSpan.FromHours(3), "Riyadh", "Riyadh");

    private Shift DayShift() => new()
    {
        Code = "SH-DAY",
        Name = "صباحية",
        Type = ShiftType.Fixed,
        StartTime = new TimeOnly(8, 0),
        EndTime = new TimeOnly(16, 0),
        CrossesMidnight = false,
        GraceInMinutes = 15,
        GraceOutMinutes = 10,
        OvertimeMinMinutes = 30,
        RoundingMinutes = 5,
        RequiredWorkMinutes = 450,
        Version = 2,
        Breaks = new List<ShiftBreak> { new() { Name = "غداء", DurationMinutes = 30, IsPaid = false } },
    };

    private Shift NightShift() => new()
    {
        Code = "SH-NIGHT",
        Name = "ليلية",
        Type = ShiftType.Night,
        StartTime = new TimeOnly(22, 0),
        EndTime = new TimeOnly(6, 0),
        CrossesMidnight = true,
        GraceInMinutes = 15,
        GraceOutMinutes = 10,
        OvertimeMinMinutes = 30,
        RoundingMinutes = 5,
        RequiredWorkMinutes = 450,
        Version = 3,
        Breaks = new List<ShiftBreak> { new() { Name = "ليلية", DurationMinutes = 30, IsPaid = false } },
    };

    [Fact]
    public void NightShift_CrossingMidnight_LinksToStartDate()
    {
        var input = new AttendanceEngineInput(
            Guid.NewGuid(),
            new DateOnly(2026, 12, 20),
            _riyadh,
            NightShift(),
            false, false, false, true,
            new[]
            {
                new EnginePunchInput(Guid.NewGuid(), new DateTime(2026, 12, 20, 19, 0, 0, DateTimeKind.Utc), PunchType.CheckIn),
                new EnginePunchInput(Guid.NewGuid(), new DateTime(2026, 12, 21, 3, 0, 0, DateTimeKind.Utc), PunchType.CheckOut),
            },
            Array.Empty<EngineRequestInput>());

        var result = _engine.Evaluate(input);
        Assert.Equal(new DateOnly(2026, 12, 20), result.WorkDate);
        Assert.Equal(AttendanceDayStatus.Present, result.Status);
        Assert.Equal(450, result.WorkedMinutes);
    }

    [Fact]
    public void SinglePunch_ProducesMissingPunchExceptionWithoutFabricatingTime()
    {
        var input = new AttendanceEngineInput(
            Guid.NewGuid(),
            new DateOnly(2026, 12, 20),
            _riyadh,
            DayShift(),
            false, false, false, true,
            new[] { new EnginePunchInput(Guid.NewGuid(), new DateTime(2026, 12, 20, 5, 0, 0, DateTimeKind.Utc), PunchType.CheckIn) },
            Array.Empty<EngineRequestInput>());

        var result = _engine.Evaluate(input);
        Assert.Equal(AttendanceDayStatus.Exception, result.Status);
        Assert.Null(result.LastOutUtc);
        Assert.Contains(result.Exceptions, e => e.ExceptionType == ExceptionType.MissingPunch);
    }

    [Fact]
    public void ClosedPeriod_ThrowsPeriodClosedException()
    {
        var input = new AttendanceEngineInput(
            Guid.NewGuid(),
            new DateOnly(2026, 11, 15),
            _riyadh,
            DayShift(),
            false, false, true, true,
            Array.Empty<EnginePunchInput>(),
            Array.Empty<EngineRequestInput>());

        Assert.Throws<PeriodClosedException>(() => _engine.Evaluate(input));
    }
}
