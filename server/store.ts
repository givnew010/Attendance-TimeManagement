import crypto from 'crypto';
import {
  buildDedupePayload,
  evaluateAttendanceDay,
  formatLocalDateTime,
} from '../src/shared/attendanceEngine';
import type {
  AttendanceDay,
  AttendanceDevice,
  AttendanceException,
  AttendancePeriod,
  AuditLogEntry,
  Branch,
  Company,
  Department,
  Employee,
  EmployeeRequest,
  Holiday,
  IntegrationJob,
  LeaveType,
  PunchSource,
  PunchType,
  RawPunch,
  SavedReportTemplate,
  Shift,
  UserProfile,
  UserRole,
  WorkSchedule,
} from '../src/shared/types';
import {
  encryptConnectionConfig,
  getUtcOffsetMinutes,
  hashPassword,
  sha256Hex,
} from './security';

export interface StoredUser extends UserProfile {
  passwordHash: string;
}

export interface RefreshTokenRecord {
  token: string;
  userId: string;
  expiresAtMs: number;
  revoked: boolean;
}

export interface StoredDevice extends AttendanceDevice {
  encryptedConnectionConfig: string;
}

export interface MemoryDatabase {
  companies: Company[];
  branches: Branch[];
  departments: Department[];
  employees: Employee[];
  devices: StoredDevice[];
  integrationJobs: IntegrationJob[];
  rawPunches: RawPunch[];
  shifts: Shift[];
  workSchedules: WorkSchedule[];
  holidays: Holiday[];
  leaveTypes: LeaveType[];
  attendanceDays: AttendanceDay[];
  exceptions: AttendanceException[];
  requests: EmployeeRequest[];
  periods: AttendancePeriod[];
  auditLogs: AuditLogEntry[];
  users: StoredUser[];
  refreshTokens: RefreshTokenRecord[];
  savedReportTemplates: SavedReportTemplate[];
}

export function createSeedDatabase(): MemoryDatabase {
  const companies: Company[] = [
    { id: 'cmp-1', code: 'APEX-HOLD', name: 'شركة المدار المتقدم القابضة', isActive: true },
  ];

  const branches: Branch[] = [
    { id: 'br-ryd', companyId: 'cmp-1', code: 'RYD-HQ', name: 'فرع الرياض الرئيسي', timeZoneId: 'Asia/Riyadh', city: 'الرياض', isActive: true },
    { id: 'br-jed', companyId: 'cmp-1', code: 'JED-OPS', name: 'فرع جدة العملياتي', timeZoneId: 'Asia/Riyadh', city: 'جدة', isActive: true },
    { id: 'br-dxb', companyId: 'cmp-1', code: 'DXB-REG', name: 'فرع دبي الإقليمي', timeZoneId: 'Asia/Dubai', city: 'دبي', isActive: true },
  ];

  const departments: Department[] = [
    { id: 'dep-hr', branchId: 'br-ryd', parentId: null, code: 'HR-01', name: 'الموارد البشرية والشؤون الإدارية', costCenter: 'CC-100', isActive: true },
    { id: 'dep-it', branchId: 'br-ryd', parentId: null, code: 'IT-01', name: 'تقنية المعلومات', costCenter: 'CC-200', isActive: true },
    { id: 'dep-it-sec', branchId: 'br-ryd', parentId: 'dep-it', code: 'IT-SEC', name: 'الأمن السيبراني والشبكات', costCenter: 'CC-210', isActive: true },
    { id: 'dep-fin', branchId: 'br-ryd', parentId: null, code: 'FIN-01', name: 'الإدارة المالية والرواتب', costCenter: 'CC-300', isActive: true },
    { id: 'dep-ops', branchId: 'br-jed', parentId: null, code: 'OPS-01', name: 'العمليات اللوجستية', costCenter: 'CC-400', isActive: true },
    { id: 'dep-ops-night', branchId: 'br-jed', parentId: 'dep-ops', code: 'OPS-N', name: 'فريق التشغيل الليلي', costCenter: 'CC-410', isActive: true },
    { id: 'dep-sales', branchId: 'br-dxb', parentId: null, code: 'SLS-01', name: 'تطوير الأعمال والمبيعات', costCenter: 'CC-500', isActive: true },
  ];

  const devices: StoredDevice[] = [
    {
      id: 'dev-ryd-1',
      deviceCode: 'DEV-RYD-01',
      name: 'بوابة الاستقبال الرئيسية',
      model: 'ZKTeco SpeedFace V5L',
      serialNo: 'SN-RYD-908112',
      branchId: 'br-ryd',
      location: 'المدخل الرئيسي - الدور الأرضي',
      ipAddress: '10.10.1.21',
      connectionType: 'PushApi',
      timeZoneId: 'Asia/Riyadh',
      status: 'Online',
      lastContactAtUtc: '2026-12-22T09:14:00Z',
      lastSyncAtUtc: '2026-12-22T09:12:00Z',
      clockDriftSeconds: 2,
      receivedPunchesCount: 1842,
      hasEncryptedConfig: true,
      encryptedConnectionConfig: encryptConnectionConfig(JSON.stringify({ endpoint: 'https://10.10.1.21/iclock', apiKey: 'demo-key-ryd-1' })),
    },
    {
      id: 'dev-ryd-2',
      deviceCode: 'DEV-RYD-02',
      name: 'مدخل مبنى التقنية',
      model: 'Suprema BioStation 3',
      serialNo: 'SN-RYD-908205',
      branchId: 'br-ryd',
      location: 'مبنى B - الدور الثالث',
      ipAddress: '10.10.1.22',
      connectionType: 'PullSdk',
      timeZoneId: 'Asia/Riyadh',
      status: 'Online',
      lastContactAtUtc: '2026-12-22T09:10:00Z',
      lastSyncAtUtc: '2026-12-22T09:08:00Z',
      clockDriftSeconds: 4,
      receivedPunchesCount: 964,
      hasEncryptedConfig: true,
      encryptedConnectionConfig: encryptConnectionConfig(JSON.stringify({ host: '10.10.1.22', port: 51211 })),
    },
    {
      id: 'dev-jed-1',
      deviceCode: 'DEV-JED-01',
      name: 'بوابة المستودع المركزي',
      model: 'ZKTeco ProFace X',
      serialNo: 'SN-JED-441200',
      branchId: 'br-jed',
      location: 'البوابة الشمالية للمستودع',
      ipAddress: '10.20.4.15',
      connectionType: 'Middleware',
      timeZoneId: 'Asia/Riyadh',
      status: 'Offline',
      lastContactAtUtc: '2026-12-22T04:20:00Z',
      lastSyncAtUtc: '2026-12-22T04:15:00Z',
      clockDriftSeconds: 38,
      receivedPunchesCount: 1205,
      hasEncryptedConfig: true,
      encryptedConnectionConfig: encryptConnectionConfig(JSON.stringify({ agentId: 'mw-jed-01', token: 'enc-agent-tok' })),
    },
    {
      id: 'dev-dxb-1',
      deviceCode: 'DEV-DXB-01',
      name: 'مدخل مكتب دبي الإقليمي',
      model: 'Hikvision MinMoe DS-K1T',
      serialNo: 'SN-DXB-773109',
      branchId: 'br-dxb',
      location: 'برج الأعمال - الطابق 14',
      ipAddress: '10.30.2.10',
      connectionType: 'PushApi',
      timeZoneId: 'Asia/Dubai',
      status: 'Online',
      lastContactAtUtc: '2026-12-22T09:13:00Z',
      lastSyncAtUtc: '2026-12-22T09:11:00Z',
      clockDriftSeconds: -3,
      receivedPunchesCount: 620,
      hasEncryptedConfig: true,
      encryptedConnectionConfig: encryptConnectionConfig(JSON.stringify({ endpoint: 'https://10.30.2.10/api', token: 'dxb-push' })),
    },
  ];

  const employees: Employee[] = [
    {
      id: 'emp-1',
      employeeNo: '1001',
      fullName: 'عبدالرحمن السعيدي',
      email: 'a.alsaeedi@madar.sa',
      phone: '0551234561',
      jobTitle: 'مهندس أنظمة أول',
      branchId: 'br-ryd',
      departmentId: 'dep-it',
      managerId: 'emp-3',
      hireDate: '2022-03-01',
      status: 'Active',
      effectiveFrom: '2022-03-01',
      effectiveTo: null,
      deviceIdentities: [
        { id: 'edi-1', employeeId: 'emp-1', deviceId: 'dev-ryd-1', deviceCode: 'DEV-RYD-01', deviceUserCode: '1001', isActive: true },
        { id: 'edi-1b', employeeId: 'emp-1', deviceId: 'dev-ryd-2', deviceCode: 'DEV-RYD-02', deviceUserCode: '2001', isActive: true },
      ],
      transferHistory: [],
    },
    {
      id: 'emp-2',
      employeeNo: '1002',
      fullName: 'نورة القحطاني',
      email: 'n.alqahtani@madar.sa',
      phone: '0551234562',
      jobTitle: 'أخصائية موارد بشرية',
      branchId: 'br-ryd',
      departmentId: 'dep-hr',
      managerId: null,
      hireDate: '2021-06-15',
      status: 'Active',
      effectiveFrom: '2021-06-15',
      effectiveTo: null,
      deviceIdentities: [
        { id: 'edi-2', employeeId: 'emp-2', deviceId: 'dev-ryd-1', deviceCode: 'DEV-RYD-01', deviceUserCode: '1002', isActive: true },
      ],
      transferHistory: [],
    },
    {
      id: 'emp-3',
      employeeNo: '1003',
      fullName: 'خالد العتيبي',
      email: 'k.alotaibi@madar.sa',
      phone: '0551234563',
      jobTitle: 'مدير تقنية المعلومات',
      branchId: 'br-ryd',
      departmentId: 'dep-it',
      managerId: null,
      hireDate: '2020-01-10',
      status: 'Active',
      effectiveFrom: '2020-01-10',
      effectiveTo: null,
      deviceIdentities: [
        { id: 'edi-3', employeeId: 'emp-3', deviceId: 'dev-ryd-2', deviceCode: 'DEV-RYD-02', deviceUserCode: '1003', isActive: true },
      ],
      transferHistory: [],
    },
    {
      id: 'emp-4',
      employeeNo: '1004',
      fullName: 'سارة الدوسري',
      email: 's.aldosari@madar.sa',
      phone: '0551234564',
      jobTitle: 'محللة أمن سيبراني',
      branchId: 'br-ryd',
      departmentId: 'dep-it-sec',
      managerId: 'emp-3',
      hireDate: '2023-02-01',
      status: 'Active',
      effectiveFrom: '2023-02-01',
      effectiveTo: null,
      deviceIdentities: [
        { id: 'edi-4', employeeId: 'emp-4', deviceId: 'dev-ryd-2', deviceCode: 'DEV-RYD-02', deviceUserCode: '1004', isActive: true },
      ],
      transferHistory: [
        {
          id: 'tr-1',
          employeeId: 'emp-4',
          fromBranchId: 'br-ryd',
          toBranchId: 'br-ryd',
          fromDepartmentId: 'dep-it',
          toDepartmentId: 'dep-it-sec',
          effectiveFrom: '2025-07-01',
          reason: 'إعادة هيكلة فريق الأمن السيبراني',
          createdBy: 'نورة القحطاني',
          createdAtUtc: '2025-06-25T10:00:00Z',
        },
      ],
    },
    {
      id: 'emp-5',
      employeeNo: '1005',
      fullName: 'فهد الشمري',
      email: 'f.alshammari@madar.sa',
      phone: '0551234565',
      jobTitle: 'مسؤول الرواتب والتعويضات',
      branchId: 'br-ryd',
      departmentId: 'dep-fin',
      managerId: null,
      hireDate: '2019-09-01',
      status: 'Active',
      effectiveFrom: '2019-09-01',
      effectiveTo: null,
      deviceIdentities: [
        { id: 'edi-5', employeeId: 'emp-5', deviceId: 'dev-ryd-1', deviceCode: 'DEV-RYD-01', deviceUserCode: '1005', isActive: true },
      ],
      transferHistory: [],
    },
    {
      id: 'emp-6',
      employeeNo: '1006',
      fullName: 'ماجد الغامدي',
      email: 'm.alghamdi@madar.sa',
      phone: '0551234566',
      jobTitle: 'مشرف العمليات اللوجستية',
      branchId: 'br-jed',
      departmentId: 'dep-ops',
      managerId: null,
      hireDate: '2021-11-12',
      status: 'Active',
      effectiveFrom: '2021-11-12',
      effectiveTo: null,
      deviceIdentities: [
        { id: 'edi-6', employeeId: 'emp-6', deviceId: 'dev-jed-1', deviceCode: 'DEV-JED-01', deviceUserCode: '1006', isActive: true },
      ],
      transferHistory: [],
    },
    {
      id: 'emp-7',
      employeeNo: '1007',
      fullName: 'تركي الزهراني',
      email: 't.alzahrani@madar.sa',
      phone: '0551234567',
      jobTitle: 'فني تشغيل وردية ليلية',
      branchId: 'br-jed',
      departmentId: 'dep-ops-night',
      managerId: 'emp-6',
      hireDate: '2023-05-01',
      status: 'Active',
      effectiveFrom: '2023-05-01',
      effectiveTo: null,
      deviceIdentities: [
        { id: 'edi-7', employeeId: 'emp-7', deviceId: 'dev-jed-1', deviceCode: 'DEV-JED-01', deviceUserCode: '1007', isActive: true },
      ],
      transferHistory: [],
    },
    {
      id: 'emp-8',
      employeeNo: '1008',
      fullName: 'سلطان الحربي',
      email: 's.alharbi@madar.sa',
      phone: '0551234568',
      jobTitle: 'منسق حركة مستودعات',
      branchId: 'br-jed',
      departmentId: 'dep-ops',
      managerId: 'emp-6',
      hireDate: '2024-01-15',
      status: 'Active',
      effectiveFrom: '2024-01-15',
      effectiveTo: null,
      deviceIdentities: [
        { id: 'edi-8', employeeId: 'emp-8', deviceId: 'dev-jed-1', deviceCode: 'DEV-JED-01', deviceUserCode: '1008', isActive: true },
      ],
      transferHistory: [],
    },
    {
      id: 'emp-9',
      employeeNo: '1009',
      fullName: 'ليلى المنصوري',
      email: 'l.almansoori@madar.sa',
      phone: '0501234569',
      jobTitle: 'مديرة مبيعات إقليمية',
      branchId: 'br-dxb',
      departmentId: 'dep-sales',
      managerId: null,
      hireDate: '2022-08-01',
      status: 'Active',
      effectiveFrom: '2022-08-01',
      effectiveTo: null,
      deviceIdentities: [
        { id: 'edi-9', employeeId: 'emp-9', deviceId: 'dev-dxb-1', deviceCode: 'DEV-DXB-01', deviceUserCode: '1009', isActive: true },
      ],
      transferHistory: [],
    },
    {
      id: 'emp-10',
      employeeNo: '1010',
      fullName: 'عمر المهيري',
      email: 'o.almuhairi@madar.sa',
      phone: '0501234570',
      jobTitle: 'مستشار تطوير أعمال',
      branchId: 'br-dxb',
      departmentId: 'dep-sales',
      managerId: 'emp-9',
      hireDate: '2023-10-01',
      status: 'Active',
      effectiveFrom: '2023-10-01',
      effectiveTo: null,
      deviceIdentities: [
        { id: 'edi-10', employeeId: 'emp-10', deviceId: 'dev-dxb-1', deviceCode: 'DEV-DXB-01', deviceUserCode: '1010', isActive: true },
      ],
      transferHistory: [],
    },
    {
      id: 'emp-11',
      employeeNo: '1011',
      fullName: 'ريم المطيري',
      email: 'r.almutairi@madar.sa',
      phone: '0551234571',
      jobTitle: 'محاسبة مالية',
      branchId: 'br-ryd',
      departmentId: 'dep-fin',
      managerId: 'emp-5',
      hireDate: '2024-04-01',
      status: 'Active',
      effectiveFrom: '2024-04-01',
      effectiveTo: null,
      deviceIdentities: [
        { id: 'edi-11', employeeId: 'emp-11', deviceId: 'dev-ryd-1', deviceCode: 'DEV-RYD-01', deviceUserCode: '1011', isActive: true },
      ],
      transferHistory: [],
    },
    {
      id: 'emp-12',
      employeeNo: '1012',
      fullName: 'يوسف الشهري',
      email: 'y.alshehri@madar.sa',
      phone: '0551234572',
      jobTitle: 'فني شبكات',
      branchId: 'br-ryd',
      departmentId: 'dep-it-sec',
      managerId: 'emp-3',
      hireDate: '2022-12-01',
      status: 'Suspended',
      effectiveFrom: '2022-12-01',
      effectiveTo: null,
      deviceIdentities: [
        { id: 'edi-12', employeeId: 'emp-12', deviceId: 'dev-ryd-2', deviceCode: 'DEV-RYD-02', deviceUserCode: '1012', isActive: false },
      ],
      transferHistory: [],
    },
  ];

  const shifts: Shift[] = [
    {
      id: 'sh-std',
      code: 'SH-STD-08',
      name: 'الدوام الصباحي القياسي',
      type: 'Fixed',
      startTime: '08:00',
      endTime: '16:30',
      crossesMidnight: false,
      graceInMinutes: 15,
      graceOutMinutes: 10,
      earlyWindowMinutes: 120,
      lateWindowMinutes: 240,
      overtimeMinMinutes: 30,
      requiresOvertimeApproval: true,
      roundingMinutes: 5,
      lateFromShiftStart: false,
      requiredWorkMinutes: 480,
      version: 2,
      effectiveFrom: '2026-01-01',
      breaks: [
        { id: 'brk-1', name: 'استراحة الظهيرة', startTime: '12:00', endTime: '12:30', durationMinutes: 30, isPaid: false },
      ],
      isActive: true,
    },
    {
      id: 'sh-flx',
      code: 'SH-FLX-8H',
      name: 'الدوام المرن (8 ساعات)',
      type: 'Flexible',
      startTime: '07:00',
      endTime: '19:00',
      crossesMidnight: false,
      graceInMinutes: 30,
      graceOutMinutes: 0,
      earlyWindowMinutes: 60,
      lateWindowMinutes: 120,
      overtimeMinMinutes: 30,
      requiresOvertimeApproval: true,
      roundingMinutes: 5,
      lateFromShiftStart: false,
      requiredWorkMinutes: 480,
      version: 1,
      effectiveFrom: '2026-01-01',
      breaks: [
        { id: 'brk-2', name: 'استراحة مرنة', startTime: '13:00', endTime: '13:30', durationMinutes: 30, isPaid: false },
      ],
      isActive: true,
    },
    {
      id: 'sh-ngt',
      code: 'SH-NGT-22',
      name: 'الوردية الليلية (عابرة لمنتصف الليل)',
      type: 'Night',
      startTime: '22:00',
      endTime: '06:00',
      crossesMidnight: true,
      graceInMinutes: 15,
      graceOutMinutes: 10,
      earlyWindowMinutes: 120,
      lateWindowMinutes: 240,
      overtimeMinMinutes: 30,
      requiresOvertimeApproval: true,
      roundingMinutes: 5,
      lateFromShiftStart: false,
      requiredWorkMinutes: 450,
      version: 3,
      effectiveFrom: '2026-06-01',
      breaks: [
        { id: 'brk-3', name: 'استراحة ليلية', startTime: '02:00', endTime: '02:30', durationMinutes: 30, isPaid: false },
      ],
      isActive: true,
    },
  ];

  const workSchedules: WorkSchedule[] = [
    {
      id: 'ws-std',
      name: 'جدول المكاتب الرئيسي (الأحد - الخميس)',
      employeeId: null,
      groupName: 'موظفو المقر الرئيسي ودبي',
      isRotating: false,
      effectiveFrom: '2026-01-01',
      effectiveTo: '2027-12-31',
      days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({
        weekDay: d,
        isWorkDay: d <= 4,
        shiftId: d <= 4 ? 'sh-std' : null,
      })),
    },
    {
      id: 'ws-flx',
      name: 'جدول فريق تقنية المعلومات المرن',
      employeeId: 'emp-1',
      groupName: null,
      isRotating: false,
      effectiveFrom: '2026-03-01',
      effectiveTo: '2026-12-31',
      days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({
        weekDay: d,
        isWorkDay: d <= 4,
        shiftId: d <= 4 ? 'sh-flx' : null,
      })),
    },
    {
      id: 'ws-night',
      name: 'جدول التناوب الليلي للمستودعات',
      employeeId: 'emp-7',
      groupName: 'فريق التشغيل الليلي - جدة',
      isRotating: true,
      effectiveFrom: '2026-06-01',
      effectiveTo: '2027-06-01',
      days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({
        weekDay: d,
        isWorkDay: d !== 5,
        shiftId: d !== 5 ? 'sh-ngt' : null,
      })),
    },
  ];

  const holidays: Holiday[] = [
    { id: 'hol-1', name: 'يوم التأسيس السعودي', holidayDate: '2026-02-22', branchId: 'br-ryd' },
    { id: 'hol-2', name: 'اليوم الوطني السعودي', holidayDate: '2026-09-23', branchId: null },
    { id: 'hol-3', name: 'اليوم الوطني الإماراتي', holidayDate: '2026-12-02', branchId: 'br-dxb' },
    { id: 'hol-4', name: 'إجازة نهاية السنة المالية', holidayDate: '2026-12-31', branchId: null },
  ];

  const leaveTypes: LeaveType[] = [
    { id: 'lt-annual', code: 'ANN', name: 'إجازة سنوية', annualEntitlementDays: 30, allowCarryOver: true, requiresAttachment: false },
    { id: 'lt-sick', code: 'SCK', name: 'إجازة مرضية', annualEntitlementDays: 15, allowCarryOver: false, requiresAttachment: true },
    { id: 'lt-emg', code: 'EMG', name: 'إجازة طارئة', annualEntitlementDays: 5, allowCarryOver: false, requiresAttachment: false },
    { id: 'lt-perm', code: 'PRM', name: 'إذن شخصي بالساعات', annualEntitlementDays: 12, allowCarryOver: false, requiresAttachment: false },
    { id: 'lt-mis', code: 'MIS', name: 'مأمورية عمل خارجية', annualEntitlementDays: 60, allowCarryOver: false, requiresAttachment: false },
  ];

  const periods: AttendancePeriod[] = [
    {
      id: 'per-2026-11-ryd',
      code: '2026-11-RYD',
      name: 'فترة نوفمبر 2026 — فرع الرياض',
      branchId: 'br-ryd',
      branchName: 'فرع الرياض الرئيسي',
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
      isClosed: true,
      closedBy: 'نورة القحطاني',
      closedAtUtc: '2026-12-02T11:30:00Z',
      reopenedReason: null,
      totalEmployees: 6,
      openExceptionsCount: 0,
      pendingRequestsCount: 0,
    },
    {
      id: 'per-2026-12-ryd',
      code: '2026-12-RYD',
      name: 'فترة ديسمبر 2026 — فرع الرياض',
      branchId: 'br-ryd',
      branchName: 'فرع الرياض الرئيسي',
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      isClosed: false,
      closedBy: null,
      closedAtUtc: null,
      reopenedReason: null,
      totalEmployees: 6,
      openExceptionsCount: 2,
      pendingRequestsCount: 2,
    },
    {
      id: 'per-2026-12-jed',
      code: '2026-12-JED',
      name: 'فترة ديسمبر 2026 — فرع جدة',
      branchId: 'br-jed',
      branchName: 'فرع جدة العملياتي',
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      isClosed: false,
      closedBy: null,
      closedAtUtc: null,
      reopenedReason: null,
      totalEmployees: 3,
      openExceptionsCount: 2,
      pendingRequestsCount: 1,
    },
    {
      id: 'per-2026-12-dxb',
      code: '2026-12-DXB',
      name: 'فترة ديسمبر 2026 — فرع دبي',
      branchId: 'br-dxb',
      branchName: 'فرع دبي الإقليمي',
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      isClosed: false,
      closedBy: null,
      closedAtUtc: null,
      reopenedReason: null,
      totalEmployees: 2,
      openExceptionsCount: 0,
      pendingRequestsCount: 0,
    },
  ];

  const makePunch = (
    id: string,
    deviceId: string,
    deviceUserCode: string,
    employeeId: string,
    punchTimeUtc: string,
    punchType: PunchType,
    externalId: string | null,
    source: PunchSource = 'Device',
  ): RawPunch => {
    const dev = devices.find((d) => d.id === deviceId)!;
    const emp = employees.find((e) => e.id === employeeId);
    const offset = getUtcOffsetMinutes(dev.timeZoneId);
    const dedupeHash = sha256Hex(buildDedupePayload(deviceId, deviceUserCode, punchTimeUtc, punchType, externalId));
    return {
      id,
      deviceId,
      deviceCode: dev.deviceCode,
      deviceUserCode,
      employeeId,
      employeeName: emp?.fullName,
      employeeNo: emp?.employeeNo,
      externalId,
      dedupeHash,
      punchTimeUtc,
      localPunchTime: formatLocalDateTime(punchTimeUtc, offset),
      timeZoneId: dev.timeZoneId,
      punchType,
      source,
      receivedAtUtc: new Date(Date.parse(punchTimeUtc) + 12_000).toISOString(),
    };
  };

  const rawPunches: RawPunch[] = [
    // 2026-12-22 الرياض (اليوم)
    makePunch('rp-1', 'dev-ryd-1', '1001', 'emp-1', '2026-12-22T05:04:00Z', 'CheckIn', 'ZK-22101'),
    makePunch('rp-2', 'dev-ryd-1', '1002', 'emp-2', '2026-12-22T04:55:00Z', 'CheckIn', 'ZK-22102'),
    makePunch('rp-3', 'dev-ryd-2', '1003', 'emp-3', '2026-12-22T05:42:00Z', 'CheckIn', 'SP-22103'),
    makePunch('rp-4', 'dev-ryd-2', '1003', 'emp-3', '2026-12-22T05:42:45Z', 'CheckIn', 'SP-22104'), // حركة مزدوجة
    makePunch('rp-5', 'dev-ryd-2', '1004', 'emp-4', '2026-12-22T05:10:00Z', 'CheckIn', 'SP-22105'),
    makePunch('rp-6', 'dev-ryd-1', '1005', 'emp-5', '2026-12-22T05:00:00Z', 'CheckIn', 'ZK-22106'),
    // 2026-12-21 الرياض (مكتمل)
    makePunch('rp-7', 'dev-ryd-1', '1001', 'emp-1', '2026-12-21T05:02:00Z', 'CheckIn', 'ZK-21101'),
    makePunch('rp-8', 'dev-ryd-1', '1001', 'emp-1', '2026-12-21T14:15:00Z', 'CheckOut', 'ZK-21102'), // إضافي
    makePunch('rp-9', 'dev-ryd-1', '1002', 'emp-2', '2026-12-21T04:58:00Z', 'CheckIn', 'ZK-21103'),
    makePunch('rp-10', 'dev-ryd-1', '1002', 'emp-2', '2026-12-21T13:32:00Z', 'CheckOut', 'ZK-21104'),
    makePunch('rp-11', 'dev-ryd-2', '1003', 'emp-3', '2026-12-21T05:38:00Z', 'CheckIn', 'SP-21105'),
    makePunch('rp-12', 'dev-ryd-2', '1003', 'emp-3', '2026-12-21T13:30:00Z', 'CheckOut', 'SP-21106'),
    makePunch('rp-13', 'dev-ryd-2', '1004', 'emp-4', '2026-12-21T05:05:00Z', 'CheckIn', 'SP-21107'), // حركة خروج مفقودة!
    makePunch('rp-14', 'dev-ryd-1', '1005', 'emp-5', '2026-12-21T05:01:00Z', 'CheckIn', 'ZK-21108'),
    makePunch('rp-15', 'dev-ryd-1', '1005', 'emp-5', '2026-12-21T13:35:00Z', 'CheckOut', 'ZK-21109'),
    // وردية ليلية جدة عابرة لمنتصف الليل 2026-12-21 -> 2026-12-22
    makePunch('rp-16', 'dev-jed-1', '1007', 'emp-7', '2026-12-21T19:02:00Z', 'CheckIn', 'MW-2101', 'Middleware'),
    makePunch('rp-17', 'dev-jed-1', '1007', 'emp-7', '2026-12-22T03:05:00Z', 'CheckOut', 'MW-2102', 'Middleware'),
    makePunch('rp-18', 'dev-jed-1', '1008', 'emp-8', '2026-12-21T05:22:00Z', 'CheckIn', 'MW-2103', 'Middleware'), // حركة مفقودة
    // دبي 2026-12-21 (UTC+4)
    makePunch('rp-19', 'dev-dxb-1', '1009', 'emp-9', '2026-12-21T04:00:00Z', 'CheckIn', 'HK-2101'), // 08:00 دبي
    makePunch('rp-20', 'dev-dxb-1', '1009', 'emp-9', '2026-12-21T12:35:00Z', 'CheckOut', 'HK-2102'), // 16:35 دبي
    makePunch('rp-21', 'dev-dxb-1', '1010', 'emp-10', '2026-12-21T04:10:00Z', 'CheckIn', 'HK-2103'),
    makePunch('rp-22', 'dev-dxb-1', '1010', 'emp-10', '2026-12-21T12:40:00Z', 'CheckOut', 'HK-2104'),
    // نوفمبر 2026 (فترة مقفلة للرياض)
    makePunch('rp-23', 'dev-ryd-1', '1001', 'emp-1', '2026-11-29T05:00:00Z', 'CheckIn', 'ZK-N2901'),
    makePunch('rp-24', 'dev-ryd-1', '1001', 'emp-1', '2026-11-29T13:45:00Z', 'CheckOut', 'ZK-N2902'),
    makePunch('rp-25', 'dev-ryd-1', '1002', 'emp-2', '2026-11-29T05:04:00Z', 'CheckIn', 'ZK-N2903'),
    makePunch('rp-26', 'dev-ryd-1', '1002', 'emp-2', '2026-11-29T13:30:00Z', 'CheckOut', 'ZK-N2904'),
    makePunch('rp-27', 'dev-ryd-2', '1003', 'emp-3', '2026-11-29T05:30:00Z', 'CheckIn', 'SP-N2905'),
    makePunch('rp-28', 'dev-ryd-2', '1003', 'emp-3', '2026-11-29T14:20:00Z', 'CheckOut', 'SP-N2906'),
  ];

  const requests: EmployeeRequest[] = [
    {
      id: 'req-1',
      category: 'Leave',
      employeeId: 'emp-11',
      employeeNo: '1011',
      employeeName: 'ريم المطيري',
      branchId: 'br-ryd',
      departmentId: 'dep-fin',
      typeId: 'lt-annual',
      typeName: 'إجازة سنوية',
      fromDateTime: '2026-12-21T00:00:00Z',
      toDateTime: '2026-12-24T23:59:59Z',
      reason: 'إجازة سنوية مجدولة',
      attachmentName: null,
      status: 'Approved',
      currentApprovalStep: 2,
      requiredApprovalSteps: 2,
      approvals: [
        {
          id: 'app-1',
          entityType: 'EmployeeRequest',
          entityId: 'req-1',
          stepOrder: 1,
          approverId: 'usr-sup',
          approverName: 'خالد العتيبي',
          approverRole: 'Supervisor',
          decision: 'Approved',
          comment: 'موافق — لا يوجد تعارض في جدول التسليمات',
          decisionAtUtc: '2026-12-16T08:00:00Z',
        },
        {
          id: 'app-2',
          entityType: 'EmployeeRequest',
          entityId: 'req-1',
          stepOrder: 2,
          approverId: 'usr-hr',
          approverName: 'نورة القحطاني',
          approverRole: 'HR',
          decision: 'Approved',
          comment: 'معتمد والرصيد كافٍ',
          decisionAtUtc: '2026-12-17T09:15:00Z',
        },
      ],
      createdAtUtc: '2026-12-15T10:00:00Z',
    },
    {
      id: 'req-2',
      category: 'Permission',
      employeeId: 'emp-1',
      employeeNo: '1001',
      employeeName: 'عبدالرحمن السعيدي',
      branchId: 'br-ryd',
      departmentId: 'dep-it',
      typeId: 'lt-perm',
      typeName: 'إذن شخصي بالساعات',
      fromDateTime: '2026-12-23T11:00:00Z',
      toDateTime: '2026-12-23T13:00:00Z',
      reason: 'مراجعة طبية ضرورية',
      attachmentName: null,
      status: 'Pending',
      currentApprovalStep: 1,
      requiredApprovalSteps: 1,
      approvals: [],
      createdAtUtc: '2026-12-22T07:30:00Z',
    },
    {
      id: 'req-3',
      category: 'Mission',
      employeeId: 'emp-6',
      employeeNo: '1006',
      employeeName: 'ماجد الغامدي',
      branchId: 'br-jed',
      departmentId: 'dep-ops',
      typeId: 'lt-mis',
      typeName: 'مأمورية عمل خارجية',
      fromDateTime: '2026-12-21T00:00:00Z',
      toDateTime: '2026-12-22T23:59:59Z',
      reason: 'زيارة ميدانية لميناء الملك عبدالله',
      attachmentName: 'mission-order-jed.pdf',
      status: 'Approved',
      currentApprovalStep: 1,
      requiredApprovalSteps: 1,
      approvals: [
        {
          id: 'app-3',
          entityType: 'EmployeeRequest',
          entityId: 'req-3',
          stepOrder: 1,
          approverId: 'usr-hr',
          approverName: 'نورة القحطاني',
          approverRole: 'HR',
          decision: 'Approved',
          comment: 'مهمة عمل معتمدة',
          decisionAtUtc: '2026-12-20T12:00:00Z',
        },
      ],
      createdAtUtc: '2026-12-19T14:20:00Z',
    },
    {
      id: 'req-4',
      category: 'Leave',
      employeeId: 'emp-4',
      employeeNo: '1004',
      employeeName: 'سارة الدوسري',
      branchId: 'br-ryd',
      departmentId: 'dep-it-sec',
      typeId: 'lt-sick',
      typeName: 'إجازة مرضية',
      fromDateTime: '2026-12-24T00:00:00Z',
      toDateTime: '2026-12-24T23:59:59Z',
      reason: 'متابعة طبية بموعد مسبق',
      attachmentName: 'medical-report.pdf',
      status: 'Pending',
      currentApprovalStep: 1,
      requiredApprovalSteps: 2,
      approvals: [],
      createdAtUtc: '2026-12-22T08:10:00Z',
    },
  ];

  // بناء AttendanceDay عبر محرك الاحتساب الحقيقي (Pure AttendanceEngine)
  const attendanceDays: AttendanceDay[] = [];
  const exceptions: AttendanceException[] = [];

  const getBranch = (id: string) => branches.find((b) => b.id === id)!;
  const getDept = (id: string) => departments.find((d) => d.id === id)!;
  const getShiftForEmp = (empId: string) => {
    if (empId === 'emp-7') return shifts.find((s) => s.id === 'sh-ngt')!;
    if (empId === 'emp-1') return shifts.find((s) => s.id === 'sh-flx')!;
    return shifts.find((s) => s.id === 'sh-std')!;
  };

  const buildDay = (employeeId: string, workDate: string, evaluationWindowEnded = true) => {
    const emp = employees.find((e) => e.id === employeeId)!;
    const br = getBranch(emp.branchId);
    const dept = getDept(emp.departmentId);
    const shift = getShiftForEmp(emp.id);
    const period = periods.find(
      (p) => p.branchId === emp.branchId && workDate >= p.fromDate && workDate <= p.toDate,
    );
    const isClosed = Boolean(period?.isClosed);
    const empPunches = rawPunches
      .filter((p) => p.employeeId === employeeId)
      .map((p) => ({ id: p.id, punchTimeUtc: p.punchTimeUtc, punchType: p.punchType }));
    const empApprovedReqs = requests
      .filter((r) => r.employeeId === employeeId && r.status === 'Approved')
      .map((r) => ({
        category: r.category,
        fromDateTimeUtc: r.fromDateTime,
        toDateTimeUtc: r.toDateTime,
        approved: true,
        label: r.typeName,
      }));
    const holiday = holidays.find(
      (h) => h.holidayDate === workDate && (h.branchId === null || h.branchId === emp.branchId),
    );

    const out = evaluateAttendanceDay({
      employeeId,
      workDate,
      timeZoneId: br.timeZoneId,
      utcOffsetMinutes: getUtcOffsetMinutes(br.timeZoneId),
      shift,
      isRestDay: false,
      isHoliday: Boolean(holiday),
      holidayName: holiday?.name,
      isPeriodClosed: false, // للتوليد المبدئي فقط
      evaluationWindowEnded,
      punches: empPunches,
      approvedRequests: empApprovedReqs,
    });

    const dayId = `ad-${employeeId}-${workDate}`;
    const record: AttendanceDay = {
      id: dayId,
      employeeId,
      employeeNo: emp.employeeNo,
      employeeName: emp.fullName,
      branchId: br.id,
      branchName: br.name,
      departmentId: dept.id,
      departmentName: dept.name,
      workDate,
      shiftId: out.shiftId,
      shiftName: shift.name,
      policyVersion: out.policyVersion,
      firstInUtc: out.firstInUtc,
      lastOutUtc: out.lastOutUtc,
      firstInLocal: out.firstInLocal,
      lastOutLocal: out.lastOutLocal,
      workedMinutes: out.workedMinutes,
      lateMinutes: out.lateMinutes,
      earlyOutMinutes: out.earlyOutMinutes,
      overtimeMinutes: out.overtimeMinutes,
      overtimeApprovalStatus: out.overtimeApprovalStatus,
      breakMinutes: out.breakMinutes,
      status: out.status,
      isLocked: isClosed,
      hasOpenException: out.exceptions.length > 0 && !isClosed,
      timeZoneId: br.timeZoneId,
    };
    attendanceDays.push(record);

    if (!isClosed) {
      out.exceptions.forEach((ex, idx) => {
        exceptions.push({
          id: `ex-${employeeId}-${workDate}-${idx + 1}`,
          attendanceDayId: dayId,
          employeeId,
          employeeNo: emp.employeeNo,
          employeeName: emp.fullName,
          branchId: br.id,
          departmentId: dept.id,
          workDate,
          exceptionType: ex.exceptionType,
          description: ex.description,
          status: 'Open',
          isPeriodClosed: isClosed,
          currentSnapshot: {
            firstInLocal: record.firstInLocal,
            lastOutLocal: record.lastOutLocal,
            workedMinutes: record.workedMinutes,
            lateMinutes: record.lateMinutes,
            earlyOutMinutes: record.earlyOutMinutes,
            overtimeMinutes: record.overtimeMinutes,
            status: record.status,
          },
          resolvedBy: null,
          resolvedAtUtc: null,
          resolutionReason: null,
        });
      });
    }
  };

  // توليد أيام 2026-12-21 (مكتمل للموظفين النشطين)
  ['emp-1', 'emp-2', 'emp-3', 'emp-4', 'emp-5', 'emp-6', 'emp-7', 'emp-8', 'emp-9', 'emp-10', 'emp-11'].forEach((id) =>
    buildDay(id, '2026-12-21', true),
  );
  // توليد أيام 2026-12-22 (اليوم — نافذة المعالجة لم تنتهِ بعد)
  ['emp-1', 'emp-2', 'emp-3', 'emp-4', 'emp-5', 'emp-6', 'emp-11'].forEach((id) =>
    buildDay(id, '2026-12-22', false),
  );
  // توليد أيام نوفمبر 2026 (فترة مقفلة)
  ['emp-1', 'emp-2', 'emp-3'].forEach((id) => buildDay(id, '2026-11-29', true));

  // إضافة استثناء جهاز غير متزامن لجدة
  exceptions.push({
    id: 'ex-dev-jed-offline',
    attendanceDayId: 'ad-emp-8-2026-12-21',
    employeeId: 'emp-8',
    employeeNo: '1008',
    employeeName: 'سلطان الحربي',
    branchId: 'br-jed',
    departmentId: 'dep-ops',
    workDate: '2026-12-22',
    exceptionType: 'UnsyncedDevice',
    description: 'انقطاع اتصال جهاز بوابة المستودع المركزي (DEV-JED-01) لأكثر من 4 ساعات مع انحراف ساعة +38 ثانية.',
    status: 'Open',
    isPeriodClosed: false,
    resolvedBy: null,
    resolvedAtUtc: null,
    resolutionReason: null,
  });

  const integrationJobs: IntegrationJob[] = [
    {
      id: 'job-1',
      traceId: 'trc-8f41a210',
      deviceId: 'dev-ryd-1',
      deviceName: 'بوابة الاستقبال الرئيسية',
      status: 'Succeeded',
      attempt: 1,
      maxAttempts: 3,
      nextRetryAtUtc: null,
      startedAtUtc: '2026-12-22T09:11:45Z',
      finishedAtUtc: '2026-12-22T09:12:00Z',
      importedCount: 48,
      duplicateCount: 3,
      errorDetails: null,
    },
    {
      id: 'job-2',
      traceId: 'trc-9a12b404',
      deviceId: 'dev-jed-1',
      deviceName: 'بوابة المستودع المركزي',
      status: 'Retrying',
      attempt: 2,
      maxAttempts: 3,
      nextRetryAtUtc: '2026-12-22T09:20:00Z',
      startedAtUtc: '2026-12-22T09:10:00Z',
      finishedAtUtc: '2026-12-22T09:10:15Z',
      importedCount: 0,
      duplicateCount: 0,
      errorDetails: 'انتهت مهلة الاتصال بالخادم الوسيط (Timeout after 15s) — إعادة المحاولة المجدولة بعد 5 دقائق.',
    },
    {
      id: 'job-3',
      traceId: 'trc-7c90d112',
      deviceId: 'dev-dxb-1',
      deviceName: 'مدخل مكتب دبي الإقليمي',
      status: 'Succeeded',
      attempt: 1,
      maxAttempts: 3,
      nextRetryAtUtc: null,
      startedAtUtc: '2026-12-22T09:10:40Z',
      finishedAtUtc: '2026-12-22T09:11:00Z',
      importedCount: 19,
      duplicateCount: 1,
      errorDetails: null,
    },
    {
      id: 'job-4',
      traceId: 'trc-4e11f882',
      deviceId: 'dev-jed-1',
      deviceName: 'بوابة المستودع المركزي',
      status: 'Failed',
      attempt: 3,
      maxAttempts: 3,
      nextRetryAtUtc: null,
      startedAtUtc: '2026-12-22T04:15:00Z',
      finishedAtUtc: '2026-12-22T04:36:12Z',
      importedCount: 0,
      duplicateCount: 0,
      errorDetails: 'فشل دائم بعد 3 محاولات متدرجة (1م / 5م / 15م): تعذر الوصول إلى 10.20.4.15.',
    },
  ];

  // المستخدمون الـ 6 لتغطية جميع الأدوار في الوثيقة (كلمة المرور التجريبية موحدة وتجزأ بـ scrypt)
  const demoPassHash = hashPassword('Madar@2026');
  const users: StoredUser[] = [
    {
      id: 'usr-admin',
      username: 'admin',
      fullName: 'م. فيصل الدوسري',
      email: 'admin@madar.sa',
      role: 'Admin',
      roleLabelAr: 'مدير النظام',
      employeeId: null,
      branchIds: ['br-ryd', 'br-jed', 'br-dxb'],
      departmentIds: [],
      isActive: true,
      isLocked: false,
      failedAttempts: 0,
      lastLoginAtUtc: '2026-12-22T08:00:00Z',
      passwordHash: demoPassHash,
    },
    {
      id: 'usr-hr',
      username: 'hr',
      fullName: 'نورة القحطاني',
      email: 'hr@madar.sa',
      role: 'HR',
      roleLabelAr: 'مسؤول الموارد البشرية',
      employeeId: 'emp-2',
      branchIds: ['br-ryd', 'br-jed', 'br-dxb'],
      departmentIds: [],
      isActive: true,
      isLocked: false,
      failedAttempts: 0,
      lastLoginAtUtc: '2026-12-22T07:55:00Z',
      passwordHash: demoPassHash,
    },
    {
      id: 'usr-sup',
      username: 'supervisor',
      fullName: 'خالد العتيبي',
      email: 'supervisor@madar.sa',
      role: 'Supervisor',
      roleLabelAr: 'مشرف فرع/قسم',
      employeeId: 'emp-3',
      branchIds: ['br-ryd'],
      departmentIds: ['dep-it', 'dep-it-sec'],
      isActive: true,
      isLocked: false,
      failedAttempts: 0,
      lastLoginAtUtc: '2026-12-22T08:15:00Z',
      passwordHash: demoPassHash,
    },
    {
      id: 'usr-emp',
      username: 'employee',
      fullName: 'عبدالرحمن السعيدي',
      email: 'employee@madar.sa',
      role: 'Employee',
      roleLabelAr: 'موظف',
      employeeId: 'emp-1',
      branchIds: ['br-ryd'],
      departmentIds: ['dep-it'],
      isActive: true,
      isLocked: false,
      failedAttempts: 0,
      lastLoginAtUtc: '2026-12-22T08:20:00Z',
      passwordHash: demoPassHash,
    },
    {
      id: 'usr-payroll',
      username: 'payroll',
      fullName: 'فهد الشمري',
      email: 'payroll@madar.sa',
      role: 'Payroll',
      roleLabelAr: 'مسؤول الرواتب',
      employeeId: 'emp-5',
      branchIds: ['br-ryd', 'br-jed', 'br-dxb'],
      departmentIds: [],
      isActive: true,
      isLocked: false,
      failedAttempts: 0,
      lastLoginAtUtc: '2026-12-22T09:00:00Z',
      passwordHash: demoPassHash,
    },
    {
      id: 'usr-auditor',
      username: 'auditor',
      fullName: 'د. محمد العسيري',
      email: 'auditor@madar.sa',
      role: 'Auditor',
      roleLabelAr: 'مدقق',
      employeeId: null,
      branchIds: ['br-ryd', 'br-jed', 'br-dxb'],
      departmentIds: [],
      isActive: true,
      isLocked: false,
      failedAttempts: 0,
      lastLoginAtUtc: '2026-12-21T16:40:00Z',
      passwordHash: demoPassHash,
    },
  ];

  const auditLogs: AuditLogEntry[] = [
    {
      id: 'aud-1',
      actorId: 'usr-hr',
      actorName: 'نورة القحطاني',
      actorRole: 'HR',
      action: 'ClosePeriod',
      entityName: 'AttendancePeriod',
      entityId: 'per-2026-11-ryd',
      beforeJson: JSON.stringify({ isClosed: false, closedBy: null }, null, 2),
      afterJson: JSON.stringify({ isClosed: true, closedBy: 'نورة القحطاني' }, null, 2),
      reason: 'إقفال نهائي لفترة نوفمبر 2026 بعد معالجة جميع الاستثناءات واعتمادها للرواتب.',
      ipAddress: '10.10.2.18',
      createdAtUtc: '2026-12-02T11:30:00Z',
    },
    {
      id: 'aud-2',
      actorId: 'usr-hr',
      actorName: 'نورة القحطاني',
      actorRole: 'HR',
      action: 'UpdateShiftVersion',
      entityName: 'Shift',
      entityId: 'sh-std',
      beforeJson: JSON.stringify({ version: 1, graceInMinutes: 10 }, null, 2),
      afterJson: JSON.stringify({ version: 2, graceInMinutes: 15 }, null, 2),
      reason: 'تعديل فترة السماح الصباحية إلى 15 دقيقة مع إصدار نسخة جديدة للسياسة.',
      ipAddress: '10.10.2.18',
      createdAtUtc: '2026-01-01T08:00:00Z',
    },
    {
      id: 'aud-3',
      actorId: 'usr-sup',
      actorName: 'خالد العتيبي',
      actorRole: 'Supervisor',
      action: 'ApproveRequest',
      entityName: 'EmployeeRequest',
      entityId: 'req-1',
      beforeJson: JSON.stringify({ status: 'Pending', currentApprovalStep: 1 }, null, 2),
      afterJson: JSON.stringify({ status: 'Pending', currentApprovalStep: 2 }, null, 2),
      reason: 'موافق — لا يوجد تعارض في جدول التسليمات.',
      ipAddress: '10.10.5.41',
      createdAtUtc: '2026-12-16T08:00:00Z',
    },
  ];

  const savedReportTemplates: SavedReportTemplate[] = [
    {
      id: 'rpt-1',
      name: 'ملخص التأخير والانصراف المبكر الشهري — الرياض',
      reportType: 'LateEarly',
      branchId: 'br-ryd',
      departmentId: '',
      createdBy: 'نورة القحطاني',
      createdAtUtc: '2026-11-28T10:00:00Z',
    },
    {
      id: 'rpt-2',
      name: 'ملف رواتب الفترة المقفلة المعتمد',
      reportType: 'PayrollExport',
      branchId: 'br-ryd',
      departmentId: '',
      createdBy: 'فهد الشمري',
      createdAtUtc: '2026-12-02T12:00:00Z',
    },
  ];

  return {
    companies,
    branches,
    departments,
    employees,
    devices,
    integrationJobs,
    rawPunches,
    shifts,
    workSchedules,
    holidays,
    leaveTypes,
    attendanceDays,
    exceptions,
    requests,
    periods,
    auditLogs,
    users,
    refreshTokens: [],
    savedReportTemplates,
  };
}

export function sanitizeUser(user: StoredUser): UserProfile {
  const { passwordHash: _ignored, ...rest } = user;
  return rest;
}

export function sanitizeDevice(device: StoredDevice): AttendanceDevice {
  const { encryptedConnectionConfig: _ignored, ...rest } = device;
  return rest;
}

export function recordAudit(
  db: MemoryDatabase,
  params: {
    actorId: string;
    actorName: string;
    actorRole: UserRole;
    action: string;
    entityName: string;
    entityId: string;
    before: unknown;
    after: unknown;
    reason: string;
    ipAddress?: string;
  },
): AuditLogEntry {
  const entry: AuditLogEntry = {
    id: `aud-${crypto.randomUUID().slice(0, 8)}`,
    actorId: params.actorId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    action: params.action,
    entityName: params.entityName,
    entityId: params.entityId,
    beforeJson: params.before ? JSON.stringify(params.before, null, 2) : null,
    afterJson: params.after ? JSON.stringify(params.after, null, 2) : null,
    reason: params.reason,
    ipAddress: params.ipAddress || '127.0.0.1',
    createdAtUtc: new Date().toISOString(),
  };
  db.auditLogs.unshift(entry);
  return entry;
}

/**
 * التحقق من نطاق الصلاحيات التنظيمي (Global Query Filter Equivalent)
 */
export function isEmployeeInScope(user: { role: UserRole; employeeId?: string | null; branchIds: string[]; departmentIds: string[] }, emp: { id: string; branchId: string; departmentId: string }): boolean {
  if (user.role === 'Admin' || user.role === 'HR' || user.role === 'Payroll' || user.role === 'Auditor') {
    return user.branchIds.length === 0 || user.branchIds.includes(emp.branchId);
  }
  if (user.role === 'Supervisor') {
    const branchOk = user.branchIds.includes(emp.branchId);
    const deptOk = user.departmentIds.length === 0 || user.departmentIds.includes(emp.departmentId);
    return branchOk && deptOk;
  }
  if (user.role === 'Employee') {
    return user.employeeId === emp.id;
  }
  return false;
}
