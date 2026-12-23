import { useEffect, useState } from 'react';
import { Lock, RefreshCw, ShieldAlert } from 'lucide-react';
import type {
  AttendanceDay,
  AttendanceDevice,
  Branch,
  PaginatedResult,
  RawPunch,
} from '../../shared/types';
import { ATTENDANCE_STATUS_AR, PUNCH_TYPE_AR } from '../../shared/types';
import { apiFetch, exportRowsToCsv } from '../../services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { AlertBanner, ProblemAlert } from '../ui/AlertBanner';
import { DataTable, type TableColumn } from '../ui/DataTable';
import { ReasonDialog } from '../ui/ReasonDialog';
import { SemanticText, formatMinutesAsHours } from '../ui/StatusText';

type Tab = 'daily' | 'raw';

export function AttendancePage() {
  const { hasRole } = useAuth();
  const canRecalc = hasRole('Admin', 'HR', 'Supervisor');
  const canPushBatch = hasRole('Admin', 'HR');

  const [tab, setTab] = useState<Tab>('daily');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [devices, setDevices] = useState<AttendanceDevice[]>([]);

  const [fromDate, setFromDate] = useState('2026-11-29');
  const [toDate, setToDate] = useState('2026-12-22');
  const [branchId, setBranchId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [deviceFilter, setDeviceFilter] = useState('');
  const [page, setPage] = useState(1);

  const [dailyData, setDailyData] = useState<PaginatedResult<AttendanceDay>>({
    items: [],
    page: 1,
    pageSize: 10,
    totalCount: 0,
    totalPages: 1,
  });
  const [rawData, setRawData] = useState<PaginatedResult<RawPunch>>({
    items: [],
    page: 1,
    pageSize: 10,
    totalCount: 0,
    totalPages: 1,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [recalcOpen, setRecalcOpen] = useState(false);
  const [recalcDate, setRecalcDate] = useState('2026-12-21');

  useEffect(() => {
    apiFetch<{ branches: Branch[] }>('/api/v1/org').then((r) => setBranches(r.branches)).catch(() => {});
    if (hasRole('Admin', 'HR', 'Auditor')) {
      apiFetch<{ devices: AttendanceDevice[] }>('/api/v1/devices').then((r) => setDevices(r.devices)).catch(() => {});
    }
  }, []);

  const loadDaily = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '10', fromDate, toDate });
      if (branchId) params.set('branchId', branchId);
      if (statusFilter) params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      setDailyData(await apiFetch<PaginatedResult<AttendanceDay>>(`/api/v1/attendance/days?${params.toString()}`));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  const loadRaw = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '10', fromDate, toDate });
      if (deviceFilter) params.set('deviceId', deviceFilter);
      setRawData(await apiFetch<PaginatedResult<RawPunch>>(`/api/v1/punches?${params.toString()}`));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'daily') loadDaily();
    else loadRaw();
  }, [tab, page, fromDate, toDate, branchId, statusFilter, search, deviceFilter]);

  const handleRecalculate = async (reason: string) => {
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ recalculatedCount: number }>('/api/v1/attendance/recalculate', {
        method: 'POST',
        body: JSON.stringify({ workDate: recalcDate, branchId, reason }),
      });
      setRecalcOpen(false);
      setSuccess(`تمت إعادة احتساب ${res.recalculatedCount} سجل حضور بنجاح وتوثيق العملية في سجل التدقيق.`);
      loadDaily();
    } catch (err) {
      setRecalcOpen(false);
      setError(err);
    }
  };

  // اختبار Idempotency من الواجهة لإثبات عدم تكرار الحركات الخام عند إعادة إرسال نفس الدفعة
  const handleTestIdempotentBatch = async () => {
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ insertedCount: number; duplicateCount: number }>('/api/v1/punches/batch', {
        method: 'POST',
        body: JSON.stringify({
          punches: [
            {
              deviceId: 'dev-ryd-1',
              deviceUserCode: '1001',
              punchTimeUtc: '2026-12-22T05:04:00Z',
              punchType: 'CheckIn',
              externalId: 'ZK-22101',
            },
            {
              deviceId: 'dev-ryd-1',
              deviceUserCode: '1002',
              punchTimeUtc: '2026-12-22T04:55:00Z',
              punchType: 'CheckIn',
              externalId: 'ZK-22102',
            },
          ],
        }),
      });
      setSuccess(
        `نتيجة فحص عدم التكرار (Idempotency): أُدرج ${res.insertedCount} حركة جديدة، وتم تجاهل ${res.duplicateCount} حركة مكررة بأمان عبر DedupeHash / ExternalId.`,
      );
      loadRaw();
    } catch (err) {
      setError(err);
    }
  };

  const dailyColumns: TableColumn<AttendanceDay>[] = [
    {
      key: 'workDate',
      header: 'يوم العمل',
      render: (d) => (
        <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
          <span dir="ltr">{d.workDate}</span>
          {d.isLocked && (
            <span title="فترة حضور مقفلة — غير قابلة للتعديل" className="text-slate-500">
              <Lock className="h-3.5 w-3.5" aria-label="فترة مقفلة" />
            </span>
          )}
          {d.hasOpenException && (
            <span title="يوجد استثناء مفتوح يتطلب مراجعة" className="text-amber-600">
              <ShieldAlert className="h-3.5 w-3.5" aria-label="يوجد استثناء" />
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'emp',
      header: 'الموظف',
      render: (d) => (
        <div>
          <p className="font-medium text-slate-900">{d.employeeName}</p>
          <p className="text-xs text-slate-500">
            <span className="font-mono tabular-nums">{d.employeeNo}</span> · {d.branchName}
          </p>
        </div>
      ),
    },
    {
      key: 'shift',
      header: 'الوردية والإصدار',
      render: (d) => (
        <div className="text-xs">
          <p className="text-slate-800">{d.shiftName}</p>
          <p className="font-mono text-slate-500">Policy V{d.policyVersion}</p>
        </div>
      ),
    },
    {
      key: 'inOut',
      header: 'دخول / خروج (محلي)',
      align: 'center',
      render: (d) => (
        <span className="font-mono text-xs tabular-nums text-slate-800" dir="ltr">
          {d.firstInLocal || '—'} / {d.lastOutLocal || '—'}
        </span>
      ),
    },
    {
      key: 'worked',
      header: 'ساعات صافية',
      align: 'center',
      render: (d) => <span className="font-mono text-xs tabular-nums text-slate-900">{formatMinutesAsHours(d.workedMinutes)}</span>,
    },
    {
      key: 'metrics',
      header: 'تأخير / مبكر / إضافي (د)',
      align: 'center',
      render: (d) => (
        <span className="font-mono text-xs tabular-nums">
          <span className={d.lateMinutes > 0 ? 'font-semibold text-amber-700' : 'text-slate-400'}>{d.lateMinutes}</span>
          {' / '}
          <span className={d.earlyOutMinutes > 0 ? 'font-semibold text-red-700' : 'text-slate-400'}>{d.earlyOutMinutes}</span>
          {' / '}
          <span className={d.overtimeMinutes > 0 ? 'font-semibold text-brand-800' : 'text-slate-400'}>{d.overtimeMinutes}</span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'الحالة والقفل',
      render: (d) => {
        const tone =
          d.status === 'Present' ? 'success'
            : d.status === 'Late' ? 'warning'
              : d.status === 'Absent' || d.status === 'Exception' ? 'danger'
                : d.status === 'OnLeave' || d.status === 'Mission' ? 'brand'
                  : 'neutral';
        return (
          <div className="flex flex-col text-xs">
            <SemanticText tone={tone} label={ATTENDANCE_STATUS_AR[d.status]} />
            {d.isLocked && <span className="text-[11px] text-slate-500">مقفل نهائياً</span>}
          </div>
        );
      },
    },
  ];

  const rawColumns: TableColumn<RawPunch>[] = [
    {
      key: 'localTime',
      header: 'الوقت المحلي (الفرع)',
      render: (p) => (
        <div className="font-mono text-xs tabular-nums" dir="ltr">
          <p className="font-medium text-slate-900">{p.localPunchTime}</p>
          <p className="text-[11px] text-slate-500">{p.timeZoneId}</p>
        </div>
      ),
    },
    {
      key: 'utcTime',
      header: 'الطابع المخزن (UTC)',
      render: (p) => (
        <span className="font-mono text-xs text-slate-600 tabular-nums" dir="ltr">
          {p.punchTimeUtc}
        </span>
      ),
    },
    {
      key: 'emp',
      header: 'الموظف / معرّف الجهاز',
      render: (p) => (
        <div className="text-xs">
          <p className="font-medium text-slate-900">{p.employeeName || 'غير مطابق'}</p>
          <p className="font-mono text-slate-500 tabular-nums">كود: {p.deviceUserCode} · جهاز: {p.deviceCode}</p>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'النوع والمصدر',
      render: (p) => (
        <div className="text-xs">
          <p className="font-medium text-slate-800">{PUNCH_TYPE_AR[p.punchType]}</p>
          <p className="text-slate-500">{p.source === 'ManualAdjustment' ? 'تصحيح يدوي مضاف' : p.source}</p>
        </div>
      ),
    },
    {
      key: 'dedupe',
      header: 'بصمة منع التكرار (SHA-256)',
      render: (p) => (
        <span className="font-mono text-[11px] text-slate-500" dir="ltr" title={p.dedupeHash}>
          {p.dedupeHash.slice(0, 14)}…
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <ProblemAlert error={error} onDismiss={() => setError(null)} />
      {success && <AlertBanner variant="success" message={success} onDismiss={() => setSuccess(null)} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => { setTab('daily'); setPage(1); }}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'daily' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            سجلات الحضور اليومي (AttendanceDay)
          </button>
          <button
            type="button"
            onClick={() => { setTab('raw'); setPage(1); }}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'raw' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            الحركات الخام — قراءة فقط (RawPunch)
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab === 'raw' && canPushBatch && (
            <button
              type="button"
              onClick={handleTestIdempotentBatch}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              إعادة إرسال دفعة مكررة (اختبار Idempotency)
            </button>
          )}
          {tab === 'daily' && canRecalc && (
            <button
              type="button"
              onClick={() => setRecalcOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-900 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              إعادة احتساب يوم عمل
            </button>
          )}
        </div>
      </div>

      {tab === 'raw' && (
        <AlertBanner
          variant="info"
          message="جدول الحركات الخام غير قابل للتعديل أو الحذف (Immutable Append-Only). تُخزن جميع الطوابع الزمنية بتوقيت UTC وتُعرض هنا محوّلة تلقائياً حسب المنطقة الزمنية لكل فرع."
        />
      )}

      {tab === 'daily' ? (
        <DataTable
          columns={dailyColumns}
          rows={dailyData.items}
          rowKey={(d) => d.id}
          loading={loading}
          page={dailyData.page}
          totalPages={dailyData.totalPages}
          totalCount={dailyData.totalCount}
          onPageChange={setPage}
          searchValue={search}
          onSearchChange={(v) => { setSearch(v); setPage(1); }}
          searchPlaceholder="بحث باسم الموظف أو الرقم..."
          filters={
            <>
              <input type="date" aria-label="من تاريخ" value={fromDate} onChange={(e) => { setFromDate(e.target.value); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums" />
              <input type="date" aria-label="إلى تاريخ" value={toDate} onChange={(e) => { setToDate(e.target.value); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums" />
              <select aria-label="الفرع" value={branchId} onChange={(e) => { setBranchId(e.target.value); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                <option value="">كل الفروع</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select aria-label="حالة الحضور" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                <option value="">كل الحالات</option>
                {Object.entries(ATTENDANCE_STATUS_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </>
          }
          onExport={() =>
            exportRowsToCsv(
              'attendance-daily.csv',
              ['يوم العمل', 'الرقم الوظيفي', 'الموظف', 'الدخول', 'الخروج', 'دقائق العمل', 'تأخير', 'مبكر', 'إضافي', 'الحالة'],
              dailyData.items.map((d) => [d.workDate, d.employeeNo, d.employeeName, d.firstInLocal, d.lastOutLocal, d.workedMinutes, d.lateMinutes, d.earlyOutMinutes, d.overtimeMinutes, ATTENDANCE_STATUS_AR[d.status]]),
            )
          }
        />
      ) : (
        <DataTable
          columns={rawColumns}
          rows={rawData.items}
          rowKey={(p) => p.id}
          loading={loading}
          page={rawData.page}
          totalPages={rawData.totalPages}
          totalCount={rawData.totalCount}
          onPageChange={setPage}
          filters={
            <>
              <input type="date" aria-label="من تاريخ" value={fromDate} onChange={(e) => { setFromDate(e.target.value); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums" />
              <input type="date" aria-label="إلى تاريخ" value={toDate} onChange={(e) => { setToDate(e.target.value); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums" />
              <select aria-label="تصفية حسب الجهاز" value={deviceFilter} onChange={(e) => { setDeviceFilter(e.target.value); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                <option value="">كل الأجهزة</option>
                {devices.map((d) => <option key={d.id} value={d.id}>{d.deviceCode} — {d.name}</option>)}
              </select>
            </>
          }
        />
      )}

      <ReasonDialog
        open={recalcOpen}
        title="إعادة احتساب يوم عمل"
        description="تستدعي هذه العملية محرك الاحتساب النقي (AttendanceEngine). إذا كان التاريخ يقع ضمن فترة مقفلة سيُرفض الطلب بخطأ 409 Conflict."
        confirmLabel="تنفيذ إعادة الاحتساب"
        onCancel={() => setRecalcOpen(false)}
        onConfirm={handleRecalculate}
      >
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-700">تاريخ يوم العمل المراد إعادة احتسابه</label>
          <input
            type="date"
            value={recalcDate}
            onChange={(e) => setRecalcDate(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
          />
          <p className="text-[11px] text-slate-500">جرّب اختيار <span className="font-mono">2026-11-29</span> للتحقق من حارس الفترة المقفلة (409 Conflict).</p>
        </div>
      </ReasonDialog>
    </div>
  );
}
