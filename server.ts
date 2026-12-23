import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  buildDedupePayload,
  evaluateAttendanceDay,
  formatLocalDateTime,
  localDateTimeToUtcMs,
  PeriodClosedError,
} from './src/shared/attendanceEngine';
import type {
  Employee,
  ImportValidationRow,
  PaginatedResult,
  PunchType,
  RawPunch,
  Shift,
  UserRole,
} from './src/shared/types';
import {
  encryptConnectionConfig,
  escapeCsvCell,
  generateRefreshToken,
  getUtcOffsetMinutes,
  hashPassword,
  sendProblem,
  sha256Hex,
  signJwt,
  verifyJwt,
  verifyPassword,
  type JwtPayload,
} from './server/security';
import {
  createSeedDatabase,
  isEmployeeInScope,
  recordAudit,
  sanitizeDevice,
  sanitizeUser,
} from './server/store';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '5mb' }));

// قاعدة البيانات التشغيلية في الذاكرة (مطابقة لمخطط EF Core الكامل في /backend)
const db = createSeedDatabase();

// Rate limiting بسيط لمحاولات تسجيل الدخول
const loginRateLimits = new Map<string, { count: number; resetAtMs: number }>();

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

function paginate<T>(items: T[], pageRaw: unknown, pageSizeRaw: unknown): PaginatedResult<T> {
  const page = Math.max(1, Number(pageRaw) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(pageSizeRaw) || 10));
  const totalCount = items.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page: safePage,
    pageSize,
    totalCount,
    totalPages,
  };
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    sendProblem(res, 401, 'غير مصرح', 'يجب تسجيل الدخول وتمرير رمز JWT Bearer صالح.', req.originalUrl);
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifyJwt(token);
  if (!payload) {
    sendProblem(res, 401, 'انتهت صلاحية الجلسة', 'رمز الوصول غير صالح أو منتهي الصلاحية. يرجى التجديد.', req.originalUrl);
    return;
  }
  req.user = payload;
  next();
}

function requireRoles(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      sendProblem(res, 401, 'غير مصرح', 'يجب تسجيل الدخول أولاً.', req.originalUrl);
      return;
    }
    if (!roles.includes(req.user.role)) {
      sendProblem(
        res,
        403,
        'صلاحية غير كافية',
        `لا يملك دورك الحالي (${req.user.role}) صلاحية تنفيذ هذه العملية.`,
        req.originalUrl,
      );
      return;
    }
    next();
  };
}

function isDateInClosedPeriod(branchId: string, workDate: string): boolean {
  return db.periods.some(
    (p) => p.branchId === branchId && p.isClosed && workDate >= p.fromDate && workDate <= p.toDate,
  );
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || '127.0.0.1';
}

function getShiftForEmployee(employeeId: string): Shift {
  if (employeeId === 'emp-7') return db.shifts.find((s) => s.id === 'sh-ngt') || db.shifts[0];
  if (employeeId === 'emp-1') return db.shifts.find((s) => s.id === 'sh-flx') || db.shifts[0];
  return db.shifts.find((s) => s.id === 'sh-std') || db.shifts[0];
}

function recalculateEmployeeDay(employeeId: string, workDate: string, actor?: JwtPayload, ip?: string, reason?: string) {
  const emp = db.employees.find((e) => e.id === employeeId);
  if (!emp) return null;
  const br = db.branches.find((b) => b.id === emp.branchId);
  const dept = db.departments.find((d) => d.id === emp.departmentId);
  if (!br || !dept) return null;

  const isClosed = isDateInClosedPeriod(emp.branchId, workDate);
  if (isClosed) {
    throw new PeriodClosedError();
  }

  const shift = getShiftForEmployee(emp.id);
  const empPunches = db.rawPunches
    .filter((p) => p.employeeId === employeeId)
    .map((p) => ({ id: p.id, punchTimeUtc: p.punchTimeUtc, punchType: p.punchType }));
  const approvedReqs = db.requests
    .filter((r) => r.employeeId === employeeId && r.status === 'Approved')
    .map((r) => ({
      category: r.category,
      fromDateTimeUtc: r.fromDateTime,
      toDateTimeUtc: r.toDateTime,
      approved: true,
      label: r.typeName,
    }));
  const holiday = db.holidays.find(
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
    isPeriodClosed: false,
    evaluationWindowEnded: workDate < '2026-12-22',
    punches: empPunches,
    approvedRequests: approvedReqs,
  });

  const existingIdx = db.attendanceDays.findIndex(
    (d) => d.employeeId === employeeId && d.workDate === workDate,
  );
  const before = existingIdx >= 0 ? { ...db.attendanceDays[existingIdx] } : null;
  const dayId = existingIdx >= 0 ? db.attendanceDays[existingIdx].id : `ad-${employeeId}-${workDate}`;

  const updated = {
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
    isLocked: false,
    hasOpenException: out.exceptions.length > 0,
    manualCorrectionNote: reason || (before?.manualCorrectionNote ?? null),
    timeZoneId: br.timeZoneId,
  };

  if (existingIdx >= 0) {
    db.attendanceDays[existingIdx] = updated;
  } else {
    db.attendanceDays.push(updated);
  }

  if (actor) {
    recordAudit(db, {
      actorId: actor.sub,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'RecalculateAttendanceDay',
      entityName: 'AttendanceDay',
      entityId: dayId,
      before,
      after: updated,
      reason: reason || 'إعادة احتساب اليوم عبر محرك الدوام',
      ipAddress: ip,
    });
  }
  return updated;
}

// =========================================================
// 1. المصادقة وإدارة الجلسة (Auth + Refresh Token + Rate Limit)
// =========================================================

app.post('/api/v1/auth/login', (req, res) => {
  const ip = getClientIp(req);
  const now = Date.now();
  const rl = loginRateLimits.get(ip);
  if (rl && rl.resetAtMs > now && rl.count >= 15) {
    sendProblem(res, 429, 'تجاوز حد المحاولات', 'تم تقييد محاولات تسجيل الدخول مؤقتاً. يرجى المحاولة بعد دقيقة.', req.originalUrl);
    return;
  }

  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!username || !password) {
    sendProblem(res, 400, 'بيانات غير مكتملة', 'اسم المستخدم وكلمة المرور حقول مطلوبة.', req.originalUrl);
    return;
  }

  const user = db.users.find((u) => u.username.toLowerCase() === username);
  if (!user || !user.isActive) {
    const nextCount = rl && rl.resetAtMs > now ? rl.count + 1 : 1;
    loginRateLimits.set(ip, { count: nextCount, resetAtMs: now + 60_000 });
    sendProblem(res, 401, 'فشل تسجيل الدخول', 'اسم المستخدم أو كلمة المرور غير صحيحة.', req.originalUrl);
    return;
  }

  if (user.isLocked) {
    sendProblem(res, 403, 'الحساب موقوف مؤقتاً', 'تم قفل الحساب بسبب تكرار محاولات الدخول الخاطئة. تواصل مع مدير النظام.', req.originalUrl);
    return;
  }

  if (!verifyPassword(password, user.passwordHash)) {
    user.failedAttempts += 1;
    if (user.failedAttempts >= 5) user.isLocked = true;
    const nextCount = rl && rl.resetAtMs > now ? rl.count + 1 : 1;
    loginRateLimits.set(ip, { count: nextCount, resetAtMs: now + 60_000 });
    sendProblem(res, 401, 'فشل تسجيل الدخول', 'اسم المستخدم أو كلمة المرور غير صحيحة.', req.originalUrl);
    return;
  }

  user.failedAttempts = 0;
  user.lastLoginAtUtc = new Date().toISOString();

  const accessToken = signJwt({
    sub: user.id,
    username: user.username,
    fullName: user.fullName,
    role: user.role,
    employeeId: user.employeeId,
    branchIds: user.branchIds,
    departmentIds: user.departmentIds,
  }, 1800);

  const refreshToken = generateRefreshToken();
  db.refreshTokens.push({
    token: refreshToken,
    userId: user.id,
    expiresAtMs: now + 7 * 24 * 60 * 60_000,
    revoked: false,
  });

  recordAudit(db, {
    actorId: user.id,
    actorName: user.fullName,
    actorRole: user.role,
    action: 'Login',
    entityName: 'User',
    entityId: user.id,
    before: null,
    after: { username: user.username, role: user.role },
    reason: 'تسجيل دخول ناجح إلى النظام',
    ipAddress: ip,
  });

  res.json({
    accessToken,
    refreshToken,
    expiresInSeconds: 1800,
    user: sanitizeUser(user),
  });
});

app.post('/api/v1/auth/refresh', (req, res) => {
  const token = String(req.body?.refreshToken || '');
  const record = db.refreshTokens.find((t) => t.token === token && !t.revoked);
  if (!record || record.expiresAtMs < Date.now()) {
    sendProblem(res, 401, 'رمز التجديد غير صالح', 'انتهت صلاحية رمز التجديد. يرجى إعادة تسجيل الدخول.', req.originalUrl);
    return;
  }
  const user = db.users.find((u) => u.id === record.userId && u.isActive && !u.isLocked);
  if (!user) {
    sendProblem(res, 401, 'المستخدم غير نشط', 'تعذر تجديد الجلسة لهذا الحساب.', req.originalUrl);
    return;
  }

  // تدوير رمز التجديد (Refresh Token Rotation)
  record.revoked = true;
  const newRefresh = generateRefreshToken();
  db.refreshTokens.push({
    token: newRefresh,
    userId: user.id,
    expiresAtMs: Date.now() + 7 * 24 * 60 * 60_000,
    revoked: false,
  });

  const accessToken = signJwt({
    sub: user.id,
    username: user.username,
    fullName: user.fullName,
    role: user.role,
    employeeId: user.employeeId,
    branchIds: user.branchIds,
    departmentIds: user.departmentIds,
  }, 1800);

  res.json({
    accessToken,
    refreshToken: newRefresh,
    expiresInSeconds: 1800,
    user: sanitizeUser(user),
  });
});

app.post('/api/v1/auth/logout', requireAuth, (req, res) => {
  const refreshToken = String(req.body?.refreshToken || '');
  if (refreshToken) {
    const rec = db.refreshTokens.find((t) => t.token === refreshToken);
    if (rec) rec.revoked = true;
  }
  res.json({ ok: true });
});

app.get('/api/v1/auth/me', requireAuth, (req, res) => {
  const user = db.users.find((u) => u.id === req.user!.sub);
  if (!user) {
    sendProblem(res, 404, 'المستخدم غير موجود', 'تعذر العثور على الحساب الحالي.', req.originalUrl);
    return;
  }
  res.json(sanitizeUser(user));
});

// جميع المسارات التالية محمية بـ JWT
app.use('/api/v1', (req, res, next) => {
  if (req.path.startsWith('/auth/login') || req.path.startsWith('/auth/refresh')) {
    return next();
  }
  requireAuth(req, res, next);
});

// =========================================================
// 2. لوحة التحكم الرئيسية (FE-04 Dashboard)
// =========================================================

app.get('/api/v1/dashboard', (req, res) => {
  const workDate = String(req.query.workDate || '2026-12-21');
  const branchId = String(req.query.branchId || '');
  const departmentId = String(req.query.departmentId || '');

  const scopedEmployees = db.employees.filter((e) => {
    if (!isEmployeeInScope(req.user!, e)) return false;
    if (branchId && e.branchId !== branchId) return false;
    if (departmentId && e.departmentId !== departmentId) return false;
    return e.status === 'Active';
  });
  const empIds = new Set(scopedEmployees.map((e) => e.id));

  const days = db.attendanceDays.filter((d) => d.workDate === workDate && empIds.has(d.employeeId));
  const openExceptions = db.exceptions.filter(
    (ex) => ex.status === 'Open' && empIds.has(ex.employeeId),
  );
  const scopedDevices = db.devices
    .filter((d) => {
      if (branchId && d.branchId !== branchId) return false;
      if (req.user!.role === 'Supervisor' || req.user!.role === 'Employee') {
        return req.user!.branchIds.includes(d.branchId);
      }
      return true;
    })
    .map(sanitizeDevice);
  const offlineDevices = scopedDevices.filter((d) => d.status === 'Offline' || d.status === 'Error');
  const pendingRequests = db.requests.filter(
    (r) => r.status === 'Pending' && empIds.has(r.employeeId),
  );

  const presentCount = days.filter((d) => d.status === 'Present').length;
  const lateCount = days.filter((d) => d.status === 'Late').length;
  const absentCount = days.filter((d) => d.status === 'Absent').length;
  const onLeaveCount = days.filter((d) => d.status === 'OnLeave').length;
  const missionCount = days.filter((d) => d.status === 'Mission').length;

  const branchBreakdown = db.branches
    .filter((b) => (!branchId || b.id === branchId) && (req.user!.branchIds.length === 0 || req.user!.branchIds.includes(b.id)))
    .map((b) => {
      const bEmps = scopedEmployees.filter((e) => e.branchId === b.id);
      const bIds = new Set(bEmps.map((e) => e.id));
      const bDays = days.filter((d) => bIds.has(d.employeeId));
      return {
        branchId: b.id,
        branchName: b.name,
        expected: bEmps.length,
        present: bDays.filter((d) => d.status === 'Present').length,
        late: bDays.filter((d) => d.status === 'Late').length,
        absent: bDays.filter((d) => d.status === 'Absent').length,
        onLeave: bDays.filter((d) => d.status === 'OnLeave').length,
      };
    });

  res.json({
    workDate,
    expectedCount: scopedEmployees.length,
    presentCount,
    lateCount,
    absentCount,
    onLeaveCount,
    missionCount,
    openExceptionsCount: openExceptions.length,
    offlineDevicesCount: offlineDevices.length,
    pendingRequestsCount: pendingRequests.length,
    branchBreakdown,
    recentExceptions: openExceptions.slice(0, 6),
    offlineDevices,
  });
});

// =========================================================
// 3. الهيكل التنظيمي والموظفين والنقل والاستيراد (BE-05, BE-06 / FE-05)
// =========================================================

app.get('/api/v1/org', (_req, res) => {
  res.json({
    companies: db.companies,
    branches: db.branches,
    departments: db.departments,
  });
});

app.post('/api/v1/org/branches', requireRoles('Admin', 'HR'), (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const name = String(req.body?.name || '').trim();
  const timeZoneId = String(req.body?.timeZoneId || 'Asia/Riyadh').trim();
  const city = String(req.body?.city || '').trim();
  if (!code || !name) {
    sendProblem(res, 400, 'بيانات غير مكتملة', 'رمز الفرع واسم الفرع مطلوبان.', req.originalUrl);
    return;
  }
  if (db.branches.some((b) => b.code === code)) {
    sendProblem(res, 409, 'تعارض في الرمز', `رمز الفرع ${code} مسجل مسبقاً.`, req.originalUrl);
    return;
  }
  const branch = { id: `br-${crypto.randomUUID().slice(0, 6)}`, companyId: 'cmp-1', code, name, timeZoneId, city, isActive: true };
  db.branches.push(branch);
  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'CreateBranch',
    entityName: 'Branch',
    entityId: branch.id,
    before: null,
    after: branch,
    reason: `إضافة فرع جديد: ${name}`,
    ipAddress: getClientIp(req),
  });
  res.status(201).json(branch);
});

app.get('/api/v1/employees', (req, res) => {
  const search = String(req.query.search || '').trim().toLowerCase();
  const branchId = String(req.query.branchId || '');
  const departmentId = String(req.query.departmentId || '');
  const status = String(req.query.status || '');

  const filtered = db.employees.filter((e) => {
    if (!isEmployeeInScope(req.user!, e)) return false;
    if (branchId && e.branchId !== branchId) return false;
    if (departmentId && e.departmentId !== departmentId) return false;
    if (status && e.status !== status) return false;
    if (search) {
      const match =
        e.fullName.toLowerCase().includes(search) ||
        e.employeeNo.toLowerCase().includes(search) ||
        e.jobTitle.toLowerCase().includes(search) ||
        e.email.toLowerCase().includes(search);
      if (!match) return false;
    }
    return true;
  });

  res.json(paginate(filtered, req.query.page, req.query.pageSize));
});

app.get('/api/v1/employees/:id', (req, res) => {
  const emp = db.employees.find((e) => e.id === req.params.id);
  if (!emp) {
    sendProblem(res, 404, 'الموظف غير موجود', 'لم يتم العثور على الموظف المطلوب.', req.originalUrl);
    return;
  }
  if (!isEmployeeInScope(req.user!, emp)) {
    sendProblem(res, 403, 'خارج نطاق الصلاحية', 'لا يُسمح لك بالاطلاع على بيانات موظف خارج فرعك أو قسمك المصرح به.', req.originalUrl);
    return;
  }
  res.json(emp);
});

app.post('/api/v1/employees', requireRoles('Admin', 'HR'), (req, res) => {
  const employeeNo = String(req.body?.employeeNo || '').trim();
  const fullName = String(req.body?.fullName || '').trim();
  const email = String(req.body?.email || '').trim();
  const phone = String(req.body?.phone || '').trim();
  const jobTitle = String(req.body?.jobTitle || '').trim();
  const branchId = String(req.body?.branchId || '');
  const departmentId = String(req.body?.departmentId || '');
  const hireDate = String(req.body?.hireDate || '2026-12-22');
  const deviceId = String(req.body?.deviceId || '');
  const deviceUserCode = String(req.body?.deviceUserCode || '').trim();

  if (!employeeNo || !fullName || !branchId || !departmentId) {
    sendProblem(res, 400, 'بيانات غير مكتملة', 'الرقم الوظيفي، الاسم، الفرع، والقسم حقول إلزامية.', req.originalUrl);
    return;
  }
  if (db.employees.some((e) => e.employeeNo === employeeNo)) {
    sendProblem(res, 409, 'الرقم الوظيفي مكرر', `الرقم الوظيفي ${employeeNo} مستخدم لموظف آخر.`, req.originalUrl);
    return;
  }
  if (deviceId && deviceUserCode) {
    const dupDeviceUser = db.employees.some((e) =>
      e.deviceIdentities.some((di) => di.deviceId === deviceId && di.deviceUserCode === deviceUserCode),
    );
    if (dupDeviceUser) {
      sendProblem(res, 409, 'معرّف جهاز مكرر', `معرّف البصمة ${deviceUserCode} مرتبط بموظف آخر على نفس الجهاز.`, req.originalUrl);
      return;
    }
  }

  const dev = db.devices.find((d) => d.id === deviceId);
  const emp: Employee = {
    id: `emp-${crypto.randomUUID().slice(0, 6)}`,
    employeeNo,
    fullName,
    email,
    phone,
    jobTitle,
    branchId,
    departmentId,
    managerId: null,
    hireDate,
    status: 'Active',
    effectiveFrom: hireDate,
    effectiveTo: null,
    deviceIdentities:
      deviceId && deviceUserCode
        ? [{ id: `edi-${crypto.randomUUID().slice(0, 6)}`, employeeId: '', deviceId, deviceCode: dev?.deviceCode, deviceUserCode, isActive: true }]
        : [],
    transferHistory: [],
  };
  emp.deviceIdentities.forEach((di) => (di.employeeId = emp.id));
  db.employees.unshift(emp);

  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'CreateEmployee',
    entityName: 'Employee',
    entityId: emp.id,
    before: null,
    after: emp,
    reason: `إضافة ملف موظف جديد: ${fullName} (${employeeNo})`,
    ipAddress: getClientIp(req),
  });
  res.status(201).json(emp);
});

app.post('/api/v1/employees/:id/transfer', requireRoles('Admin', 'HR'), (req, res) => {
  const emp = db.employees.find((e) => e.id === req.params.id);
  if (!emp) {
    sendProblem(res, 404, 'الموظف غير موجود', 'تعذر العثور على الموظف.', req.originalUrl);
    return;
  }
  const toBranchId = String(req.body?.toBranchId || emp.branchId);
  const toDepartmentId = String(req.body?.toDepartmentId || emp.departmentId);
  const effectiveFrom = String(req.body?.effectiveFrom || '').trim();
  const reason = String(req.body?.reason || '').trim();

  if (!effectiveFrom || !reason) {
    sendProblem(res, 400, 'بيانات ناقصة', 'تاريخ السريان وسبب النقل حقول إلزامية.', req.originalUrl);
    return;
  }

  const before = { branchId: emp.branchId, departmentId: emp.departmentId };
  const transfer = {
    id: `tr-${crypto.randomUUID().slice(0, 6)}`,
    employeeId: emp.id,
    fromBranchId: emp.branchId,
    toBranchId,
    fromDepartmentId: emp.departmentId,
    toDepartmentId,
    effectiveFrom,
    reason,
    createdBy: req.user!.fullName,
    createdAtUtc: new Date().toISOString(),
  };
  emp.transferHistory.unshift(transfer);
  emp.branchId = toBranchId;
  emp.departmentId = toDepartmentId;
  emp.effectiveFrom = effectiveFrom;

  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'TransferEmployee',
    entityName: 'Employee',
    entityId: emp.id,
    before,
    after: { branchId: toBranchId, departmentId: toDepartmentId, effectiveFrom },
    reason,
    ipAddress: getClientIp(req),
  });
  res.json(emp);
});

app.post('/api/v1/employees/:id/device-identities', requireRoles('Admin', 'HR'), (req, res) => {
  const emp = db.employees.find((e) => e.id === req.params.id);
  if (!emp) {
    sendProblem(res, 404, 'الموظف غير موجود', 'تعذر العثور على الموظف.', req.originalUrl);
    return;
  }
  const deviceId = String(req.body?.deviceId || '').trim();
  const deviceUserCode = String(req.body?.deviceUserCode || '').trim();
  if (!deviceId || !deviceUserCode) {
    sendProblem(res, 400, 'بيانات ناقصة', 'يجب اختيار الجهاز وإدخال معرّف الموظف على الجهاز.', req.originalUrl);
    return;
  }
  const duplicate = db.employees.some((e) =>
    e.deviceIdentities.some((di) => di.deviceId === deviceId && di.deviceUserCode === deviceUserCode),
  );
  if (duplicate) {
    sendProblem(res, 409, 'معرّف مكرر', `الرقم ${deviceUserCode} مستخدم مسبقاً على نفس الجهاز ولا يمكن تكراره.`, req.originalUrl);
    return;
  }
  const dev = db.devices.find((d) => d.id === deviceId);
  const identity = {
    id: `edi-${crypto.randomUUID().slice(0, 6)}`,
    employeeId: emp.id,
    deviceId,
    deviceCode: dev?.deviceCode,
    deviceUserCode,
    isActive: true,
  };
  emp.deviceIdentities.push(identity);

  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'LinkDeviceIdentity',
    entityName: 'EmployeeDeviceIdentity',
    entityId: identity.id,
    before: null,
    after: identity,
    reason: `ربط الموظف ${emp.employeeNo} بمعرّف جهاز ${deviceUserCode}`,
    ipAddress: getClientIp(req),
  });
  res.status(201).json(identity);
});

app.post('/api/v1/employees/import', requireRoles('Admin', 'HR'), (req, res) => {
  const dryRun = req.body?.dryRun !== false;
  const csvText = String(req.body?.csvText || '').trim();
  if (!csvText) {
    sendProblem(res, 400, 'ملف فارغ', 'يرجى رفع أو لصق بيانات CSV صالحة قبل الفحص.', req.originalUrl);
    return;
  }

  const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const dataLines = lines[0]?.includes('employeeNo') || lines[0]?.includes('الرقم الوظيفي') ? lines.slice(1) : lines;
  const existingNos = new Set(db.employees.map((e) => e.employeeNo));
  const seenInBatch = new Set<string>();
  const rows: ImportValidationRow[] = [];

  dataLines.forEach((line, idx) => {
    const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const [employeeNo = '', fullName = '', branchCode = '', departmentCode = '', deviceUserCode = '', hireDate = '2026-12-22'] = cols;
    const errors: string[] = [];

    if (!employeeNo) errors.push('الرقم الوظيفي مفقود.');
    else if (existingNos.has(employeeNo)) errors.push(`الرقم الوظيفي (${employeeNo}) مسجل مسبقاً في النظام.`);
    else if (seenInBatch.has(employeeNo)) errors.push(`الرقم الوظيفي (${employeeNo}) مكرر داخل نفس الملف.`);

    if (!fullName || fullName.length < 3) errors.push('الاسم الكامل غير صالح أو أقل من 3 أحرف.');
    const br = db.branches.find((b) => b.code.toUpperCase() === branchCode.toUpperCase());
    if (!br) errors.push(`رمز الفرع (${branchCode || 'فارغ'}) غير معرف.`);
    const dep = db.departments.find((d) => d.code.toUpperCase() === departmentCode.toUpperCase());
    if (!dep) errors.push(`رمز القسم (${departmentCode || 'فارغ'}) غير معرف.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(hireDate)) errors.push('صيغة تاريخ التعيين يجب أن تكون YYYY-MM-DD.');

    if (employeeNo) seenInBatch.add(employeeNo);
    rows.push({
      rowNumber: idx + 1,
      employeeNo,
      fullName,
      branchCode,
      departmentCode,
      deviceUserCode,
      hireDate,
      isValid: errors.length === 0,
      errors,
    });
  });

  const validRows = rows.filter((r) => r.isValid);
  const invalidRows = rows.length - validRows.length;
  let committedCount = 0;

  if (!dryRun) {
    if (invalidRows > 0) {
      sendProblem(
        res,
        400,
        'توجد أخطاء في ملف الاستيراد',
        `لا يمكن اعتماد الحفظ لوجود ${invalidRows} صف غير صالح. يرجى تصحيح الأخطاء وإعادة الفحص.`,
        req.originalUrl,
      );
      return;
    }
    for (const r of validRows) {
      const br = db.branches.find((b) => b.code.toUpperCase() === r.branchCode.toUpperCase())!;
      const dep = db.departments.find((d) => d.code.toUpperCase() === r.departmentCode.toUpperCase())!;
      const newEmp: Employee = {
        id: `emp-${crypto.randomUUID().slice(0, 6)}`,
        employeeNo: r.employeeNo,
        fullName: r.fullName,
        email: `${r.employeeNo}@madar.sa`,
        phone: '',
        jobTitle: 'موظف جديد',
        branchId: br.id,
        departmentId: dep.id,
        managerId: null,
        hireDate: r.hireDate,
        status: 'Active',
        effectiveFrom: r.hireDate,
        effectiveTo: null,
        deviceIdentities: r.deviceUserCode
          ? [{ id: `edi-${crypto.randomUUID().slice(0, 6)}`, employeeId: '', deviceId: null, deviceUserCode: r.deviceUserCode, isActive: true }]
          : [],
        transferHistory: [],
      };
      newEmp.deviceIdentities.forEach((di) => (di.employeeId = newEmp.id));
      db.employees.unshift(newEmp);
      committedCount++;
    }
    recordAudit(db, {
      actorId: req.user!.sub,
      actorName: req.user!.fullName,
      actorRole: req.user!.role,
      action: 'ImportEmployees',
      entityName: 'Employee',
      entityId: 'batch-import',
      before: null,
      after: { committedCount },
      reason: `استيراد جماعي معتمد لـ ${committedCount} موظف بعد الفحص المسبق (Dry-Run)`,
      ipAddress: getClientIp(req),
    });
  }

  res.json({
    dryRun,
    totalRows: rows.length,
    validRows: validRows.length,
    invalidRows,
    committedCount,
    rows,
  });
});

// =========================================================
// 4. الأجهزة ومراقبة المزامنة IntegrationJob (BE-07, BE-09 / FE-06)
// =========================================================

app.get('/api/v1/devices', (req, res) => {
  const scoped = db.devices
    .filter((d) => req.user!.branchIds.length === 0 || req.user!.branchIds.includes(d.branchId))
    .map(sanitizeDevice);
  res.json({
    devices: scoped,
    jobs: db.integrationJobs,
  });
});

app.post('/api/v1/devices', requireRoles('Admin'), (req, res) => {
  const deviceCode = String(req.body?.deviceCode || '').trim().toUpperCase();
  const name = String(req.body?.name || '').trim();
  const model = String(req.body?.model || '').trim();
  const serialNo = String(req.body?.serialNo || '').trim();
  const branchId = String(req.body?.branchId || '');
  const location = String(req.body?.location || '').trim();
  const ipAddress = String(req.body?.ipAddress || '').trim();
  const connectionType = (req.body?.connectionType || 'PushApi') as 'PushApi' | 'PullSdk' | 'Middleware' | 'FileImport';
  const br = db.branches.find((b) => b.id === branchId);

  if (!deviceCode || !name || !serialNo || !br) {
    sendProblem(res, 400, 'بيانات غير مكتملة', 'رمز الجهاز، الاسم، الرقم التسلسلي، والفرع حقول مطلوبة.', req.originalUrl);
    return;
  }
  if (db.devices.some((d) => d.deviceCode === deviceCode || d.serialNo === serialNo)) {
    sendProblem(res, 409, 'تعارض في بيانات الجهاز', 'رمز الجهاز أو الرقم التسلسلي مسجل مسبقاً.', req.originalUrl);
    return;
  }

  const secretConfig = JSON.stringify({ host: ipAddress, token: req.body?.apiSecret || 'unset' });
  const dev = {
    id: `dev-${crypto.randomUUID().slice(0, 6)}`,
    deviceCode,
    name,
    model,
    serialNo,
    branchId,
    location,
    ipAddress,
    connectionType,
    timeZoneId: br.timeZoneId,
    status: 'Online' as const,
    lastContactAtUtc: new Date().toISOString(),
    lastSyncAtUtc: null,
    clockDriftSeconds: 0,
    receivedPunchesCount: 0,
    hasEncryptedConfig: true,
    encryptedConnectionConfig: encryptConnectionConfig(secretConfig),
  };
  db.devices.push(dev);

  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'CreateDevice',
    entityName: 'AttendanceDevice',
    entityId: dev.id,
    before: null,
    after: sanitizeDevice(dev),
    reason: `تسجيل جهاز حضور جديد: ${name} (${deviceCode}) مع تشفير إعدادات الاتصال`,
    ipAddress: getClientIp(req),
  });

  res.status(201).json(sanitizeDevice(dev));
});

app.post('/api/v1/devices/:id/sync', requireRoles('Admin', 'HR'), (req, res) => {
  const dev = db.devices.find((d) => d.id === req.params.id);
  if (!dev) {
    sendProblem(res, 404, 'الجهاز غير موجود', 'لم يتم العثور على الجهاز المطلوب.', req.originalUrl);
    return;
  }

  const nowIso = new Date().toISOString();
  const isOffline = dev.status === 'Offline' || dev.status === 'Error';

  if (isOffline && !req.body?.forceReconnect) {
    // عزل الفشل مع جدولة Exponential Backoff (1م، 5م، 15م)
    const job = {
      id: `job-${crypto.randomUUID().slice(0, 6)}`,
      traceId: `trc-${crypto.randomUUID().slice(0, 8)}`,
      deviceId: dev.id,
      deviceName: dev.name,
      status: 'Retrying' as const,
      attempt: 1,
      maxAttempts: 3,
      nextRetryAtUtc: new Date(Date.now() + 60_000).toISOString(),
      startedAtUtc: nowIso,
      finishedAtUtc: nowIso,
      importedCount: 0,
      duplicateCount: 0,
      errorDetails: `تعذر الاتصال بالجهاز (${dev.ipAddress}). تم عزل الخطأ وجدولة إعادة المحاولة بعد 1 دقيقة دون التأثير على باقي الأجهزة.`,
    };
    db.integrationJobs.unshift(job);
    res.json({ device: sanitizeDevice(dev), job });
    return;
  }

  dev.status = 'Online';
  dev.lastContactAtUtc = nowIso;
  dev.lastSyncAtUtc = nowIso;
  dev.clockDriftSeconds = Math.floor(Math.random() * 5) - 2;
  const imported = 6;
  const duplicates = 2;
  dev.receivedPunchesCount += imported;

  const job = {
    id: `job-${crypto.randomUUID().slice(0, 6)}`,
    traceId: `trc-${crypto.randomUUID().slice(0, 8)}`,
    deviceId: dev.id,
    deviceName: dev.name,
    status: 'Succeeded' as const,
    attempt: 1,
    maxAttempts: 3,
    nextRetryAtUtc: null,
    startedAtUtc: nowIso,
    finishedAtUtc: new Date(Date.now() + 1400).toISOString(),
    importedCount: imported,
    duplicateCount: duplicates,
    errorDetails: null,
  };
  db.integrationJobs.unshift(job);

  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'ManualDeviceSync',
    entityName: 'IntegrationJob',
    entityId: job.id,
    before: null,
    after: { deviceCode: dev.deviceCode, imported, duplicates, clockDriftSeconds: dev.clockDriftSeconds },
    reason: 'مزامنة يدوية للجهاز عبر المحوّل القياسي',
    ipAddress: getClientIp(req),
  });

  res.json({ device: sanitizeDevice(dev), job });
});

// =========================================================
// 5. الورديات والجداول والعطل (BE-10 / FE-07)
// =========================================================

app.get('/api/v1/shifts', (_req, res) => {
  res.json({
    shifts: db.shifts,
    schedules: db.workSchedules,
    holidays: db.holidays,
  });
});

app.post('/api/v1/shifts', requireRoles('Admin', 'HR'), (req, res) => {
  const name = String(req.body?.name || '').trim();
  const code = String(req.body?.code || '').trim().toUpperCase();
  const type = (req.body?.type || 'Fixed') as Shift['type'];
  const startTime = String(req.body?.startTime || '08:00');
  const endTime = String(req.body?.endTime || '16:00');
  const crossesMidnight = Boolean(req.body?.crossesMidnight) || type === 'Night';
  const graceInMinutes = Number(req.body?.graceInMinutes ?? 15);
  const graceOutMinutes = Number(req.body?.graceOutMinutes ?? 10);
  const breakDuration = Number(req.body?.breakMinutes ?? 30);

  if (!name || !code || !/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
    sendProblem(res, 400, 'مدخلات زمنية غير منطقية', 'يرجى التحقق من اسم الوردية ورمزها وصيغة الأوقات (HH:mm).', req.originalUrl);
    return;
  }

  if (!crossesMidnight && endTime <= startTime) {
    sendProblem(
      res,
      400,
      'نطاق وقت غير منطقي',
      'وقت نهاية الوردية يجب أن يكون بعد وقت البداية للورديات غير العابرة لمنتصف الليل. فعّل خيار (عابرة لمنتصف الليل) للورديات الليلية.',
      req.originalUrl,
    );
    return;
  }

  if (graceInMinutes < 0 || graceInMinutes > 180 || graceOutMinutes < 0 || graceOutMinutes > 120) {
    sendProblem(res, 400, 'فترة سماح غير صالحة', 'فترة السماح يجب أن تكون بين 0 و180 دقيقة.', req.originalUrl);
    return;
  }

  const existing = db.shifts.find((s) => s.id === req.body?.id);
  if (existing) {
    // إصدار نسخة جديدة Policy Versioning دون تعديل نتائج الفترات السابقة
    const before = { ...existing };
    existing.version += 1;
    existing.name = name;
    existing.type = type;
    existing.startTime = startTime;
    existing.endTime = endTime;
    existing.crossesMidnight = crossesMidnight;
    existing.graceInMinutes = graceInMinutes;
    existing.graceOutMinutes = graceOutMinutes;
    existing.effectiveFrom = String(req.body?.effectiveFrom || new Date().toISOString().slice(0, 10));
    existing.breaks = breakDuration > 0
      ? [{ id: `brk-${Date.now()}`, name: 'استراحة معتمدة', startTime: '12:00', endTime: '12:30', durationMinutes: breakDuration, isPaid: false }]
      : [];

    recordAudit(db, {
      actorId: req.user!.sub,
      actorName: req.user!.fullName,
      actorRole: req.user!.role,
      action: 'UpdateShiftVersion',
      entityName: 'Shift',
      entityId: existing.id,
      before,
      after: existing,
      reason: String(req.body?.reason || `إصدار نسخة سياسة جديدة V${existing.version} للوردية ${existing.code}`),
      ipAddress: getClientIp(req),
    });
    res.json(existing);
    return;
  }

  const shift: Shift = {
    id: `sh-${crypto.randomUUID().slice(0, 6)}`,
    code,
    name,
    type,
    startTime,
    endTime,
    crossesMidnight,
    graceInMinutes,
    graceOutMinutes,
    earlyWindowMinutes: 120,
    lateWindowMinutes: 240,
    overtimeMinMinutes: Number(req.body?.overtimeMinMinutes ?? 30),
    requiresOvertimeApproval: true,
    roundingMinutes: Number(req.body?.roundingMinutes ?? 5),
    lateFromShiftStart: Boolean(req.body?.lateFromShiftStart),
    requiredWorkMinutes: Number(req.body?.requiredWorkMinutes ?? 480),
    version: 1,
    effectiveFrom: String(req.body?.effectiveFrom || '2026-12-22'),
    breaks: breakDuration > 0
      ? [{ id: `brk-${Date.now()}`, name: 'استراحة معتمدة', startTime: '12:00', endTime: '12:30', durationMinutes: breakDuration, isPaid: false }]
      : [],
    isActive: true,
  };
  db.shifts.push(shift);

  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'CreateShift',
    entityName: 'Shift',
    entityId: shift.id,
    before: null,
    after: shift,
    reason: `إنشاء وردية جديدة: ${name}`,
    ipAddress: getClientIp(req),
  });
  res.status(201).json(shift);
});

app.post('/api/v1/holidays', requireRoles('Admin', 'HR'), (req, res) => {
  const name = String(req.body?.name || '').trim();
  const holidayDate = String(req.body?.holidayDate || '').trim();
  const branchId = req.body?.branchId ? String(req.body.branchId) : null;
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(holidayDate)) {
    sendProblem(res, 400, 'بيانات غير صالحة', 'اسم العطلة والتاريخ بصيغة YYYY-MM-DD مطلوبان.', req.originalUrl);
    return;
  }
  const hol = { id: `hol-${crypto.randomUUID().slice(0, 6)}`, name, holidayDate, branchId };
  db.holidays.push(hol);
  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'CreateHoliday',
    entityName: 'Holiday',
    entityId: hol.id,
    before: null,
    after: hol,
    reason: `إضافة عطلة رسمية: ${name}`,
    ipAddress: getClientIp(req),
  });
  res.status(201).json(hol);
});

// =========================================================
// 6. الحركات الخام (Append-Only Idempotent) والحضور اليومي (BE-08, BE-11 / FE-08)
// =========================================================

app.get('/api/v1/punches', (req, res) => {
  const deviceId = String(req.query.deviceId || '');
  const employeeId = String(req.query.employeeId || '');
  const fromDate = String(req.query.fromDate || '');
  const toDate = String(req.query.toDate || '');

  const filtered = db.rawPunches
    .filter((p) => {
      if (req.user!.role === 'Employee' && p.employeeId !== req.user!.employeeId) return false;
      if (req.user!.role === 'Supervisor' && p.employeeId) {
        const emp = db.employees.find((e) => e.id === p.employeeId);
        if (!emp || !isEmployeeInScope(req.user!, emp)) return false;
      }
      if (deviceId && p.deviceId !== deviceId) return false;
      if (employeeId && p.employeeId !== employeeId) return false;
      const d = p.localPunchTime.slice(0, 10);
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    })
    .sort((a, b) => Date.parse(b.punchTimeUtc) - Date.parse(a.punchTimeUtc));

  res.json(paginate(filtered, req.query.page, req.query.pageSize));
});

app.post('/api/v1/punches/batch', requireRoles('Admin', 'HR'), (req, res) => {
  const punchesInput = Array.isArray(req.body?.punches) ? req.body.punches : [];
  if (punchesInput.length === 0) {
    sendProblem(res, 400, 'دفعة فارغة', 'يجب تمرير مصفوفة حركات واحدة على الأقل.', req.originalUrl);
    return;
  }

  let insertedCount = 0;
  let duplicateCount = 0;
  const insertedIds: string[] = [];

  for (const item of punchesInput) {
    const deviceId = String(item.deviceId || '');
    const deviceUserCode = String(item.deviceUserCode || '');
    const punchTimeUtc = String(item.punchTimeUtc || '');
    const punchType = (item.punchType || 'CheckIn') as PunchType;
    const externalId = item.externalId ? String(item.externalId) : null;
    const dev = db.devices.find((d) => d.id === deviceId);
    if (!dev || !deviceUserCode || !Number.isFinite(Date.parse(punchTimeUtc))) continue;

    const dedupeHash = sha256Hex(buildDedupePayload(deviceId, deviceUserCode, punchTimeUtc, punchType, externalId));
    const exists = db.rawPunches.some(
      (p) =>
        p.dedupeHash === dedupeHash ||
        (externalId && p.deviceId === deviceId && p.externalId === externalId),
    );
    if (exists) {
      duplicateCount++;
      continue;
    }

    const matchedEmp = db.employees.find((e) =>
      e.deviceIdentities.some((di) => di.deviceUserCode === deviceUserCode && (di.deviceId === deviceId || di.deviceId === null)),
    );
    const offset = getUtcOffsetMinutes(dev.timeZoneId);
    const newPunch: RawPunch = {
      id: `rp-${crypto.randomUUID().slice(0, 8)}`,
      deviceId,
      deviceCode: dev.deviceCode,
      deviceUserCode,
      employeeId: matchedEmp?.id ?? null,
      employeeName: matchedEmp?.fullName,
      employeeNo: matchedEmp?.employeeNo,
      externalId,
      dedupeHash,
      punchTimeUtc,
      localPunchTime: formatLocalDateTime(punchTimeUtc, offset),
      timeZoneId: dev.timeZoneId,
      punchType,
      source: 'Device',
      receivedAtUtc: new Date().toISOString(),
    };
    db.rawPunches.unshift(newPunch);
    dev.receivedPunchesCount += 1;
    insertedCount++;
    insertedIds.push(newPunch.id);
  }

  db.integrationJobs.unshift({
    id: `job-${crypto.randomUUID().slice(0, 6)}`,
    traceId: `trc-${crypto.randomUUID().slice(0, 8)}`,
    deviceId: String(punchesInput[0]?.deviceId || 'batch'),
    deviceName: 'استيراد دفعة حركات (API Batch)',
    status: 'Succeeded',
    attempt: 1,
    maxAttempts: 1,
    nextRetryAtUtc: null,
    startedAtUtc: new Date().toISOString(),
    finishedAtUtc: new Date().toISOString(),
    importedCount: insertedCount,
    duplicateCount,
    errorDetails: null,
  });

  res.status(200).json({ insertedCount, duplicateCount, insertedIds });
});

app.get('/api/v1/attendance/days', (req, res) => {
  const fromDate = String(req.query.fromDate || '');
  const toDate = String(req.query.toDate || '');
  const branchId = String(req.query.branchId || '');
  const departmentId = String(req.query.departmentId || '');
  const status = String(req.query.status || '');
  const search = String(req.query.search || '').trim().toLowerCase();

  const filtered = db.attendanceDays
    .filter((d) => {
      const emp = db.employees.find((e) => e.id === d.employeeId);
      if (!emp || !isEmployeeInScope(req.user!, emp)) return false;
      if (branchId && d.branchId !== branchId) return false;
      if (departmentId && d.departmentId !== departmentId) return false;
      if (status && d.status !== status) return false;
      if (fromDate && d.workDate < fromDate) return false;
      if (toDate && d.workDate > toDate) return false;
      if (search && !`${d.employeeName} ${d.employeeNo}`.toLowerCase().includes(search)) return false;
      return true;
    })
    .sort((a, b) => b.workDate.localeCompare(a.workDate) || (a.employeeNo || '').localeCompare(b.employeeNo || ''));

  res.json(paginate(filtered, req.query.page, req.query.pageSize));
});

app.post('/api/v1/attendance/recalculate', requireRoles('Admin', 'HR', 'Supervisor'), (req, res) => {
  const branchId = String(req.body?.branchId || '');
  const employeeId = String(req.body?.employeeId || '');
  const workDate = String(req.body?.workDate || '2026-12-21');
  const reason = String(req.body?.reason || '').trim();

  if (!reason) {
    sendProblem(res, 400, 'السبب إلزامي', 'يجب إدخال سبب واضح لعملية إعادة الاحتساب.', req.originalUrl);
    return;
  }

  try {
    if (employeeId) {
      const emp = db.employees.find((e) => e.id === employeeId);
      if (!emp) {
        sendProblem(res, 404, 'الموظف غير موجود', 'تعذر العثور على الموظف.', req.originalUrl);
        return;
      }
      if (!isEmployeeInScope(req.user!, emp)) {
        sendProblem(res, 403, 'خارج النطاق', 'لا تملك صلاحية إعادة احتساب موظف خارج نطاقك التنظيمي.', req.originalUrl);
        return;
      }
      const updated = recalculateEmployeeDay(employeeId, workDate, req.user!, getClientIp(req), reason);
      res.json({ recalculatedCount: updated ? 1 : 0, items: updated ? [updated] : [] });
      return;
    }

    const targets = db.employees.filter((e) => {
      if (!isEmployeeInScope(req.user!, e)) return false;
      if (branchId && e.branchId !== branchId) return false;
      return e.status === 'Active';
    });
    const results = targets.map((e) => recalculateEmployeeDay(e.id, workDate, req.user!, getClientIp(req), reason)).filter(Boolean);
    res.json({ recalculatedCount: results.length, items: results });
  } catch (err) {
    if (err instanceof PeriodClosedError) {
      sendProblem(res, 409, 'فترة حضور مقفلة', err.message, req.originalUrl);
      return;
    }
    throw err;
  }
});

// =========================================================
// 7. مركز الاستثناءات والتصحيح اليدوي (BE-12 / FE-09)
// =========================================================

app.get('/api/v1/exceptions', (req, res) => {
  const status = String(req.query.status || '');
  const exceptionType = String(req.query.type || '');

  const filtered = db.exceptions
    .filter((ex) => {
      const emp = db.employees.find((e) => e.id === ex.employeeId);
      if (!emp || !isEmployeeInScope(req.user!, emp)) return false;
      if (status && ex.status !== status) return false;
      if (exceptionType && ex.exceptionType !== exceptionType) return false;
      return true;
    })
    .map((ex) => ({
      ...ex,
      isPeriodClosed: ex.branchId ? isDateInClosedPeriod(ex.branchId, ex.workDate) : false,
    }));

  res.json(paginate(filtered, req.query.page, req.query.pageSize));
});

app.post('/api/v1/exceptions/:id/resolve', requireRoles('Admin', 'HR', 'Supervisor'), (req, res) => {
  const ex = db.exceptions.find((e) => e.id === req.params.id);
  if (!ex) {
    sendProblem(res, 404, 'الاستثناء غير موجود', 'لم يتم العثور على الاستثناء المطلوب.', req.originalUrl);
    return;
  }
  const emp = db.employees.find((e) => e.id === ex.employeeId);
  if (!emp || !isEmployeeInScope(req.user!, emp)) {
    sendProblem(res, 403, 'خارج النطاق', 'لا يُسمح بمعالجة استثناء لموظف خارج نطاقك التنظيمي.', req.originalUrl);
    return;
  }
  if (isDateInClosedPeriod(emp.branchId, ex.workDate)) {
    sendProblem(res, 409, 'فترة حضور مقفلة', 'لا يمكن تعديل سجل يقع ضمن فترة حضور مقفلة إلا بعد إعادة فتحها بصلاحية الموارد البشرية.', req.originalUrl);
    return;
  }

  const reason = String(req.body?.reason || '').trim();
  const action = (req.body?.action || 'Resolve') as 'Resolve' | 'Ignore' | 'Escalate';
  const manualTime = String(req.body?.manualTime || '').trim(); // HH:mm
  const manualPunchType = (req.body?.manualPunchType || 'CheckOut') as PunchType;

  if (!reason) {
    sendProblem(res, 400, 'السبب إلزامي', 'يجب كتابة سبب واضح للتصحيح اليدوي أو قرار المعالجة.', req.originalUrl);
    return;
  }

  const beforeEx = { ...ex };
  const day = db.attendanceDays.find((d) => d.id === ex.attendanceDayId);
  const beforeDay = day ? { ...day } : null;

  if (action === 'Escalate') {
    ex.status = 'Escalated';
    ex.resolutionReason = reason;
  } else if (action === 'Ignore') {
    ex.status = 'Ignored';
    ex.resolvedBy = req.user!.fullName;
    ex.resolvedAtUtc = new Date().toISOString();
    ex.resolutionReason = reason;
  } else {
    // في حال إدخال وقت يدوي، نسجله كحركة ManualAdjustment دون تعديل RawPunch الأصلية!
    if (manualTime && /^\d{2}:\d{2}$/.test(manualTime)) {
      const br = db.branches.find((b) => b.id === emp.branchId)!;
      const offset = getUtcOffsetMinutes(br.timeZoneId);
      const utcMs = localDateTimeToUtcMs(ex.workDate, manualTime, offset, 0);
      const utcIso = new Date(utcMs).toISOString();
      const newPunch: RawPunch = {
        id: `rp-man-${crypto.randomUUID().slice(0, 6)}`,
        deviceId: 'manual',
        deviceCode: 'MANUAL',
        deviceUserCode: emp.employeeNo,
        employeeId: emp.id,
        employeeName: emp.fullName,
        employeeNo: emp.employeeNo,
        externalId: `MAN-${Date.now()}`,
        dedupeHash: sha256Hex(`MAN|${emp.id}|${utcIso}|${manualPunchType}`),
        punchTimeUtc: utcIso,
        localPunchTime: formatLocalDateTime(utcIso, offset),
        timeZoneId: br.timeZoneId,
        punchType: manualPunchType,
        source: 'ManualAdjustment',
        receivedAtUtc: new Date().toISOString(),
      };
      db.rawPunches.unshift(newPunch);
      // إعادة احتساب يوم العمل مع حفظ القيم قبل/بعد في AuditLog
      recalculateEmployeeDay(emp.id, ex.workDate, req.user!, getClientIp(req), reason);
    }

    ex.status = 'Resolved';
    ex.resolvedBy = req.user!.fullName;
    ex.resolvedAtUtc = new Date().toISOString();
    ex.resolutionReason = reason;
  }

  const afterDay = db.attendanceDays.find((d) => d.id === ex.attendanceDayId);
  if (afterDay) {
    afterDay.hasOpenException = db.exceptions.some(
      (e) => e.attendanceDayId === afterDay.id && e.status === 'Open',
    );
    afterDay.manualCorrectionNote = reason;
  }

  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: action === 'Resolve' ? 'ResolveException' : action === 'Escalate' ? 'EscalateException' : 'IgnoreException',
    entityName: 'AttendanceException',
    entityId: ex.id,
    before: { exceptionStatus: beforeEx.status, day: beforeDay ? { firstIn: beforeDay.firstInLocal, lastOut: beforeDay.lastOutLocal, status: beforeDay.status, workedMinutes: beforeDay.workedMinutes } : null },
    after: { exceptionStatus: ex.status, manualTime: manualTime || null, day: afterDay ? { firstIn: afterDay.firstInLocal, lastOut: afterDay.lastOutLocal, status: afterDay.status, workedMinutes: afterDay.workedMinutes } : null },
    reason,
    ipAddress: getClientIp(req),
  });

  res.json({ exception: ex, day: afterDay || null });
});

// =========================================================
// 8. الطلبات ومسارات الاعتماد (BE-13 / FE-10)
// =========================================================

app.get('/api/v1/requests', (req, res) => {
  const category = String(req.query.category || '');
  const status = String(req.query.status || '');
  const filtered = db.requests
    .filter((r) => {
      const emp = db.employees.find((e) => e.id === r.employeeId);
      if (!emp || !isEmployeeInScope(req.user!, emp)) return false;
      if (category && r.category !== category) return false;
      if (status && r.status !== status) return false;
      return true;
    })
    .sort((a, b) => Date.parse(b.createdAtUtc) - Date.parse(a.createdAtUtc));

  res.json({
    items: filtered,
    leaveTypes: db.leaveTypes,
  });
});

app.post('/api/v1/requests', (req, res) => {
  if (req.user!.role === 'Auditor') {
    sendProblem(res, 403, 'حساب للقراءة فقط', 'دور المدقق لا يسمح بإنشاء أو تعديل الطلبات.', req.originalUrl);
    return;
  }
  const category = (req.body?.category || 'Leave') as 'Leave' | 'Permission' | 'Mission';
  const employeeId = req.user!.role === 'Employee' ? req.user!.employeeId! : String(req.body?.employeeId || req.user!.employeeId || '');
  const emp = db.employees.find((e) => e.id === employeeId);
  if (!emp || !isEmployeeInScope(req.user!, emp)) {
    sendProblem(res, 403, 'خارج النطاق', 'لا يمكنك تقديم طلب لموظف خارج نطاق صلاحيتك.', req.originalUrl);
    return;
  }

  const typeId = String(req.body?.typeId || 'lt-annual');
  const lt = db.leaveTypes.find((t) => t.id === typeId);
  const fromDateTime = String(req.body?.fromDateTime || '').trim();
  const toDateTime = String(req.body?.toDateTime || '').trim();
  const reason = String(req.body?.reason || '').trim();

  if (!fromDateTime || !toDateTime || !reason) {
    sendProblem(res, 400, 'بيانات ناقصة', 'تاريخ البداية والنهاية وسبب الطلب حقول إلزامية.', req.originalUrl);
    return;
  }
  if (Date.parse(toDateTime) < Date.parse(fromDateTime)) {
    sendProblem(res, 400, 'نطاق تاريخ غير صالح', 'يجب أن يكون تاريخ النهاية مساوياً أو بعد تاريخ البداية.', req.originalUrl);
    return;
  }

  const reqItem = {
    id: `req-${crypto.randomUUID().slice(0, 6)}`,
    category,
    employeeId: emp.id,
    employeeNo: emp.employeeNo,
    employeeName: emp.fullName,
    branchId: emp.branchId,
    departmentId: emp.departmentId,
    typeId,
    typeName: lt?.name || (category === 'Mission' ? 'مأمورية عمل' : category === 'Permission' ? 'إذن بالساعات' : 'إجازة'),
    fromDateTime,
    toDateTime,
    reason,
    attachmentName: req.body?.attachmentName ? String(req.body.attachmentName) : null,
    status: 'Pending' as const,
    currentApprovalStep: 1,
    requiredApprovalSteps: category === 'Leave' ? 2 : 1,
    approvals: [],
    createdAtUtc: new Date().toISOString(),
  };
  db.requests.unshift(reqItem);

  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'SubmitRequest',
    entityName: 'EmployeeRequest',
    entityId: reqItem.id,
    before: null,
    after: reqItem,
    reason,
    ipAddress: getClientIp(req),
  });

  res.status(201).json(reqItem);
});

app.post('/api/v1/requests/:id/decision', requireRoles('Admin', 'HR', 'Supervisor'), (req, res) => {
  const item = db.requests.find((r) => r.id === req.params.id);
  if (!item) {
    sendProblem(res, 404, 'الطلب غير موجود', 'لم يتم العثور على الطلب.', req.originalUrl);
    return;
  }
  const emp = db.employees.find((e) => e.id === item.employeeId);
  if (!emp || !isEmployeeInScope(req.user!, emp)) {
    sendProblem(res, 403, 'خارج النطاق', 'لا تملك صلاحية اعتماد طلب خارج نطاقك التنظيمي.', req.originalUrl);
    return;
  }
  if (item.status !== 'Pending') {
    sendProblem(res, 409, 'حالة الطلب غير قابلة للقرار', 'لا يمكن اتخاذ قرار على طلب تم اعتماده أو رفضه أو إلغاؤه مسبقاً.', req.originalUrl);
    return;
  }

  const decision = (req.body?.decision || 'Approved') as 'Approved' | 'Rejected';
  const comment = String(req.body?.comment || '').trim();
  if (!comment) {
    sendProblem(res, 400, 'التعليق إلزامي', 'يجب إدخال تعليق أو مبرر واضح عند الاعتماد أو الرفض.', req.originalUrl);
    return;
  }

  const before = { status: item.status, currentApprovalStep: item.currentApprovalStep };
  item.approvals.push({
    id: `app-${crypto.randomUUID().slice(0, 6)}`,
    entityType: 'EmployeeRequest',
    entityId: item.id,
    stepOrder: item.currentApprovalStep,
    approverId: req.user!.sub,
    approverName: req.user!.fullName,
    approverRole: req.user!.role,
    decision,
    comment,
    decisionAtUtc: new Date().toISOString(),
  });

  if (decision === 'Rejected') {
    item.status = 'Rejected';
  } else {
    // عند اعتماد HR أو وصول المرحلة النهائية يصبح معتمداً فوراً ويعيد احتساب اليوم
    if (req.user!.role === 'HR' || req.user!.role === 'Admin' || item.currentApprovalStep >= item.requiredApprovalSteps) {
      item.status = 'Approved';
      const workDate = item.fromDateTime.slice(0, 10);
      if (!isDateInClosedPeriod(emp.branchId, workDate)) {
        recalculateEmployeeDay(emp.id, workDate, req.user!, getClientIp(req), `إعادة احتساب تلقائية بعد اعتماد الطلب ${item.id}`);
      }
    } else {
      item.currentApprovalStep += 1;
    }
  }

  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: decision === 'Approved' ? 'ApproveRequest' : 'RejectRequest',
    entityName: 'EmployeeRequest',
    entityId: item.id,
    before,
    after: { status: item.status, currentApprovalStep: item.currentApprovalStep },
    reason: comment,
    ipAddress: getClientIp(req),
  });

  res.json(item);
});

// =========================================================
// 9. إقفال الفترات والتقارير وتصدير الرواتب (BE-14, BE-15 / FE-11)
// =========================================================

app.get('/api/v1/periods', (req, res) => {
  const enriched = db.periods
    .filter((p) => req.user!.branchIds.length === 0 || req.user!.branchIds.includes(p.branchId))
    .map((p) => ({
      ...p,
      openExceptionsCount: db.exceptions.filter(
        (ex) => ex.branchId === p.branchId && ex.workDate >= p.fromDate && ex.workDate <= p.toDate && ex.status === 'Open',
      ).length,
      pendingRequestsCount: db.requests.filter(
        (r) => r.branchId === p.branchId && r.fromDateTime.slice(0, 10) >= p.fromDate && r.fromDateTime.slice(0, 10) <= p.toDate && r.status === 'Pending',
      ).length,
    }));
  res.json(enriched);
});

app.post('/api/v1/periods/:id/close', requireRoles('HR', 'Admin'), (req, res) => {
  const period = db.periods.find((p) => p.id === req.params.id);
  if (!period) {
    sendProblem(res, 404, 'الفترة غير موجودة', 'تعذر العثور على الفترة المطلوبة.', req.originalUrl);
    return;
  }
  if (period.isClosed) {
    sendProblem(res, 409, 'الفترة مقفلة مسبقاً', 'هذه الفترة مقفلة بالفعل.', req.originalUrl);
    return;
  }
  const reason = String(req.body?.reason || '').trim();
  if (!reason) {
    sendProblem(res, 400, 'السبب إلزامي', 'يجب توثيق سبب وملاحظات إقفال الفترة.', req.originalUrl);
    return;
  }

  const before = { isClosed: false, closedBy: null };
  period.isClosed = true;
  period.closedBy = req.user!.fullName;
  period.closedAtUtc = new Date().toISOString();

  // قفل كافة سجلات الحضور اليومية ضمن الفترة
  db.attendanceDays.forEach((d) => {
    if (d.branchId === period.branchId && d.workDate >= period.fromDate && d.workDate <= period.toDate) {
      d.isLocked = true;
    }
  });

  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'ClosePeriod',
    entityName: 'AttendancePeriod',
    entityId: period.id,
    before,
    after: { isClosed: true, closedBy: period.closedBy },
    reason,
    ipAddress: getClientIp(req),
  });

  res.json(period);
});

app.post('/api/v1/periods/:id/reopen', requireRoles('HR', 'Admin'), (req, res) => {
  const period = db.periods.find((p) => p.id === req.params.id);
  if (!period) {
    sendProblem(res, 404, 'الفترة غير موجودة', 'تعذر العثور على الفترة المطلوبة.', req.originalUrl);
    return;
  }
  if (!period.isClosed) {
    sendProblem(res, 409, 'الفترة مفتوحة مسبقاً', 'هذه الفترة غير مقفلة حالياً.', req.originalUrl);
    return;
  }
  const reason = String(req.body?.reason || '').trim();
  if (!reason) {
    sendProblem(res, 400, 'سبب إعادة الفتح إلزامي', 'يجب تدوين سبب موثّق لإعادة فتح الفترة المقفلة.', req.originalUrl);
    return;
  }

  const before = { isClosed: true, closedBy: period.closedBy };
  period.isClosed = false;
  period.reopenedReason = reason;

  db.attendanceDays.forEach((d) => {
    if (d.branchId === period.branchId && d.workDate >= period.fromDate && d.workDate <= period.toDate) {
      d.isLocked = false;
    }
  });

  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'ReopenPeriod',
    entityName: 'AttendancePeriod',
    entityId: period.id,
    before,
    after: { isClosed: false, reopenedReason: reason },
    reason,
    ipAddress: getClientIp(req),
  });

  res.json(period);
});

app.get('/api/v1/reports/templates', (_req, res) => {
  res.json(db.savedReportTemplates);
});

app.get('/api/v1/reports/payroll-export', requireRoles('Admin', 'HR', 'Payroll', 'Auditor'), (req, res) => {
  const periodId = String(req.query.periodId || '');
  const format = String(req.query.format || 'csv').toLowerCase();
  const period = db.periods.find((p) => p.id === periodId);

  if (!period) {
    sendProblem(res, 404, 'الفترة غير موجودة', 'يرجى اختيار فترة حضور صالحة للتصدير.', req.originalUrl);
    return;
  }
  if (!period.isClosed) {
    sendProblem(
      res,
      409,
      'الفترة غير مقفلة',
      'لا يُسمح بتصدير ملف الرواتب إلا للفترات المعتمدة والمقفلة فقط (IsClosed = true).',
      req.originalUrl,
    );
    return;
  }

  const days = db.attendanceDays.filter(
    (d) => d.branchId === period.branchId && d.workDate >= period.fromDate && d.workDate <= period.toDate,
  );

  // تجميع لكل موظف
  const summaryMap = new Map<string, {
    employeeNo: string;
    fullName: string;
    departmentName: string;
    workedMinutes: number;
    lateMinutes: number;
    earlyOutMinutes: number;
    overtimeMinutes: number;
    absentDays: number;
    leaveDays: number;
  }>();

  for (const d of days) {
    const cur = summaryMap.get(d.employeeId) || {
      employeeNo: d.employeeNo || '',
      fullName: d.employeeName || '',
      departmentName: d.departmentName || '',
      workedMinutes: 0,
      lateMinutes: 0,
      earlyOutMinutes: 0,
      overtimeMinutes: 0,
      absentDays: 0,
      leaveDays: 0,
    };
    cur.workedMinutes += d.workedMinutes;
    cur.lateMinutes += d.lateMinutes;
    cur.earlyOutMinutes += d.earlyOutMinutes;
    cur.overtimeMinutes += d.overtimeMinutes;
    if (d.status === 'Absent') cur.absentDays += 1;
    if (d.status === 'OnLeave') cur.leaveDays += 1;
    summaryMap.set(d.employeeId, cur);
  }

  const rows = Array.from(summaryMap.values());

  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'ExportPayrollReport',
    entityName: 'AttendancePeriod',
    entityId: period.id,
    before: null,
    after: { format, exportedEmployees: rows.length },
    reason: `تصدير ملخص رواتب الفترة المقفلة ${period.code} بصيغة ${format.toUpperCase()}`,
    ipAddress: getClientIp(req),
  });

  if (format === 'json') {
    res.json({ period, rows });
    return;
  }

  // CSV مع UTF-8 BOM لدعم Excel العربي مباشرة
  const headers = ['الرقم الوظيفي', 'اسم الموظف', 'القسم', 'دقائق العمل الصافية', 'دقائق التأخير', 'دقائق الانصراف المبكر', 'دقائق الإضافي', 'أيام الغياب', 'أيام الإجازة'];
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) =>
      [r.employeeNo, r.fullName, r.departmentName, r.workedMinutes, r.lateMinutes, r.earlyOutMinutes, r.overtimeMinutes, r.absentDays, r.leaveDays]
        .map(escapeCsvCell)
        .join(','),
    ),
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="payroll-${period.code}.csv"`);
  res.send('\uFEFF' + csvLines.join('\n'));
});

// =========================================================
// 10. الإدارة والأدوار والنطاقات وسجل التدقيق AuditLog (BE-04 / FE-12)
// =========================================================

app.get('/api/v1/admin/users', requireRoles('Admin', 'HR', 'Auditor'), (_req, res) => {
  res.json(db.users.map(sanitizeUser));
});

app.post('/api/v1/admin/users', requireRoles('Admin'), (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const fullName = String(req.body?.fullName || '').trim();
  const email = String(req.body?.email || '').trim();
  const role = (req.body?.role || 'Employee') as UserRole;
  const branchIds = Array.isArray(req.body?.branchIds) ? req.body.branchIds : [];
  const departmentIds = Array.isArray(req.body?.departmentIds) ? req.body.departmentIds : [];
  const password = String(req.body?.password || '');

  if (!username || !fullName || password.length < 8) {
    sendProblem(res, 400, 'بيانات غير صالحة', 'اسم المستخدم والاسم الكامل وكلمة مرور (8 أحرف على الأقل) مطلوبة.', req.originalUrl);
    return;
  }
  if (db.users.some((u) => u.username.toLowerCase() === username)) {
    sendProblem(res, 409, 'اسم المستخدم مسجل مسبقاً', 'يرجى اختيار اسم مستخدم آخر.', req.originalUrl);
    return;
  }

  const roleLabels: Record<UserRole, string> = {
    Admin: 'مدير النظام',
    HR: 'مسؤول الموارد البشرية',
    Supervisor: 'مشرف فرع/قسم',
    Employee: 'موظف',
    Payroll: 'مسؤول الرواتب',
    Auditor: 'مدقق',
  };

  const user = {
    id: `usr-${crypto.randomUUID().slice(0, 6)}`,
    username,
    fullName,
    email,
    role,
    roleLabelAr: roleLabels[role],
    employeeId: null,
    branchIds,
    departmentIds,
    isActive: true,
    isLocked: false,
    failedAttempts: 0,
    lastLoginAtUtc: null,
    passwordHash: hashPassword(password),
  };
  db.users.push(user);

  recordAudit(db, {
    actorId: req.user!.sub,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'CreateUser',
    entityName: 'User',
    entityId: user.id,
    before: null,
    after: sanitizeUser(user),
    reason: `إنشاء حساب مستخدم جديد بدور ${roleLabels[role]}`,
    ipAddress: getClientIp(req),
  });
  res.status(201).json(sanitizeUser(user));
});

app.get('/api/v1/audit-logs', requireRoles('Admin', 'HR', 'Auditor'), (req, res) => {
  const entityName = String(req.query.entityName || '');
  const actorName = String(req.query.actorName || '').trim().toLowerCase();
  const fromDate = String(req.query.fromDate || '');
  const toDate = String(req.query.toDate || '');

  const filtered = db.auditLogs.filter((log) => {
    if (entityName && log.entityName !== entityName) return false;
    if (actorName && !log.actorName.toLowerCase().includes(actorName)) return false;
    const d = log.createdAtUtc.slice(0, 10);
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  });

  res.json(paginate(filtered, req.query.page, req.query.pageSize));
});

// معالج موحد للمسارات غير الموجودة تحت /api/v1
app.all('/api/*', (req, res) => {
  sendProblem(res, 404, 'المسار غير موجود', `نقطة النهاية ${req.originalUrl} غير معرفة.`, req.originalUrl);
});

// تشغيل Vite Dev Middleware أو ملفات الإنتاج dist/
async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const distDir = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Attendance & Time Management Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
