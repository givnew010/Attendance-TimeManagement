using AttendanceSystem.Domain.Enums;

namespace AttendanceSystem.Domain.Entities;

public abstract class BaseEntity
{
    public Guid Id { get; set; } = Guid.NewGuid();
}

public class Company : BaseEntity
{
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public ICollection<Branch> Branches { get; set; } = new List<Branch>();
}

public class Branch : BaseEntity
{
    public Guid CompanyId { get; set; }
    public Company? Company { get; set; }
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string TimeZoneId { get; set; } = "Asia/Riyadh";
    public bool IsActive { get; set; } = true;
    public ICollection<Department> Departments { get; set; } = new List<Department>();
}

public class Department : BaseEntity
{
    public Guid BranchId { get; set; }
    public Branch? Branch { get; set; }
    public Guid? ParentId { get; set; }
    public Department? Parent { get; set; }
    public ICollection<Department> Children { get; set; } = new List<Department>();
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string CostCenter { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
}

public class Employee : BaseEntity
{
    public string EmployeeNo { get; set; } = string.Empty;
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Phone { get; set; } = string.Empty;
    public string JobTitle { get; set; } = string.Empty;
    public Guid BranchId { get; set; }
    public Guid DepartmentId { get; set; }
    public Guid? ManagerId { get; set; }
    public DateOnly HireDate { get; set; }
    public EmployeeStatus Status { get; set; } = EmployeeStatus.Active;
    public DateOnly EffectiveFrom { get; set; }
    public DateOnly? EffectiveTo { get; set; }
    public ICollection<EmployeeDeviceIdentity> DeviceIdentities { get; set; } = new List<EmployeeDeviceIdentity>();
    public ICollection<EmployeeTransferHistory> TransferHistory { get; set; } = new List<EmployeeTransferHistory>();
}

public class EmployeeTransferHistory : BaseEntity
{
    public Guid EmployeeId { get; set; }
    public Guid FromBranchId { get; set; }
    public Guid ToBranchId { get; set; }
    public Guid FromDepartmentId { get; set; }
    public Guid ToDepartmentId { get; set; }
    public DateOnly EffectiveFrom { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string CreatedBy { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public class AttendanceDevice : BaseEntity
{
    public string DeviceCode { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Model { get; set; } = string.Empty;
    public string SerialNo { get; set; } = string.Empty;
    public Guid BranchId { get; set; }
    public string IpAddress { get; set; } = string.Empty;
    public DeviceConnectionType ConnectionType { get; set; }
    public string TimeZoneId { get; set; } = "Asia/Riyadh";
    public DeviceStatus Status { get; set; } = DeviceStatus.Offline;
    public DateTime? LastContactAtUtc { get; set; }
    public DateTime? LastSyncAtUtc { get; set; }
    public int ClockDriftSeconds { get; set; }
    public string EncryptedConnectionConfig { get; set; } = string.Empty;
}

public class EmployeeDeviceIdentity : BaseEntity
{
    public Guid EmployeeId { get; set; }
    public Guid? DeviceId { get; set; }
    public string DeviceUserCode { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
}

/// <summary>
/// سجل غير قابل للتعديل أو الحذف (Immutable Append-Only)
/// </summary>
public class RawPunch : BaseEntity
{
    public Guid DeviceId { get; set; }
    public string DeviceUserCode { get; set; } = string.Empty;
    public Guid? EmployeeId { get; set; }
    public string? ExternalId { get; set; }
    public string DedupeHash { get; set; } = string.Empty;
    public DateTime PunchTimeUtc { get; set; }
    public DateTime LocalPunchTime { get; set; }
    public PunchType PunchType { get; set; }
    public PunchSource Source { get; set; }
    public DateTime ReceivedAtUtc { get; set; } = DateTime.UtcNow;
}

public class Shift : BaseEntity
{
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public ShiftType Type { get; set; }
    public TimeOnly StartTime { get; set; }
    public TimeOnly EndTime { get; set; }
    public bool CrossesMidnight { get; set; }
    public int GraceInMinutes { get; set; }
    public int GraceOutMinutes { get; set; }
    public int EarlyWindowMinutes { get; set; } = 120;
    public int LateWindowMinutes { get; set; } = 240;
    public int OvertimeMinMinutes { get; set; } = 30;
    public bool RequiresOvertimeApproval { get; set; } = true;
    public int RoundingMinutes { get; set; } = 5;
    public bool LateFromShiftStart { get; set; }
    public int RequiredWorkMinutes { get; set; } = 480;
    public int Version { get; set; } = 1;
    public DateOnly EffectiveFrom { get; set; }
    public ICollection<ShiftBreak> Breaks { get; set; } = new List<ShiftBreak>();
}

public class ShiftBreak : BaseEntity
{
    public Guid ShiftId { get; set; }
    public string Name { get; set; } = string.Empty;
    public TimeOnly StartTime { get; set; }
    public TimeOnly EndTime { get; set; }
    public int DurationMinutes { get; set; }
    public bool IsPaid { get; set; }
}

public class WorkSchedule : BaseEntity
{
    public string Name { get; set; } = string.Empty;
    public Guid? EmployeeId { get; set; }
    public string? GroupName { get; set; }
    public bool IsRotating { get; set; }
    public DateOnly EffectiveFrom { get; set; }
    public DateOnly EffectiveTo { get; set; }
    public ICollection<ScheduleDay> Days { get; set; } = new List<ScheduleDay>();
}

public class ScheduleDay : BaseEntity
{
    public Guid ScheduleId { get; set; }
    public DayOfWeek WeekDay { get; set; }
    public bool IsWorkDay { get; set; }
    public Guid? ShiftId { get; set; }
}

public class Holiday : BaseEntity
{
    public string Name { get; set; } = string.Empty;
    public DateOnly HolidayDate { get; set; }
    public Guid? BranchId { get; set; }
}

public class AttendanceDay : BaseEntity
{
    public Guid EmployeeId { get; set; }
    public Guid BranchId { get; set; }
    public Guid DepartmentId { get; set; }
    public DateOnly WorkDate { get; set; }
    public Guid? ShiftId { get; set; }
    public int PolicyVersion { get; set; }
    public DateTime? FirstInUtc { get; set; }
    public DateTime? LastOutUtc { get; set; }
    public int WorkedMinutes { get; set; }
    public int LateMinutes { get; set; }
    public int EarlyOutMinutes { get; set; }
    public int OvertimeMinutes { get; set; }
    public int BreakMinutes { get; set; }
    public AttendanceDayStatus Status { get; set; }
    public bool IsLocked { get; set; }
}

public class AttendanceException : BaseEntity
{
    public Guid AttendanceDayId { get; set; }
    public Guid EmployeeId { get; set; }
    public Guid BranchId { get; set; }
    public Guid DepartmentId { get; set; }
    public ExceptionType ExceptionType { get; set; }
    public string Description { get; set; } = string.Empty;
    public ExceptionStatus Status { get; set; } = ExceptionStatus.Open;
    public Guid? ResolvedBy { get; set; }
    public DateTime? ResolvedAtUtc { get; set; }
    public string? ResolutionReason { get; set; }
}

public class LeaveRequest : BaseEntity
{
    public Guid EmployeeId { get; set; }
    public Guid BranchId { get; set; }
    public Guid DepartmentId { get; set; }
    public Guid TypeId { get; set; }
    public DateTime FromDateTimeUtc { get; set; }
    public DateTime ToDateTimeUtc { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string? AttachmentPath { get; set; }
    public RequestStatus Status { get; set; } = RequestStatus.Pending;
}

public class PermissionRequest : BaseEntity
{
    public Guid EmployeeId { get; set; }
    public Guid BranchId { get; set; }
    public Guid DepartmentId { get; set; }
    public DateOnly WorkDate { get; set; }
    public TimeOnly FromTime { get; set; }
    public TimeOnly ToTime { get; set; }
    public string Reason { get; set; } = string.Empty;
    public RequestStatus Status { get; set; } = RequestStatus.Pending;
}

public class OvertimeRecord : BaseEntity
{
    public Guid EmployeeId { get; set; }
    public DateOnly WorkDate { get; set; }
    public int Minutes { get; set; }
    public OvertimeApprovalStatus ApprovalStatus { get; set; } = OvertimeApprovalStatus.PendingApproval;
}

public class Approval : BaseEntity
{
    public string EntityType { get; set; } = string.Empty;
    public Guid EntityId { get; set; }
    public Guid ApproverId { get; set; }
    public ApprovalDecision Decision { get; set; }
    public string Comment { get; set; } = string.Empty;
    public DateTime DecisionAtUtc { get; set; } = DateTime.UtcNow;
}

public class AttendancePeriod : BaseEntity
{
    public string Code { get; set; } = string.Empty;
    public Guid BranchId { get; set; }
    public DateOnly FromDate { get; set; }
    public DateOnly ToDate { get; set; }
    public bool IsClosed { get; set; }
    public Guid? ClosedBy { get; set; }
    public DateTime? ClosedAtUtc { get; set; }
    public string? ReopenedReason { get; set; }
}

public class AuditLog : BaseEntity
{
    public Guid ActorId { get; set; }
    public string Action { get; set; } = string.Empty;
    public string EntityName { get; set; } = string.Empty;
    public string EntityId { get; set; } = string.Empty;
    public string? BeforeJson { get; set; }
    public string? AfterJson { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string IpAddress { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public class IntegrationJob : BaseEntity
{
    public string TraceId { get; set; } = string.Empty;
    public Guid DeviceId { get; set; }
    public IntegrationJobStatus Status { get; set; } = IntegrationJobStatus.Queued;
    public int Attempt { get; set; } = 1;
    public DateTime? NextRetryAtUtc { get; set; }
    public DateTime StartedAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime? FinishedAtUtc { get; set; }
    public int ImportedCount { get; set; }
    public int DuplicateCount { get; set; }
    public string? ErrorDetails { get; set; }
}

public class ApplicationUser : BaseEntity
{
    public string Username { get; set; } = string.Empty;
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string PasswordHash { get; set; } = string.Empty;
    public UserRole Role { get; set; }
    public Guid? EmployeeId { get; set; }
    public string BranchIdsJson { get; set; } = "[]";
    public string DepartmentIdsJson { get; set; } = "[]";
    public bool IsActive { get; set; } = true;
    public bool IsLocked { get; set; }
    public int FailedAttempts { get; set; }
}

public class RefreshToken : BaseEntity
{
    public Guid UserId { get; set; }
    public string TokenHash { get; set; } = string.Empty;
    public DateTime ExpiresAtUtc { get; set; }
    public bool Revoked { get; set; }
}
