using AttendanceSystem.Domain.Entities;
using AttendanceSystem.Domain.Enums;
using Microsoft.EntityFrameworkCore;

namespace AttendanceSystem.Application.Abstractions;

public record NormalizedPunchDto(
    Guid DeviceId,
    string DeviceUserCode,
    DateTime PunchTimeUtc,
    PunchType PunchType,
    string? ExternalId,
    PunchSource Source);

public record DeviceConfig(
    Guid DeviceId,
    string DeviceCode,
    string IpAddress,
    string ConnectionType,
    string DecryptedJsonConfig);

public record DeviceHealthResult(bool IsOnline, int ClockDriftSeconds, string? ErrorMessage);

/// <summary>
/// واجهة محوّل الأجهزة الموحدة (BE-07 / TSAD Section 5)
/// </summary>
public interface IDeviceAdapter
{
    string SupportedConnectionType { get; }
    Task<DeviceHealthResult> CheckConnectionAsync(DeviceConfig config, CancellationToken ct);
    Task<IReadOnlyList<NormalizedPunchDto>> FetchPunchesAsync(DeviceConfig config, DateTime sinceUtc, CancellationToken ct);
    Task<DateTime> GetDeviceTimeUtcAsync(DeviceConfig config, CancellationToken ct);
}

public interface ICurrentUserContext
{
    Guid UserId { get; }
    string FullName { get; }
    UserRole Role { get; }
    Guid? EmployeeId { get; }
    IReadOnlyList<Guid> AuthorizedBranchIds { get; }
    IReadOnlyList<Guid> AuthorizedDepartmentIds { get; }
    string IpAddress { get; }
    string? PendingAuditReason { get; set; }
}

public interface IConnectionConfigProtector
{
    string Encrypt(string plainJson);
    string Decrypt(string cipherText);
}

public interface IPasswordHasher
{
    string Hash(string password);
    bool Verify(string password, string storedHash);
}

public interface IAttendanceDbContext
{
    DbSet<Company> Companies { get; }
    DbSet<Branch> Branches { get; }
    DbSet<Department> Departments { get; }
    DbSet<Employee> Employees { get; }
    DbSet<EmployeeTransferHistory> EmployeeTransferHistories { get; }
    DbSet<EmployeeDeviceIdentity> EmployeeDeviceIdentities { get; }
    DbSet<AttendanceDevice> AttendanceDevices { get; }
    DbSet<RawPunch> RawPunches { get; }
    DbSet<Shift> Shifts { get; }
    DbSet<ShiftBreak> ShiftBreaks { get; }
    DbSet<WorkSchedule> WorkSchedules { get; }
    DbSet<ScheduleDay> ScheduleDays { get; }
    DbSet<Holiday> Holidays { get; }
    DbSet<AttendanceDay> AttendanceDays { get; }
    DbSet<AttendanceException> AttendanceExceptions { get; }
    DbSet<LeaveRequest> LeaveRequests { get; }
    DbSet<PermissionRequest> PermissionRequests { get; }
    DbSet<OvertimeRecord> OvertimeRecords { get; }
    DbSet<Approval> Approvals { get; }
    DbSet<AttendancePeriod> AttendancePeriods { get; }
    DbSet<AuditLog> AuditLogs { get; }
    DbSet<IntegrationJob> IntegrationJobs { get; }
    DbSet<ApplicationUser> Users { get; }
    DbSet<RefreshToken> RefreshTokens { get; }
    Task<int> SaveChangesAsync(CancellationToken ct = default);
}
