import { useEffect, useState } from 'react';
import { Lock, X } from 'lucide-react';
import type { AttendanceException, PaginatedResult, PunchType } from '../../shared/types';
import {
  ATTENDANCE_STATUS_AR,
  EXCEPTION_STATUS_AR,
  EXCEPTION_TYPE_AR,
} from '../../shared/types';
import { apiFetch } from '../../services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { AlertBanner, ProblemAlert } from '../ui/AlertBanner';
import { DataTable, type TableColumn } from '../ui/DataTable';
import { SemanticText } from '../ui/StatusText';

export function ExceptionsPage() {
  const { hasRole } = useAuth();
  const canResolve = hasRole('Admin', 'HR', 'Supervisor');

  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedResult<AttendanceException>>({
    items: [],
    page: 1,
    pageSize: 10,
    totalCount: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [selected, setSelected] = useState<AttendanceException | null>(null);
  const [action, setAction] = useState<'Resolve' | 'Ignore' | 'Escalate'>('Resolve');
  const [manualTime, setManualTime] = useState('16:30');
  const [manualPunchType, setManualPunchType] = useState<PunchType>('CheckOut');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '10' });
      if (statusFilter) params.set('status', statusFilter);
      if (typeFilter) params.set('type', typeFilter);
      setData(await apiFetch<PaginatedResult<AttendanceException>>(`/api/v1/exceptions?${params.toString()}`));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [page, statusFilter, typeFilter]);

  const openCorrection = (ex: AttendanceException) => {
    setSelected(ex);
    setAction('Resolve');
    setManualTime(ex.currentSnapshot?.lastOutLocal ? ex.currentSnapshot.lastOutLocal : '16:30');
    setManualPunchType(ex.currentSnapshot?.firstInLocal ? 'CheckOut' : 'CheckIn');
    setReason('');
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !reason.trim() || selected.isPeriodClosed) return;
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/exceptions/${selected.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          manualTime: action === 'Resolve' ? manualTime : '',
          manualPunchType,
          reason: reason.trim(),
        }),
      });
      setSelected(null);
      setSuccess('تم حفظ التصحيح اليدوي وإعادة احتساب اليوم مع توثيق القيم قبل/بعد والسبب في سجل التدقيق.');
      loadData();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const columns: TableColumn<AttendanceException>[] = [
    {
      key: 'workDate',
      header: 'التاريخ',
      render: (ex) => (
        <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
          <span>{ex.workDate}</span>
          {ex.isPeriodClosed && <Lock className="h-3.5 w-3.5 text-slate-500" aria-label="فترة مقفلة" />}
        </div>
      ),
    },
    {
      key: 'employee',
      header: 'الموظف',
      render: (ex) => (
        <div>
          <p className="font-medium text-slate-900">{ex.employeeName}</p>
          <p className="font-mono text-xs text-slate-500 tabular-nums">{ex.employeeNo}</p>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'نوع الاستثناء',
      render: (ex) => <SemanticText tone="danger" label={EXCEPTION_TYPE_AR[ex.exceptionType]} />,
    },
    {
      key: 'desc',
      header: 'التفاصيل',
      render: (ex) => <p className="max-w-md text-xs text-slate-700 leading-relaxed">{ex.description}</p>,
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (ex) => (
        <SemanticText
          tone={
            ex.status === 'Resolved' ? 'success'
              : ex.status === 'Open' ? 'warning'
                : ex.status === 'Escalated' ? 'brand'
                  : 'neutral'
          }
          label={EXCEPTION_STATUS_AR[ex.status]}
        />
      ),
    },
    {
      key: 'action',
      header: 'إجراء',
      align: 'center',
      render: (ex) =>
        canResolve && ex.status === 'Open' ? (
          <button
            type="button"
            onClick={() => openCorrection(ex)}
            className="text-xs font-semibold text-brand-800 hover:underline whitespace-nowrap"
          >
            تصحيح ومعالجة
          </button>
        ) : (
          <span className="text-xs text-slate-400">{ex.resolvedBy || 'للعرض'}</span>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <ProblemAlert error={error} onDismiss={() => setError(null)} />
      {success && <AlertBanner variant="success" message={success} onDismiss={() => setSuccess(null)} />}

      <DataTable
        columns={columns}
        rows={data.items}
        rowKey={(ex) => ex.id}
        loading={loading}
        page={data.page}
        totalPages={data.totalPages}
        totalCount={data.totalCount}
        onPageChange={setPage}
        filters={
          <>
            <select aria-label="حالة الاستثناء" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
              <option value="">كل الحالات</option>
              {Object.entries(EXCEPTION_STATUS_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select aria-label="نوع الاستثناء" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
              <option value="">كل الأنواع</option>
              {Object.entries(EXCEPTION_TYPE_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </>
        }
        emptyTitle="لا توجد استثناءات مطابقة"
        emptyDescription="جميع سجلات الحضور ضمن الفلاتر المختارة سليمة أو تمت معالجتها."
      />

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSubmit} className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">التصحيح اليدوي ومعالجة الاستثناء</h2>
                <p className="text-xs text-slate-500">
                  {selected.employeeName} · {selected.workDate} · {EXCEPTION_TYPE_AR[selected.exceptionType]}
                </p>
              </div>
              <button type="button" onClick={() => setSelected(null)} aria-label="إغلاق" className="p-1 text-slate-500"><X className="h-4 w-4" /></button>
            </div>

            <div className="space-y-4 p-5">
              {selected.isPeriodClosed && (
                <AlertBanner
                  variant="error"
                  title="فترة حضور مقفلة"
                  message="لا يمكن حفظ أي تعديل لأن هذا اليوم يقع ضمن فترة مقفلة. تم تعطيل زر الحفظ تلقائياً."
                />
              )}

              {/* مقارنة القيمة السابقة مع الجديدة */}
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-2">
                <div className="space-y-1">
                  <p className="font-bold text-slate-700">القيمة السابقة (الحالية)</p>
                  <p>دخول: <span className="font-mono tabular-nums">{selected.currentSnapshot?.firstInLocal || 'غير مسجل'}</span></p>
                  <p>خروج: <span className="font-mono tabular-nums">{selected.currentSnapshot?.lastOutLocal || 'غير مسجل'}</span></p>
                  <p>الحالة: {selected.currentSnapshot ? ATTENDANCE_STATUS_AR[selected.currentSnapshot.status] : '—'}</p>
                </div>
                <div className="space-y-1 border-t border-slate-200 pt-2 sm:border-r sm:border-t-0 sm:pr-3 sm:pt-0">
                  <p className="font-bold text-brand-900">القيمة الجديدة المقترحة</p>
                  {action === 'Resolve' ? (
                    <>
                      <p>إضافة حركة: <span className="font-semibold">{manualPunchType === 'CheckIn' ? 'دخول' : 'خروج'}</span></p>
                      <p>الوقت المحلي: <span className="font-mono font-semibold tabular-nums">{manualTime || '—'}</span></p>
                      <p className="text-slate-500">تُحفظ كحركة تصحيح دون تعديل RawPunch الأصلية</p>
                    </>
                  ) : (
                    <p className="text-slate-600">{action === 'Escalate' ? 'إحالة للموارد البشرية للمراجعة' : 'تجاهل الاستثناء مع توثيق السبب'}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">نوع الإجراء</label>
                  <select value={action} onChange={(e) => setAction(e.target.value as 'Resolve' | 'Ignore' | 'Escalate')} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs">
                    <option value="Resolve">تصحيح ومعالجة</option>
                    <option value="Escalate">إحالة للموارد البشرية</option>
                    <option value="Ignore">تجاهل</option>
                  </select>
                </div>
                {action === 'Resolve' && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">نوع الحركة اليدوية</label>
                      <select value={manualPunchType} onChange={(e) => setManualPunchType(e.target.value as PunchType)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs">
                        <option value="CheckIn">دخول</option>
                        <option value="CheckOut">خروج</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">الوقت المحلي (HH:mm)</label>
                      <input type="time" value={manualTime} onChange={(e) => setManualTime(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs tabular-nums" />
                    </div>
                  </>
                )}
              </div>

              <div className="space-y-1">
                <label htmlFor="exception-reason-input" className="block text-xs font-medium text-slate-800">
                  سبب التصحيح اليدوي (إلزامي) <span className="text-red-600">*</span>
                </label>
                <textarea
                  id="exception-reason-input"
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="مثال: نسي الموظف تسجيل بصمة الخروج وتم التأكد من كشوف الاستلام..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-700"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
              <button type="button" onClick={() => setSelected(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700">
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submitting || !reason.trim() || Boolean(selected.isPeriodClosed)}
                className="rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {submitting ? 'جارٍ الحفظ...' : 'حفظ التصحيح وإعادة الاحتساب'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
