// أنواع البيانات الموحدة بين الواجهة الأمامية والخلفية (Contracts / DTOs)

export type UserRole =
  | 'Admin'
  | 'HR'
  | 'Supervisor'
  | 'Employee'
  | 'Payroll'
  | 'Auditor';

export const ROLE_LABELS_AR: Record<UserRole, string> = {
  Admin: 'مدير النظام',
  HR: 'مسؤول الموارد البشرية',
  Supervisor: 'مشرف فرع/قسم',
  Employee: 'موظف',
  Payroll: 'مسؤول الرواتب',
  Auditor: 'مدقق',
};

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance?: string;
  errors?: Record<string, string[]>;
  traceId?: string;
}

export interface UserProfile {
  id: string;
  username: string;
  fullName: string;
  email: string;
  role: UserRole;
  roleLabelAr: string;
  employeeId?: string | null;
  branchIds: string[];
  departmentIds: string[];
  isActive: boolean;
  isLocked: boolean;
  failedAttempts: number;
  lastLoginAtUtc?: string | null;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  user: UserProfile;
}

export interface Company {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

export interface Branch {
  id: string;
  companyId: string;
  code: string;
  name: string;
  timeZoneId: string;
  city: string;
  isActive: boolean;
}

export interface Department {
  id: string;
  branchId: string;
  parentId: string | null;
  code: string;
  name: string;
  costCenter: string;
  isActive: boolean;
}

export type EmployeeStatus = 'Active' | 'Suspended' | 'Resigned' | 'Terminated';

export const EMPLOYEE_STATUS_AR: Record<EmployeeStatus, string> = {
  Active: 'نشط',
  Suspended: 'موقوف مؤقتاً',
  Resigned: 'مستقيل',
  Terminated: 'منتهي الخدمة',
};

export interface EmployeeDeviceIdentity {
  id: string;
  employeeId: string;
  deviceId: string | null;
  deviceCode?: string;
  deviceUserCode: string;
  isActive: boolean;
}

export interface EmployeeTransferHistory {
  id: string;
  employeeId: string;
  fromBranchId: string;
  toBranchId: string;
  fromDepartmentId: string;
  toDepartmentId: string;
  effectiveFrom: string;
  reason: string;
  createdBy: string;
  createdAtUtc: string;
}

export interface Employee {
  id: string;
  employeeNo: string;
  fullName: string;
  email: string;
  phone: string;
  jobTitle: string;
  branchId: string;
  departmentId: string;
  managerId: string | null;
  hireDate: string;
  status: EmployeeStatus;
  effectiveFrom: string;
  effectiveTo: string | null;
  deviceIdentities: EmployeeDeviceIdentity[];
  transferHistory: EmployeeTransferHistory[];
}

export type DeviceConnectionType = 'PushApi' | 'PullSdk' | 'Middleware' | 'FileImport';
export type DeviceStatus = 'Online' | 'Offline' | 'Syncing' | 'Error';

export interface AttendanceDevice {
  id: string;
  deviceCode: string;
  name: string;
  model: string;
  serialNo: string;
  branchId: string;
  location: string;
  ipAddress: string;
  connectionType: DeviceConnectionType;
  timeZoneId: string;
  status: DeviceStatus;
  lastContactAtUtc: string | null;
  lastSyncAtUtc: string | null;
  clockDriftSeconds: number;
  receivedPunchesCount: number;
  hasEncryptedConfig: boolean;
}

export type IntegrationJobStatus = 'Queued' | 'Running' | 'Succeeded' | 'Retrying' | 'Failed';

export interface IntegrationJob {
  id: string;
  traceId: string;
  deviceId: string;
  deviceName?: string;
  status: IntegrationJobStatus;
  attempt: number;
  maxAttempts: number;
  nextRetryAtUtc: string | null;
  startedAtUtc: string;
  finishedAtUtc: string | null;
  importedCount: number;
  duplicateCount: number;
  errorDetails: string | null;
}

export type PunchType = 'CheckIn' | 'CheckOut' | 'BreakOut' | 'BreakIn' | 'OvertimeIn' | 'OvertimeOut';
export type PunchSource = 'Device' | 'Middleware' | 'FileImport' | 'ManualAdjustment';

export const PUNCH_TYPE_AR: Record<PunchType, string> = {
  CheckIn: 'دخول',
  CheckOut: 'خروج',
  BreakOut: 'خروج استراحة',
  BreakIn: 'عودة استراحة',
  OvertimeIn: 'بداية إضافي',
  OvertimeOut: 'نهاية إضافي',
};

export interface RawPunch {
  id: string;
  deviceId: string;
  deviceCode?: string;
  deviceUserCode: string;
  employeeId: string | null;
  employeeName?: string;
  employeeNo?: string;
  externalId: string | null;
  dedupeHash: string;
  punchTimeUtc: string;
  localPunchTime: string;
  timeZoneId: string;
  punchType: PunchType;
  source: PunchSource;
  receivedAtUtc: string;
}

export type ShiftType = 'Fixed' | 'Flexible' | 'Night';

export const SHIFT_TYPE_AR: Record<ShiftType, string> = {
  Fixed: 'ثابتة',
  Flexible: 'مرنة',
  Night: 'ليلية (عابرة لمنتصف الليل)',
};

export interface ShiftBreak {
  id: string;
  name: string;
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
  durationMinutes: number;
  isPaid: boolean;
}

export interface Shift {
  id: string;
  code: string;
  name: string;
  type: ShiftType;
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
  crossesMidnight: boolean;
  graceInMinutes: number;
  graceOutMinutes: number;
  earlyWindowMinutes: number;
  lateWindowMinutes: number;
  overtimeMinMinutes: number;
  requiresOvertimeApproval: boolean;
  roundingMinutes: number;
  lateFromShiftStart: boolean; // false = بعد فترة السماح، true = من بداية الوردية
  requiredWorkMinutes: number;
  version: number;
  effectiveFrom: string;
  breaks: ShiftBreak[];
  isActive: boolean;
}

export interface ScheduleDay {
  weekDay: number; // 0 = Sunday .. 6 = Saturday
  isWorkDay: boolean;
  shiftId: string | null;
}

export interface WorkSchedule {
  id: string;
  name: string;
  employeeId: string | null;
  groupName: string | null;
  isRotating: boolean;
  effectiveFrom: string;
  effectiveTo: string;
  days: ScheduleDay[];
}

export interface Holiday {
  id: string;
  name: string;
  holidayDate: string; // YYYY-MM-DD
  branchId: string | null; // null = عام لجميع الفروع
}

export type AttendanceDayStatus =
  | 'Present'
  | 'Late'
  | 'Absent'
  | 'OnLeave'
  | 'Holiday'
  | 'RestDay'
  | 'Exception'
  | 'Mission';

export const ATTENDANCE_STATUS_AR: Record<AttendanceDayStatus, string> = {
  Present: 'حاضر',
  Late: 'متأخر',
  Absent: 'غائب',
  OnLeave: 'إجازة',
  Holiday: 'عطلة رسمية',
  RestDay: 'يوم راحة',
  Exception: 'استثناء',
  Mission: 'مأمورية',
};

export interface AttendanceDay {
  id: string;
  employeeId: string;
  employeeNo?: string;
  employeeName?: string;
  branchId?: string;
  departmentId?: string;
  departmentName?: string;
  branchName?: string;
  workDate: string; // YYYY-MM-DD
  shiftId: string | null;
  shiftName?: string;
  policyVersion: number;
  firstInUtc: string | null;
  lastOutUtc: string | null;
  firstInLocal: string | null;
  lastOutLocal: string | null;
  workedMinutes: number;
  lateMinutes: number;
  earlyOutMinutes: number;
  overtimeMinutes: number;
  overtimeApprovalStatus: 'None' | 'PendingApproval' | 'Approved' | 'Rejected';
  breakMinutes: number;
  status: AttendanceDayStatus;
  isLocked: boolean;
  hasOpenException: boolean;
  manualCorrectionNote?: string | null;
  timeZoneId?: string;
}

export type ExceptionType =
  | 'MissingPunch'
  | 'DoublePunch'
  | 'UnscheduledWork'
  | 'RequestConflict'
  | 'UnsyncedDevice';

export const EXCEPTION_TYPE_AR: Record<ExceptionType, string> = {
  MissingPunch: 'حركة مفقودة',
  DoublePunch: 'حركة مزدوجة',
  UnscheduledWork: 'دوام غير مجدول',
  RequestConflict: 'تعارض مع طلب',
  UnsyncedDevice: 'جهاز غير متزامن',
};

export type ExceptionStatus = 'Open' | 'Escalated' | 'Resolved' | 'Ignored';

export const EXCEPTION_STATUS_AR: Record<ExceptionStatus, string> = {
  Open: 'مفتوح',
  Escalated: 'محال للموارد البشرية',
  Resolved: 'معالج',
  Ignored: 'تم التجاهل',
};

export interface AttendanceException {
  id: string;
  attendanceDayId: string;
  employeeId: string;
  employeeNo?: string;
  employeeName?: string;
  branchId?: string;
  departmentId?: string;
  workDate: string;
  exceptionType: ExceptionType;
  description: string;
  status: ExceptionStatus;
  isPeriodClosed?: boolean;
  currentSnapshot?: {
    firstInLocal: string | null;
    lastOutLocal: string | null;
    workedMinutes: number;
    lateMinutes: number;
    earlyOutMinutes: number;
    overtimeMinutes: number;
    status: AttendanceDayStatus;
  };
  resolvedBy: string | null;
  resolvedAtUtc: string | null;
  resolutionReason: string | null;
}

export type RequestCategory = 'Leave' | 'Permission' | 'Mission';
export type RequestStatus = 'Draft' | 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';

export const REQUEST_CATEGORY_AR: Record<RequestCategory, string> = {
  Leave: 'إجازة',
  Permission: 'إذن بالساعات',
  Mission: 'مأمورية عمل',
};

export const REQUEST_STATUS_AR: Record<RequestStatus, string> = {
  Draft: 'مسودة',
  Pending: 'قيد المراجعة',
  Approved: 'معتمد',
  Rejected: 'مرفوض',
  Cancelled: 'ملغي',
};

export interface LeaveType {
  id: string;
  code: string;
  name: string;
  annualEntitlementDays: number;
  allowCarryOver: boolean;
  requiresAttachment: boolean;
}

export interface ApprovalRecord {
  id: string;
  entityType: string;
  entityId: string;
  stepOrder: number;
  approverId: string;
  approverName: string;
  approverRole: UserRole;
  decision: 'Approved' | 'Rejected' | 'Escalated';
  comment: string;
  decisionAtUtc: string;
}

export interface EmployeeRequest {
  id: string;
  category: RequestCategory;
  employeeId: string;
  employeeNo?: string;
  employeeName?: string;
  branchId?: string;
  departmentId?: string;
  typeId: string;
  typeName: string;
  fromDateTime: string;
  toDateTime: string;
  reason: string;
  attachmentName: string | null;
  status: RequestStatus;
  currentApprovalStep: number;
  requiredApprovalSteps: number;
  approvals: ApprovalRecord[];
  createdAtUtc: string;
}

export interface AttendancePeriod {
  id: string;
  code: string;
  name: string;
  branchId: string;
  branchName?: string;
  fromDate: string; // YYYY-MM-DD
  toDate: string;   // YYYY-MM-DD
  isClosed: boolean;
  closedBy: string | null;
  closedAtUtc: string | null;
  reopenedReason: string | null;
  totalEmployees: number;
  openExceptionsCount: number;
  pendingRequestsCount: number;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entityName: string;
  entityId: string;
  beforeJson: string | null;
  afterJson: string | null;
  reason: string;
  ipAddress: string;
  createdAtUtc: string;
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface DashboardSummary {
  workDate: string;
  expectedCount: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  onLeaveCount: number;
  missionCount: number;
  openExceptionsCount: number;
  offlineDevicesCount: number;
  pendingRequestsCount: number;
  branchBreakdown: Array<{
    branchId: string;
    branchName: string;
    expected: number;
    present: number;
    late: number;
    absent: number;
    onLeave: number;
  }>;
  recentExceptions: AttendanceException[];
  offlineDevices: AttendanceDevice[];
}

export interface ImportValidationRow {
  rowNumber: number;
  employeeNo: string;
  fullName: string;
  branchCode: string;
  departmentCode: string;
  deviceUserCode: string;
  hireDate: string;
  isValid: boolean;
  errors: string[];
}

export interface ImportEmployeesResponse {
  dryRun: boolean;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  committedCount: number;
  rows: ImportValidationRow[];
}

export interface ReportFilter {
  branchId?: string;
  departmentId?: string;
  fromDate: string;
  toDate: string;
  reportType: 'DailySummary' | 'LateEarly' | 'Overtime' | 'Absence' | 'DevicesHealth' | 'PayrollExport';
}

export interface SavedReportTemplate {
  id: string;
  name: string;
  reportType: ReportFilter['reportType'];
  branchId: string;
  departmentId: string;
  createdBy: string;
  createdAtUtc: string;
}
