namespace AttendanceSystem.Domain.Enums;

public enum UserRole { Admin, HR, Supervisor, Employee, Payroll, Auditor }
public enum EmployeeStatus { Active, Suspended, Resigned, Terminated }
public enum DeviceConnectionType { PushApi, PullSdk, Middleware, FileImport }
public enum DeviceStatus { Online, Offline, Syncing, Error }
public enum PunchType { CheckIn, CheckOut, BreakOut, BreakIn, OvertimeIn, OvertimeOut }
public enum PunchSource { Device, Middleware, FileImport, ManualAdjustment }
public enum ShiftType { Fixed, Flexible, Night }
public enum AttendanceDayStatus { Present, Late, Absent, OnLeave, Holiday, RestDay, Exception, Mission }
public enum ExceptionType { MissingPunch, DoublePunch, UnscheduledWork, RequestConflict, UnsyncedDevice }
public enum ExceptionStatus { Open, Escalated, Resolved, Ignored }
public enum RequestStatus { Draft, Pending, Approved, Rejected, Cancelled }
public enum ApprovalDecision { Approved, Rejected, Escalated }
public enum IntegrationJobStatus { Queued, Running, Succeeded, Retrying, Failed }
public enum OvertimeApprovalStatus { None, PendingApproval, Approved, Rejected }
