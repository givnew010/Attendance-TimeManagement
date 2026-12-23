import { useEffect, useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import type { EmployeeRequest, LeaveType, RequestCategory } from '../../shared/types';
import { REQUEST_CATEGORY_AR, REQUEST_STATUS_AR } from '../../shared/types';
import { apiFetch } from '../../services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { AlertBanner, ProblemAlert } from '../ui/AlertBanner';
import { ReasonDialog } from '../ui/ReasonDialog';
import { SemanticText } from '../ui/StatusText';

export function RequestsPage() {
  const { user, hasRole } = useAuth();
  const canSubmit = hasRole('Employee', 'Supervisor', 'HR', 'Admin');
  const canApprove = hasRole('Supervisor', 'HR', 'Admin');

  const [requests, setRequests] = useState<EmployeeRequest[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [newOpen, setNewOpen] = useState(false);
  const [form, setForm] = useState({
    category: 'Leave' as RequestCategory,
    typeId: 'lt-annual',
    fromDate: '2026-12-27',
    toDate: '2026-12-28',
    reason: '',
    attachmentName: '',
  });

  const [decisionTarget, setDecisionTarget] = useState<{ req: EmployeeRequest; decision: 'Approved' | 'Rejected' } | null>(null);

  const loadData = async () => {
    try {
      const params = new URLSearchParams();
      if (categoryFilter) params.set('category', categoryFilter);
      if (statusFilter) params.set('status', statusFilter);
      const res = await apiFetch<{ items: EmployeeRequest[]; leaveTypes: LeaveType[] }>(`/api/v1/requests?${params.toString()}`);
      setRequests(res.items);
      setLeaveTypes(res.leaveTypes);
    } catch (err) {
      setError(err);
    }
  };

  useEffect(() => {
    loadData();
  }, [categoryFilter, statusFilter]);

  const handleSubmitRequest = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/v1/requests', {
        method: 'POST',
        body: JSON.stringify({
          category: form.category,
          employeeId: user?.employeeId || 'emp-1',
          typeId: form.typeId,
          fromDateTime: `${form.fromDate}T00:00:00Z`,
          toDateTime: `${form.toDate}T23:59:59Z`,
          reason: form.reason,
          attachmentName: form.attachmentName || null,
        }),
      });
      setNewOpen(false);
      setForm({ category: 'Leave', typeId: 'lt-annual', fromDate: '2026-12-27', toDate: '2026-12-28', reason: '', attachmentName: '' });
      setSuccess('تم تقديم الطلب بنجاح وإحالته إلى مسار الاعتماد.');
      loadData();
    } catch (err) {
      setError(err);
    }
  };

  const handleDecision = async (comment: string) => {
    if (!decisionTarget) return;
    setError(null);
    setSuccess(null);
    try {
      const updated = await apiFetch<EmployeeRequest>(`/api/v1/requests/${decisionTarget.req.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision: decisionTarget.decision,
          comment,
        }),
      });
      setDecisionTarget(null);
      setSuccess(
        updated.status === 'Approved'
          ? 'تم اعتماد الطلب نهائياً وتحديث تقويم الحضور تلقائياً.'
          : updated.status === 'Rejected'
            ? 'تم رفض الطلب وتوثيق التعليق في سجل التدقيق.'
            : `تم تسجيل موافقة المرحلة الأولى — الطلب بانتظار الاعتماد النهائي (مرحلة ${updated.currentApprovalStep}/${updated.requiredApprovalSteps}).`,
      );
      loadData();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <div className="space-y-5">
      <ProblemAlert error={error} onDismiss={() => setError(null)} />
      {success && <AlertBanner variant="success" message={success} onDismiss={() => setSuccess(null)} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="نوع الطلب" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">
            <option value="">كل الأنواع (إجازات/أذونات/مأموريات)</option>
            {Object.entries(REQUEST_CATEGORY_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select aria-label="حالة الطلب" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">
            <option value="">كل الحالات</option>
            {Object.entries(REQUEST_STATUS_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>

        {canSubmit && (
          <button
            type="button"
            onClick={() => setNewOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            تقديم طلب جديد
          </button>
        )}
      </div>

      {/* صندوق الطلبات والاعتمادات */}
      <div className="space-y-3">
        {requests.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white py-12 text-center text-sm text-slate-500">
            لا توجد طلبات مطابقة للتصفية الحالية.
          </div>
        ) : (
          requests.map((r) => (
            <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-bold text-slate-900">{r.employeeName}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-700">{REQUEST_CATEGORY_AR[r.category]} ({r.typeName})</span>
                    <span className="text-slate-300">·</span>
                    <SemanticText
                      tone={r.status === 'Approved' ? 'success' : r.status === 'Rejected' ? 'danger' : 'warning'}
                      label={REQUEST_STATUS_AR[r.status]}
                    />
                  </div>
                  <p className="text-xs text-slate-500 font-mono tabular-nums" dir="ltr">
                    {r.fromDateTime.slice(0, 10)} → {r.toDateTime.slice(0, 10)}
                  </p>
                  <p className="pt-1 text-sm text-slate-700">{r.reason}</p>
                  {r.attachmentName && (
                    <p className="text-xs text-brand-800">مرفق: {r.attachmentName}</p>
                  )}
                </div>

                <div className="flex flex-col items-end gap-2">
                  <span className="text-xs text-slate-500 tabular-nums">
                    مرحلة الاعتماد: {r.currentApprovalStep} / {r.requiredApprovalSteps}
                  </span>
                  {canApprove && r.status === 'Pending' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setDecisionTarget({ req: r, decision: 'Approved' })}
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                      >
                        اعتماد
                      </button>
                      <button
                        type="button"
                        onClick={() => setDecisionTarget({ req: r, decision: 'Rejected' })}
                        className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        رفض
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {r.approvals.length > 0 && (
                <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600 space-y-1">
                  {r.approvals.map((app) => (
                    <p key={app.id}>
                      <span className="font-semibold text-slate-800">{app.approverName}</span> ({app.decision === 'Approved' ? 'معتمد' : 'مرفوض'}): {app.comment}
                    </p>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* أرصدة الإجازات */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-bold text-slate-900 mb-3">أنواع الإجازات وسياسات الاستحقاق</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {leaveTypes.map((lt) => (
            <div key={lt.id} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs">
              <p className="font-semibold text-slate-900">{lt.name}</p>
              <p className="mt-1 font-mono text-slate-600 tabular-nums">{lt.annualEntitlementDays} يوم / سنة</p>
              <p className="mt-0.5 text-slate-500">{lt.allowCarryOver ? 'قابل للترحيل' : 'غير قابل للترحيل'}</p>
            </div>
          ))}
        </div>
      </section>

      {newOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSubmitRequest} className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">تقديم طلب جديد</h2>
              <button type="button" onClick={() => setNewOpen(false)} aria-label="إغلاق" className="p-1 text-slate-500"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-1 gap-3.5 p-5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">فئة الطلب</label>
                <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as RequestCategory })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                  <option value="Leave">إجازة</option>
                  <option value="Permission">إذن بالساعات</option>
                  <option value="Mission">مأمورية عمل</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">النوع التفصيلي</label>
                <select value={form.typeId} onChange={(e) => setForm({ ...form, typeId: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                  {leaveTypes.map((lt) => <option key={lt.id} value={lt.id}>{lt.name}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">من تاريخ *</label>
                <input type="date" required value={form.fromDate} onChange={(e) => setForm({ ...form, fromDate: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">إلى تاريخ *</label>
                <input type="date" required value={form.toDate} onChange={(e) => setForm({ ...form, toDate: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums" />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">السبب *</label>
                <textarea required rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">اسم المرفق (اختياري)</label>
                <input placeholder="مثال: medical-note.pdf" value={form.attachmentName} onChange={(e) => setForm({ ...form, attachmentName: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
              <button type="button" onClick={() => setNewOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700">إلغاء</button>
              <button type="submit" className="rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800">إرسال الطلب</button>
            </div>
          </form>
        </div>
      )}

      <ReasonDialog
        open={Boolean(decisionTarget)}
        title={decisionTarget?.decision === 'Approved' ? 'اعتماد الطلب' : 'رفض الطلب'}
        description={decisionTarget ? `الطلب الخاص بـ ${decisionTarget.req.employeeName} (${decisionTarget.req.typeName})` : ''}
        confirmLabel={decisionTarget?.decision === 'Approved' ? 'تأكيد الاعتماد' : 'تأكيد الرفض'}
        confirmVariant={decisionTarget?.decision === 'Rejected' ? 'danger' : 'primary'}
        reasonLabel="تعليق الاعتماد / الرفض (إلزامي)"
        onCancel={() => setDecisionTarget(null)}
        onConfirm={handleDecision}
      />
    </div>
  );
}
