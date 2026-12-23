import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDedupePayload,
  evaluateAttendanceDay,
  PeriodClosedError,
} from './attendanceEngine';
import type { Shift } from './types';

const dayShift: Shift = {
  id: 'shift-day',
  code: 'SH-DAY',
  name: 'الوردية الصباحية',
  type: 'Fixed',
  startTime: '08:00',
  endTime: '16:00',
  crossesMidnight: false,
  graceInMinutes: 15,
  graceOutMinutes: 10,
  earlyWindowMinutes: 120,
  lateWindowMinutes: 240,
  overtimeMinMinutes: 30,
  requiresOvertimeApproval: true,
  roundingMinutes: 5,
  lateFromShiftStart: false,
  requiredWorkMinutes: 450,
  version: 2,
  effectiveFrom: '2026-01-01',
  breaks: [{ id: 'b1', name: 'استراحة الغداء', startTime: '12:00', endTime: '12:30', durationMinutes: 30, isPaid: false }],
  isActive: true,
};

const nightShift: Shift = {
  ...dayShift,
  id: 'shift-night',
  code: 'SH-NIGHT',
  name: 'الوردية الليلية',
  type: 'Night',
  startTime: '22:00',
  endTime: '06:00',
  crossesMidnight: true,
  version: 3,
  breaks: [{ id: 'b2', name: 'استراحة ليلية', startTime: '02:00', endTime: '02:30', durationMinutes: 30, isPaid: false }],
};

// الرياض UTC+3 => +180 دقيقة
const RIYADH_OFFSET = 180;

test('ينجح في احتساب وردية ثابتة ضمن فترة السماح كحضور نظامي مع خصم الاستراحة', () => {
  const result = evaluateAttendanceDay({
    employeeId: 'emp-1',
    workDate: '2026-12-20',
    timeZoneId: 'Asia/Riyadh',
    utcOffsetMinutes: RIYADH_OFFSET,
    shift: dayShift,
    isRestDay: false,
    isHoliday: false,
    isPeriodClosed: false,
    evaluationWindowEnded: true,
    punches: [
      { id: 'p1', punchTimeUtc: '2026-12-20T05:10:00Z', punchType: 'CheckIn' }, // 08:10 local
      { id: 'p2', punchTimeUtc: '2026-12-20T13:05:00Z', punchType: 'CheckOut' }, // 16:05 local
    ],
    approvedRequests: [],
  });

  assert.equal(result.status, 'Present');
  assert.equal(result.lateMinutes, 0);
  assert.equal(result.earlyOutMinutes, 0);
  assert.equal(result.breakMinutes, 30);
  assert.equal(result.workedMinutes, 445);
  assert.equal(result.policyVersion, 2);
});

test('يحسب التأخير والعمل الإضافي مع التقريب وحالة PendingApproval', () => {
  const result = evaluateAttendanceDay({
    employeeId: 'emp-1',
    workDate: '2026-12-20',
    timeZoneId: 'Asia/Riyadh',
    utcOffsetMinutes: RIYADH_OFFSET,
    shift: dayShift,
    isRestDay: false,
    isHoliday: false,
    isPeriodClosed: false,
    evaluationWindowEnded: true,
    punches: [
      { id: 'p1', punchTimeUtc: '2026-12-20T05:42:00Z', punchType: 'CheckIn' }, // 08:42 local -> 27 min after grace -> rounded 25
      { id: 'p2', punchTimeUtc: '2026-12-20T14:12:00Z', punchType: 'CheckOut' }, // 17:12 local -> 72 min OT -> rounded 70
    ],
    approvedRequests: [],
  });

  assert.equal(result.status, 'Late');
  assert.equal(result.lateMinutes, 25);
  assert.equal(result.overtimeMinutes, 70);
  assert.equal(result.overtimeApprovalStatus, 'PendingApproval');
});

test('يدعم الورديات الليلية العابرة لمنتصف الليل ويربطها بتاريخ بداية الوردية', () => {
  const result = evaluateAttendanceDay({
    employeeId: 'emp-2',
    workDate: '2026-12-20',
    timeZoneId: 'Asia/Riyadh',
    utcOffsetMinutes: RIYADH_OFFSET,
    shift: nightShift,
    isRestDay: false,
    isHoliday: false,
    isPeriodClosed: false,
    evaluationWindowEnded: true,
    punches: [
      { id: 'p1', punchTimeUtc: '2026-12-20T19:00:00Z', punchType: 'CheckIn' }, // 22:00 local Dec 20
      { id: 'p2', punchTimeUtc: '2026-12-21T03:00:00Z', punchType: 'CheckOut' }, // 06:00 local Dec 21
    ],
    approvedRequests: [],
  });

  assert.equal(result.workDate, '2026-12-20');
  assert.equal(result.status, 'Present');
  assert.equal(result.firstInLocal, '22:00');
  assert.equal(result.lastOutLocal, '06:00');
  assert.equal(result.workedMinutes, 450);
  assert.equal(result.policyVersion, 3);
});

test('ينشئ استثناء MissingPunch عند وجود حركة واحدة دون اختلاق وقت افتراضي', () => {
  const result = evaluateAttendanceDay({
    employeeId: 'emp-3',
    workDate: '2026-12-20',
    timeZoneId: 'Asia/Riyadh',
    utcOffsetMinutes: RIYADH_OFFSET,
    shift: dayShift,
    isRestDay: false,
    isHoliday: false,
    isPeriodClosed: false,
    evaluationWindowEnded: true,
    punches: [
      { id: 'p1', punchTimeUtc: '2026-12-20T05:00:00Z', punchType: 'CheckIn' },
    ],
    approvedRequests: [],
  });

  assert.equal(result.status, 'Exception');
  assert.equal(result.lastOutUtc, null);
  assert.equal(result.workedMinutes, 0);
  assert.equal(result.exceptions.some((e) => e.exceptionType === 'MissingPunch'), true);
});

test('يدمج الحركات المزدوجة المتقاربة (< دقيقتين) مع إنشاء تنبيه DoublePunch', () => {
  const result = evaluateAttendanceDay({
    employeeId: 'emp-4',
    workDate: '2026-12-20',
    timeZoneId: 'Asia/Riyadh',
    utcOffsetMinutes: RIYADH_OFFSET,
    shift: dayShift,
    isRestDay: false,
    isHoliday: false,
    isPeriodClosed: false,
    evaluationWindowEnded: true,
    punches: [
      { id: 'p1', punchTimeUtc: '2026-12-20T05:00:00Z', punchType: 'CheckIn' },
      { id: 'p2', punchTimeUtc: '2026-12-20T05:00:45Z', punchType: 'CheckIn' },
      { id: 'p3', punchTimeUtc: '2026-12-20T13:00:00Z', punchType: 'CheckOut' },
    ],
    approvedRequests: [],
  });

  assert.equal(result.dedupedPunchCount, 1);
  assert.equal(result.exceptions.some((e) => e.exceptionType === 'DoublePunch'), true);
  assert.equal(result.status, 'Present');
});

test('يمنع احتساب الغياب في يوم إجازة معتمدة ويسجل RequestConflict عند وجود حركة', () => {
  const onLeave = evaluateAttendanceDay({
    employeeId: 'emp-5',
    workDate: '2026-12-20',
    timeZoneId: 'Asia/Riyadh',
    utcOffsetMinutes: RIYADH_OFFSET,
    shift: dayShift,
    isRestDay: false,
    isHoliday: false,
    isPeriodClosed: false,
    evaluationWindowEnded: true,
    punches: [],
    approvedRequests: [
      {
        category: 'Leave',
        fromDateTimeUtc: '2026-12-20T00:00:00Z',
        toDateTimeUtc: '2026-12-20T23:59:59Z',
        approved: true,
        label: 'إجازة سنوية',
      },
    ],
  });
  assert.equal(onLeave.status, 'OnLeave');

  const conflict = evaluateAttendanceDay({
    employeeId: 'emp-5',
    workDate: '2026-12-20',
    timeZoneId: 'Asia/Riyadh',
    utcOffsetMinutes: RIYADH_OFFSET,
    shift: dayShift,
    isRestDay: false,
    isHoliday: false,
    isPeriodClosed: false,
    evaluationWindowEnded: true,
    punches: [{ id: 'p1', punchTimeUtc: '2026-12-20T05:00:00Z', punchType: 'CheckIn' }],
    approvedRequests: [
      {
        category: 'Leave',
        fromDateTimeUtc: '2026-12-20T00:00:00Z',
        toDateTimeUtc: '2026-12-20T23:59:59Z',
        approved: true,
        label: 'إجازة سنوية',
      },
    ],
  });
  assert.equal(conflict.status, 'Exception');
  assert.equal(conflict.exceptions.some((e) => e.exceptionType === 'RequestConflict'), true);
});

test('يرفض إعادة الاحتساب داخل فترة حضور مقفلة برمي PeriodClosedError (409)', () => {
  assert.throws(
    () =>
      evaluateAttendanceDay({
        employeeId: 'emp-1',
        workDate: '2026-11-15',
        timeZoneId: 'Asia/Riyadh',
        utcOffsetMinutes: RIYADH_OFFSET,
        shift: dayShift,
        isRestDay: false,
        isHoliday: false,
        isPeriodClosed: true,
        evaluationWindowEnded: true,
        punches: [],
        approvedRequests: [],
      }),
    PeriodClosedError,
  );
});

test('يولّد حمولة بصمة Idempotent ثابتة بناءً على ExternalId أو البصمة المركبة', () => {
  const byExt = buildDedupePayload('dev-1', '1001', '2026-12-20T05:00:00Z', 'CheckIn', 'ZK-991');
  assert.equal(byExt, 'EXT|dev-1|ZK-991');

  const byComposite = buildDedupePayload('dev-1', '1001', '2026-12-20T05:00:00Z', 'CheckIn', null);
  assert.equal(byComposite, 'CMP|dev-1|1001|2026-12-20T05:00:00Z|CheckIn');
});
