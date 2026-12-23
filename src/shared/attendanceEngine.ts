// محرك احتساب الدوام النقي (Pure Function AttendanceEngine)
// لا يعتمد على قاعدة بيانات أو واجهة مستخدم — قابل للاختبار المستقل بالكامل

import type {
  AttendanceDayStatus,
  ExceptionType,
  PunchType,
  Shift,
} from './types';

export class PeriodClosedError extends Error {
  public readonly statusCode = 409;
  constructor(message = 'لا يمكن التعديل أو إعادة الاحتساب لأن تاريخ العمل يقع ضمن فترة حضور مقفلة.') {
    super(message);
    this.name = 'PeriodClosedError';
  }
}

export interface EnginePunchInput {
  id: string;
  punchTimeUtc: string;
  punchType: PunchType;
}

export interface EngineLeaveOrMissionInput {
  category: 'Leave' | 'Mission' | 'Permission';
  fromDateTimeUtc: string;
  toDateTimeUtc: string;
  approved: boolean;
  label: string;
}

export interface EngineExceptionOutput {
  exceptionType: ExceptionType;
  description: string;
}

export interface AttendanceEngineInput {
  employeeId: string;
  workDate: string; // YYYY-MM-DD (تاريخ بداية الوردية)
  timeZoneId: string;
  utcOffsetMinutes: number; // مثال: الرياض +180
  shift: Shift | null;
  isRestDay: boolean;
  isHoliday: boolean;
  holidayName?: string | null;
  isPeriodClosed: boolean;
  punches: EnginePunchInput[];
  approvedRequests: EngineLeaveOrMissionInput[];
  evaluationWindowEnded: boolean; // لتثبيت الغياب فقط بعد انتهاء نافذة المعالجة
  doublePunchThresholdSeconds?: number; // افتراضي 120 ثانية (دقيقتان)
  pairingMode?: 'FirstLast' | 'Pairs';
}

export interface AttendanceEngineOutput {
  employeeId: string;
  workDate: string;
  shiftId: string | null;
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
  exceptions: EngineExceptionOutput[];
  dedupedPunchCount: number;
}

/**
 * تحويل طابع زمني UTC إلى نص محلي HH:mm بناءً على إزاحة الفرع بالدقائق
 */
export function formatLocalTime(isoUtc: string, utcOffsetMinutes: number): string {
  const ms = Date.parse(isoUtc) + utcOffsetMinutes * 60_000;
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * تحويل طابع زمني UTC إلى نص تاريخ ووقت محلي YYYY-MM-DD HH:mm:ss
 */
export function formatLocalDateTime(isoUtc: string, utcOffsetMinutes: number): string {
  const ms = Date.parse(isoUtc) + utcOffsetMinutes * 60_000;
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mon = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mon}-${day} ${hh}:${mm}:${ss}`;
}

/**
 * تحويل تاريخ عمل YYYY-MM-DD + وقت HH:mm إلى timestamp بالملي ثانية (UTC)
 */
export function localDateTimeToUtcMs(
  workDate: string,
  hhmm: string,
  utcOffsetMinutes: number,
  addDays = 0,
): number {
  const [y, m, d] = workDate.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const localAsUtc = Date.UTC(y, m - 1, d + addDays, hh, mm, 0, 0);
  return localAsUtc - utcOffsetMinutes * 60_000;
}

/**
 * تقريب الدقائق وفق سياسة التقريب المعتمدة للوردية
 */
export function applyRounding(minutes: number, roundingUnit: number): number {
  if (!roundingUnit || roundingUnit <= 1) return Math.max(0, Math.round(minutes));
  return Math.max(0, Math.floor(minutes / roundingUnit) * roundingUnit);
}

/**
 * حساب بصمة فريدة لمنع التكرار باستخدام SHA-256 (متوافقة مع TSAD)
 * تقبل دالة تجزئة لكي تعمل في Node والاختبارات بشكل نقي
 */
export function buildDedupePayload(
  deviceId: string,
  deviceUserCode: string,
  punchTimeUtc: string,
  punchType: PunchType,
  externalId?: string | null,
): string {
  if (externalId && externalId.trim().length > 0) {
    return `EXT|${deviceId.trim()}|${externalId.trim()}`;
  }
  return `CMP|${deviceId.trim()}|${deviceUserCode.trim()}|${punchTimeUtc.trim()}|${punchType}`;
}

/**
 * محرك احتساب يوم العمل الكامل (5 مراحل تسلسلية وفق TSAD 4.2)
 */
export function evaluateAttendanceDay(input: AttendanceEngineInput): AttendanceEngineOutput {
  // 1. التحقق من إقفال الفترة (Guard)
  if (input.isPeriodClosed) {
    throw new PeriodClosedError();
  }

  const exceptions: EngineExceptionOutput[] = [];
  const doublePunchMs = (input.doublePunchThresholdSeconds ?? 120) * 1000;
  const approvedLeaves = input.approvedRequests.filter((r) => r.approved && r.category === 'Leave');
  const approvedMissions = input.approvedRequests.filter((r) => r.approved && r.category === 'Mission');
  const approvedPermissions = input.approvedRequests.filter((r) => r.approved && r.category === 'Permission');

  // فرز الحركات ضمن نافذة الوردية (في حال وجود وردية) أو اليوم التقويمي
  const shift = input.shift;
  const hasShift = Boolean(shift && !input.isRestDay);
  const policyVersion = shift ? shift.version : 0;

  let windowStartMs: number;
  let windowEndMs: number;
  let shiftStartMs = 0;
  let shiftEndMs = 0;

  if (shift) {
    shiftStartMs = localDateTimeToUtcMs(input.workDate, shift.startTime, input.utcOffsetMinutes, 0);
    shiftEndMs = localDateTimeToUtcMs(
      input.workDate,
      shift.endTime,
      input.utcOffsetMinutes,
      shift.crossesMidnight ? 1 : 0,
    );
    // ضمان أن الوردية العابرة لمنتصف الليل تملك نهاية بعد البداية (+24 ساعة)
    if (shiftEndMs <= shiftStartMs) {
      shiftEndMs += 24 * 60 * 60_000;
    }
    windowStartMs = shiftStartMs - (shift.earlyWindowMinutes || 180) * 60_000;
    windowEndMs = shiftEndMs + (shift.lateWindowMinutes || 240) * 60_000;
  } else {
    windowStartMs = localDateTimeToUtcMs(input.workDate, '00:00', input.utcOffsetMinutes, 0);
    windowEndMs = localDateTimeToUtcMs(input.workDate, '23:59', input.utcOffsetMinutes, 0) + 59_999;
  }

  // 3. تصفية وفرز الحركات الخام تصاعدياً ودمج الحركات المتقاربة جداً (< دقيقتين)
  const sortedInWindow = [...input.punches]
    .filter((p) => {
      const t = Date.parse(p.punchTimeUtc);
      return Number.isFinite(t) && t >= windowStartMs && t <= windowEndMs;
    })
    .sort((a, b) => Date.parse(a.punchTimeUtc) - Date.parse(b.punchTimeUtc));

  const cleanedPunches: EnginePunchInput[] = [];
  let dedupedPunchCount = 0;
  for (const punch of sortedInWindow) {
    const prev = cleanedPunches[cleanedPunches.length - 1];
    if (prev) {
      const diffMs = Math.abs(Date.parse(punch.punchTimeUtc) - Date.parse(prev.punchTimeUtc));
      if (diffMs < doublePunchMs) {
        dedupedPunchCount++;
        exceptions.push({
          exceptionType: 'DoublePunch',
          description: `تم رصد حركة مزدوجة متقاربة خلال ${Math.round(diffMs / 1000)} ثانية عند الساعة ${formatLocalTime(punch.punchTimeUtc, input.utcOffsetMinutes)}.`,
        });
        continue;
      }
    }
    cleanedPunches.push(punch);
  }

  // 2. التحقق من العطل الرسمية والإجازات والمأموريات المعتمدة
  if (input.isHoliday && cleanedPunches.length === 0) {
    return {
      employeeId: input.employeeId,
      workDate: input.workDate,
      shiftId: shift?.id ?? null,
      policyVersion,
      firstInUtc: null,
      lastOutUtc: null,
      firstInLocal: null,
      lastOutLocal: null,
      workedMinutes: 0,
      lateMinutes: 0,
      earlyOutMinutes: 0,
      overtimeMinutes: 0,
      overtimeApprovalStatus: 'None',
      breakMinutes: 0,
      status: 'Holiday',
      exceptions,
      dedupedPunchCount,
    };
  }

  if (approvedLeaves.length > 0) {
    if (cleanedPunches.length > 0) {
      exceptions.push({
        exceptionType: 'RequestConflict',
        description: `تعارض بين حركة بصمة مسجلة وطلب إجازة معتمد (${approvedLeaves[0].label}).`,
      });
      // لا نمنع رؤية الحركات بل نسجل استثناء للمراجعة
      const firstUtc = cleanedPunches[0].punchTimeUtc;
      const lastUtc = cleanedPunches.length > 1 ? cleanedPunches[cleanedPunches.length - 1].punchTimeUtc : null;
      return {
        employeeId: input.employeeId,
        workDate: input.workDate,
        shiftId: shift?.id ?? null,
        policyVersion,
        firstInUtc: firstUtc,
        lastOutUtc: lastUtc,
        firstInLocal: formatLocalTime(firstUtc, input.utcOffsetMinutes),
        lastOutLocal: lastUtc ? formatLocalTime(lastUtc, input.utcOffsetMinutes) : null,
        workedMinutes: lastUtc ? Math.max(0, Math.round((Date.parse(lastUtc) - Date.parse(firstUtc)) / 60_000)) : 0,
        lateMinutes: 0,
        earlyOutMinutes: 0,
        overtimeMinutes: 0,
        overtimeApprovalStatus: 'None',
        breakMinutes: 0,
        status: 'Exception',
        exceptions,
        dedupedPunchCount,
      };
    }

    return {
      employeeId: input.employeeId,
      workDate: input.workDate,
      shiftId: shift?.id ?? null,
      policyVersion,
      firstInUtc: null,
      lastOutUtc: null,
      firstInLocal: null,
      lastOutLocal: null,
      workedMinutes: 0,
      lateMinutes: 0,
      earlyOutMinutes: 0,
      overtimeMinutes: 0,
      overtimeApprovalStatus: 'None',
      breakMinutes: 0,
      status: 'OnLeave',
      exceptions,
      dedupedPunchCount,
    };
  }

  if (approvedMissions.length > 0 && cleanedPunches.length === 0) {
    return {
      employeeId: input.employeeId,
      workDate: input.workDate,
      shiftId: shift?.id ?? null,
      policyVersion,
      firstInUtc: null,
      lastOutUtc: null,
      firstInLocal: null,
      lastOutLocal: null,
      workedMinutes: shift ? shift.requiredWorkMinutes : 480,
      lateMinutes: 0,
      earlyOutMinutes: 0,
      overtimeMinutes: 0,
      overtimeApprovalStatus: 'None',
      breakMinutes: 0,
      status: 'Mission',
      exceptions,
      dedupedPunchCount,
    };
  }

  // يوم راحة أو بدون وردية
  if (!hasShift || !shift) {
    if (cleanedPunches.length > 0) {
      const firstUtc = cleanedPunches[0].punchTimeUtc;
      const lastUtc = cleanedPunches.length > 1 ? cleanedPunches[cleanedPunches.length - 1].punchTimeUtc : null;
      exceptions.push({
        exceptionType: 'UnscheduledWork',
        description: 'تم رصد حركات بصمة في يوم راحة أو بدون وردية مسندة.',
      });
      return {
        employeeId: input.employeeId,
        workDate: input.workDate,
        shiftId: null,
        policyVersion: 0,
        firstInUtc: firstUtc,
        lastOutUtc: lastUtc,
        firstInLocal: formatLocalTime(firstUtc, input.utcOffsetMinutes),
        lastOutLocal: lastUtc ? formatLocalTime(lastUtc, input.utcOffsetMinutes) : null,
        workedMinutes: lastUtc ? Math.max(0, Math.round((Date.parse(lastUtc) - Date.parse(firstUtc)) / 60_000)) : 0,
        lateMinutes: 0,
        earlyOutMinutes: 0,
        overtimeMinutes: 0,
        overtimeApprovalStatus: 'None',
        breakMinutes: 0,
        status: 'Exception',
        exceptions,
        dedupedPunchCount,
      };
    }

    return {
      employeeId: input.employeeId,
      workDate: input.workDate,
      shiftId: null,
      policyVersion: 0,
      firstInUtc: null,
      lastOutUtc: null,
      firstInLocal: null,
      lastOutLocal: null,
      workedMinutes: 0,
      lateMinutes: 0,
      earlyOutMinutes: 0,
      overtimeMinutes: 0,
      overtimeApprovalStatus: 'None',
      breakMinutes: 0,
      status: 'RestDay',
      exceptions,
      dedupedPunchCount,
    };
  }

  // عدم وجود حركات في يوم عمل
  if (cleanedPunches.length === 0) {
    return {
      employeeId: input.employeeId,
      workDate: input.workDate,
      shiftId: shift.id,
      policyVersion,
      firstInUtc: null,
      lastOutUtc: null,
      firstInLocal: null,
      lastOutLocal: null,
      workedMinutes: 0,
      lateMinutes: 0,
      earlyOutMinutes: 0,
      overtimeMinutes: 0,
      overtimeApprovalStatus: 'None',
      breakMinutes: 0,
      status: input.evaluationWindowEnded ? 'Absent' : 'Exception',
      exceptions: input.evaluationWindowEnded
        ? []
        : [
            {
              exceptionType: 'MissingPunch',
              description: 'لم تُسجل حركات دخول أو خروج بعد ولم تنتهِ نافذة المعالجة.',
            },
          ],
      dedupedPunchCount,
    };
  }

  // 4. مطابقة الدخول والخروج (Pairing) — لا يُختلق وقت غير مسجل
  if (cleanedPunches.length === 1) {
    const onlyPunch = cleanedPunches[0];
    const isLikelyOut = onlyPunch.punchType === 'CheckOut';
    exceptions.push({
      exceptionType: 'MissingPunch',
      description: isLikelyOut
        ? `حركة دخول مفقودة — توجد حركة خروج فقط عند الساعة ${formatLocalTime(onlyPunch.punchTimeUtc, input.utcOffsetMinutes)}.`
        : `حركة خروج مفقودة — توجد حركة دخول فقط عند الساعة ${formatLocalTime(onlyPunch.punchTimeUtc, input.utcOffsetMinutes)}.`,
    });

    return {
      employeeId: input.employeeId,
      workDate: input.workDate,
      shiftId: shift.id,
      policyVersion,
      firstInUtc: isLikelyOut ? null : onlyPunch.punchTimeUtc,
      lastOutUtc: isLikelyOut ? onlyPunch.punchTimeUtc : null,
      firstInLocal: isLikelyOut ? null : formatLocalTime(onlyPunch.punchTimeUtc, input.utcOffsetMinutes),
      lastOutLocal: isLikelyOut ? formatLocalTime(onlyPunch.punchTimeUtc, input.utcOffsetMinutes) : null,
      workedMinutes: 0,
      lateMinutes: 0,
      earlyOutMinutes: 0,
      overtimeMinutes: 0,
      overtimeApprovalStatus: 'None',
      breakMinutes: 0,
      status: 'Exception',
      exceptions,
      dedupedPunchCount,
    };
  }

  const firstPunch = cleanedPunches[0];
  const lastPunch = cleanedPunches[cleanedPunches.length - 1];
  const firstInMs = Date.parse(firstPunch.punchTimeUtc);
  const lastOutMs = Date.parse(lastPunch.punchTimeUtc);

  // حساب دقائق الاستراحة (غير المدفوعة من الوردية أو من أزواج BreakOut/BreakIn)
  let breakMinutes = 0;
  const breakOuts = cleanedPunches.filter((p) => p.punchType === 'BreakOut');
  const breakIns = cleanedPunches.filter((p) => p.punchType === 'BreakIn');
  if (breakOuts.length > 0 && breakIns.length > 0) {
    const pairs = Math.min(breakOuts.length, breakIns.length);
    for (let i = 0; i < pairs; i++) {
      const bOut = Date.parse(breakOuts[i].punchTimeUtc);
      const bIn = Date.parse(breakIns[i].punchTimeUtc);
      if (bIn > bOut) {
        breakMinutes += Math.round((bIn - bOut) / 60_000);
      }
    }
  } else {
    breakMinutes = shift.breaks
      .filter((b) => !b.isPaid)
      .reduce((acc, b) => acc + b.durationMinutes, 0);
  }

  // خصم الأذونات المعتمدة بالدقائق
  const permissionMinutes = approvedPermissions.reduce((acc, perm) => {
    const fromMs = Date.parse(perm.fromDateTimeUtc);
    const toMs = Date.parse(perm.toDateTimeUtc);
    return toMs > fromMs ? acc + Math.round((toMs - fromMs) / 60_000) : acc;
  }, 0);

  // 5. احتساب المؤشرات الزمنية
  const totalElapsedMinutes = Math.max(0, Math.round((lastOutMs - firstInMs) / 60_000));
  const workedMinutes = Math.max(0, totalElapsedMinutes - breakMinutes);

  let lateMinutes = 0;
  let earlyOutMinutes = 0;
  let overtimeMinutes = 0;

  if (shift.type === 'Flexible') {
    // الوردية المرنة تقارن إجمالي ساعات العمل الصافية بالمطلوب
    const netDeficit = Math.max(0, shift.requiredWorkMinutes - workedMinutes - permissionMinutes);
    if (netDeficit > shift.graceInMinutes) {
      earlyOutMinutes = applyRounding(netDeficit, shift.roundingMinutes);
    }
    const extra = Math.max(0, workedMinutes - shift.requiredWorkMinutes);
    if (extra >= shift.overtimeMinMinutes) {
      overtimeMinutes = applyRounding(extra, shift.roundingMinutes);
    }
  } else {
    // الوردية الثابتة أو الليلية العابرة لمنتصف الليل
    const graceInDeadlineMs = shiftStartMs + shift.graceInMinutes * 60_000;
    if (firstInMs > graceInDeadlineMs) {
      const rawLate = shift.lateFromShiftStart
        ? (firstInMs - shiftStartMs) / 60_000
        : (firstInMs - graceInDeadlineMs) / 60_000;
      const adjustedLate = Math.max(0, rawLate - permissionMinutes);
      lateMinutes = applyRounding(adjustedLate, shift.roundingMinutes);
    }

    const graceOutFloorMs = shiftEndMs - shift.graceOutMinutes * 60_000;
    if (lastOutMs < graceOutFloorMs) {
      const rawEarly = (shiftEndMs - lastOutMs) / 60_000;
      const adjustedEarly = Math.max(0, rawEarly - permissionMinutes);
      earlyOutMinutes = applyRounding(adjustedEarly, shift.roundingMinutes);
    }

    if (lastOutMs > shiftEndMs) {
      const rawOvertime = (lastOutMs - shiftEndMs) / 60_000;
      if (rawOvertime >= shift.overtimeMinMinutes) {
        overtimeMinutes = applyRounding(rawOvertime, shift.roundingMinutes);
      }
    }
  }

  let status: AttendanceDayStatus = 'Present';
  if (exceptions.some((e) => e.exceptionType === 'MissingPunch' || e.exceptionType === 'RequestConflict')) {
    status = 'Exception';
  } else if (lateMinutes > 0) {
    status = 'Late';
  }

  const overtimeApprovalStatus: AttendanceEngineOutput['overtimeApprovalStatus'] =
    overtimeMinutes > 0
      ? shift.requiresOvertimeApproval
        ? 'PendingApproval'
        : 'Approved'
      : 'None';

  return {
    employeeId: input.employeeId,
    workDate: input.workDate,
    shiftId: shift.id,
    policyVersion,
    firstInUtc: firstPunch.punchTimeUtc,
    lastOutUtc: lastPunch.punchTimeUtc,
    firstInLocal: formatLocalTime(firstPunch.punchTimeUtc, input.utcOffsetMinutes),
    lastOutLocal: formatLocalTime(lastPunch.punchTimeUtc, input.utcOffsetMinutes),
    workedMinutes,
    lateMinutes,
    earlyOutMinutes,
    overtimeMinutes,
    overtimeApprovalStatus,
    breakMinutes,
    status,
    exceptions,
    dedupedPunchCount,
  };
}
