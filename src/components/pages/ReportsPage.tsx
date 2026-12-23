import { useEffect, useState } from 'react';
import { Download, Lock, LockOpen, Printer } from 'lucide-react';
import type { AttendancePeriod, SavedReportTemplate } from '../../shared/types';
import { apiDownloadFile, apiFetch } from '../../services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { AlertBanner, ProblemAlert } from '../ui/AlertBanner';
import { ReasonDialog } from '../ui/ReasonDialog';
import { SemanticText } from '../ui/StatusText';

export function ReportsPage() {
  const { hasRole } = useAuth();
  const canManagePeriods = hasRole('Admin', 'HR');

  const [periods, setPeriods] = useState<AttendancePeriod[]>([]);
  const [templates, setTemplates] = useState<SavedReportTemplate[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState('');
  const [reportFormat, setReportFormat] = useState<'csv' | 'excel' | 'pdf'>('csv');
  const [error, setError] = useState<unknown>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [periodDialog, setPeriodDialog] = useState<{ period: AttendancePeriod; mode: 'close' | 'reopen' } | null>(null);

  const loadData = async () => {
    try {
      const [pRes, tRes] = await Promise.all([
        apiFetch<AttendancePeriod[]>('/api/v1/periods'),
        apiFetch<SavedReportTemplate[]>('/api/v1/reports/templates'),
      ]);
      setPeriods(pRes);
      setTemplates(tRes);
      if (!selectedPeriodId && pRes.length > 0) {
        setSelectedPeriodId(pRes[0].id);
      }
    } catch (err) {
      setError(err);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const selectedPeriod = periods.find((p) => p.id === selectedPeriodId);

  const handleExportPayroll = async () => {
    if (!selectedPeriod) return;
    setError(null);
    setSuccess(null);
    if (reportFormat === 'pdf') {
      if (!selectedPeriod.isClosed) {
        setError(new Error('تنبيه: لا يمكن تصدير ملف رواتب لفترة غير مقفلة. يرجى إقفال الفترة أولاً من قسم إدارة الفترات.'));
        return;
      }
      window.print();
      return;
    }

    try {
      await apiDownloadFile(
        `/api/v1/reports/payroll-export?periodId=${encodeURIComponent(selectedPeriod.id)}&format=${reportFormat}`,
        `payroll-${selectedPeriod.code}.csv`,
      );
      setSuccess(`تم تصدير ملخص الرواتب للفترة المقفلة ${selectedPeriod.code} وتسجيل عملية التصدير في سجل التدقيق.`);
    } catch (err) {
      setError(err);
    }
  };

  const handlePeriodAction = async (reason: string) => {
    if (!periodDialog) return;
    setError(null);
    setSuccess(null);
    try {
      const endpoint =
        periodDialog.mode === 'close'
          ? `/api/v1/periods/${periodDialog.period.id}/close`
          : `/api/v1/periods/${periodDialog.period.id}/reopen`;
      await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setPeriodDialog(null);
      setSuccess(
        periodDialog.mode === 'close'
          ? `تم إقفال الفترة ${periodDialog.period.code} بنجاح وأصبحت جاهزة لتصدير الرواتب وغير قابلة للتعديل العادي.`
          : `تمت إعادة فتح الفترة ${periodDialog.period.code} مع توثيق السبب في سجل التدقيق.`,
      );
      loadData();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <div className="space-y-6">
      <ProblemAlert error={error} onDismiss={() => setError(null)} />
      {success && <AlertBanner variant="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* شاشة تصدير التقارير الموحدة وملخص الرواتب */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">التقارير الموحدة وتصدير الرواتب</h2>
          <p className="mt-0.5 text-xs text-slate-600">
            يقتصر تصدير ملف الرواتب (Excel / CSV / PDF) على الفترات المعتمدة والمقفلة فقط (<span className="font-mono">IsClosed = true</span>) ويُسجل كل تصدير في <span className="font-mono">AuditLog</span>.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-4 items-end">
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">اختر فترة الحضور</label>
            <select
              aria-label="فترة الحضور للتصدير"
              value={selectedPeriodId}
              onChange={(e) => { setSelectedPeriodId(e.target.value); setError(null); }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.isClosed ? '(مقفلة ومعتمدة)' : '(مفتوحة — غير جاهزة للرواتب)'}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">صيغة التصدير</label>
            <select
              aria-label="صيغة التصدير"
              value={reportFormat}
              onChange={(e) => setReportFormat(e.target.value as 'csv' | 'excel' | 'pdf')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="csv">CSV (متوافق UTF-8)</option>
              <option value="excel">Excel (UTF-8 BOM)</option>
              <option value="pdf">PDF (طباعة رسمية)</option>
            </select>
          </div>

          <button
            type="button"
            onClick={handleExportPayroll}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-900 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 whitespace-nowrap"
          >
            {reportFormat === 'pdf' ? <Printer className="h-4 w-4" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
            تصدير ملخص الرواتب
          </button>
        </div>

        {selectedPeriod && !selectedPeriod.isClosed && (
          <AlertBanner
            variant="warning"
            title="تنبيه: فترة غير مقفلة"
            message={`الفترة المختارة (${selectedPeriod.name}) لا تزال مفتوحة وتحتوي على ${selectedPeriod.openExceptionsCount} استثناء مفتوح و${selectedPeriod.pendingRequestsCount} طلب معلق. سيرفض الخادم تصدير الرواتب بخطأ 409 Conflict حتى يتم إقفالها.`}
          />
        )}
      </section>

      {/* إدارة وإقفال فترات الحضور */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-base font-semibold text-slate-900">إدارة وإقفال فترات الحضور (AttendancePeriod)</h2>
          <p className="text-xs text-slate-500">إقفال الفترة يمنع أي تعديل أو إعادة احتساب على أيامها إلا بإعادة فتح موثقة السبب وبصلاحية الموارد البشرية</p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3 text-right">الفترة والفرع</th>
                <th className="px-4 py-3 text-center">النطاق الزمني</th>
                <th className="px-4 py-3 text-center">استثناءات / طلبات معلقة</th>
                <th className="px-4 py-3 text-center">الحالة</th>
                <th className="px-4 py-3 text-center">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {periods.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{p.name}</p>
                    <p className="inline-block font-mono text-xs text-slate-500" dir="ltr">{p.code}</p>
                  </td>
                  <td className="px-4 py-3 text-center font-mono text-xs tabular-nums" dir="ltr">
                    {p.fromDate} → {p.toDate}
                  </td>
                  <td className="px-4 py-3 text-center font-mono text-xs tabular-nums">
                    <span className={p.openExceptionsCount > 0 ? 'font-semibold text-amber-700' : 'text-slate-500'}>{p.openExceptionsCount}</span>
                    {' / '}
                    <span className={p.pendingRequestsCount > 0 ? 'font-semibold text-amber-700' : 'text-slate-500'}>{p.pendingRequestsCount}</span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <SemanticText tone={p.isClosed ? 'success' : 'warning'} label={p.isClosed ? 'مقفلة ومعتمدة' : 'مفتوحة للمراجعة'} />
                  </td>
                  <td className="px-4 py-3 text-center">
                    {canManagePeriods ? (
                      p.isClosed ? (
                        <button
                          type="button"
                          onClick={() => setPeriodDialog({ period: p, mode: 'reopen' })}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          إعادة فتح
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPeriodDialog({ period: p, mode: 'close' })}
                          className="inline-flex items-center gap-1 rounded-md bg-brand-900 px-3 py-1 text-xs font-medium text-white hover:bg-brand-800"
                        >
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          إقفال الفترة
                        </button>
                      )
                    ) : (
                      <span className="text-xs text-slate-400">للعرض فقط</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* قوالب التقارير المحفوظة */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-bold text-slate-900 mb-3">قوالب التقارير المتكررة المحفوظة</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {templates.map((t) => (
            <div key={t.id} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 text-xs">
              <p className="font-semibold text-slate-900">{t.name}</p>
              <p className="mt-1 text-slate-500">أعدّه: {t.createdBy} · النوع: <span className="font-mono">{t.reportType}</span></p>
            </div>
          ))}
        </div>
      </section>

      <ReasonDialog
        open={Boolean(periodDialog)}
        title={periodDialog?.mode === 'close' ? 'إقفال فترة الحضور' : 'إعادة فتح فترة مقفلة'}
        description={
          periodDialog?.mode === 'close'
            ? `سيؤدي إقفال (${periodDialog.period.name}) إلى قفل جميع سجلات AttendanceDay ومنع أي تعديل أو إعادة احتساب بخطأ 409 Conflict.`
            : `إعادة فتح فترة مقفلة إجراء حساس يُوثّق بالكامل في سجل التدقيق مع اسم المنفذ والسبب.`
        }
        confirmLabel={periodDialog?.mode === 'close' ? 'تأكيد الإقفال' : 'تأكيد إعادة الفتح'}
        confirmVariant={periodDialog?.mode === 'reopen' ? 'danger' : 'primary'}
        onCancel={() => setPeriodDialog(null)}
        onConfirm={handlePeriodAction}
      />
    </div>
  );
}
