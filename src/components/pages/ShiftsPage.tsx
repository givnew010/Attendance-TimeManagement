import { useEffect, useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import type { Branch, Holiday, Shift, WorkSchedule } from '../../shared/types';
import { SHIFT_TYPE_AR } from '../../shared/types';
import { apiFetch } from '../../services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { AlertBanner, ProblemAlert } from '../ui/AlertBanner';
import { SemanticText } from '../ui/StatusText';

const WEEKDAYS_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export function ShiftsPage() {
  const { hasRole } = useAuth();
  const canEdit = hasRole('Admin', 'HR');

  const [shifts, setShifts] = useState<Shift[]>([]);
  const [schedules, setSchedules] = useState<WorkSchedule[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [shiftModal, setShiftModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    code: '',
    name: '',
    type: 'Fixed' as Shift['type'],
    startTime: '08:00',
    endTime: '16:30',
    crossesMidnight: false,
    graceInMinutes: 15,
    graceOutMinutes: 10,
    breakMinutes: 30,
    reason: '',
  });

  const [holForm, setHolForm] = useState({ name: '', holidayDate: '2026-12-30', branchId: '' });

  const loadData = async () => {
    try {
      const [sRes, orgRes] = await Promise.all([
        apiFetch<{ shifts: Shift[]; schedules: WorkSchedule[]; holidays: Holiday[] }>('/api/v1/shifts'),
        apiFetch<{ branches: Branch[] }>('/api/v1/org'),
      ]);
      setShifts(sRes.shifts);
      setSchedules(sRes.schedules);
      setHolidays(sRes.holidays);
      setBranches(orgRes.branches);
    } catch (err) {
      setError(err);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openNewShift = () => {
    setEditingId(null);
    setForm({
      code: '',
      name: '',
      type: 'Fixed',
      startTime: '08:00',
      endTime: '16:30',
      crossesMidnight: false,
      graceInMinutes: 15,
      graceOutMinutes: 10,
      breakMinutes: 30,
      reason: '',
    });
    setShiftModal(true);
  };

  const openEditShift = (sh: Shift) => {
    setEditingId(sh.id);
    setForm({
      code: sh.code,
      name: sh.name,
      type: sh.type,
      startTime: sh.startTime,
      endTime: sh.endTime,
      crossesMidnight: sh.crossesMidnight,
      graceInMinutes: sh.graceInMinutes,
      graceOutMinutes: sh.graceOutMinutes,
      breakMinutes: sh.breaks[0]?.durationMinutes ?? 0,
      reason: '',
    });
    setShiftModal(true);
  };

  const handleSaveShift = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const saved = await apiFetch<Shift>('/api/v1/shifts', {
        method: 'POST',
        body: JSON.stringify({ id: editingId, ...form }),
      });
      setShiftModal(false);
      setSuccess(`تم حفظ الوردية ${saved.name} برقم إصدار سياسة V${saved.version} مع ثبات نتائج الفترات السابقة.`);
      loadData();
    } catch (err) {
      setError(err);
    }
  };

  const handleAddHoliday = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch<Holiday>('/api/v1/holidays', {
        method: 'POST',
        body: JSON.stringify({ ...holForm, branchId: holForm.branchId || null }),
      });
      setHolForm({ name: '', holidayDate: '2026-12-30', branchId: '' });
      setSuccess('تمت إضافة العطلة الرسمية بنجاح.');
      loadData();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <div className="space-y-6">
      <ProblemAlert error={error} onDismiss={() => setError(null)} />
      {success && <AlertBanner variant="success" message={success} onDismiss={() => setSuccess(null)} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          إدارة قوالب الورديات مع دعم إصدار السياسات (<span className="font-mono">PolicyVersion</span>) والورديات الليلية العابرة لمنتصف الليل.
        </p>
        {canEdit && (
          <button
            type="button"
            onClick={openNewShift}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            إنشاء وردية
          </button>
        )}
      </div>

      {/* بطاقات الورديات */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {shifts.map((sh) => (
          <div key={sh.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">{sh.name}</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {SHIFT_TYPE_AR[sh.type]} · <span className="font-mono">V{sh.version}</span> · <span className="font-mono">{sh.code}</span>
                  </p>
                </div>
                {sh.crossesMidnight && <SemanticText tone="brand" label="عابرة لمنتصف الليل" />}
              </div>

              <dl className="grid grid-cols-2 gap-y-2 border-t border-slate-100 pt-3 text-xs">
                <div>
                  <dt className="text-slate-500">الأوقات</dt>
                  <dd className="font-mono font-semibold text-slate-900 tabular-nums" dir="ltr">
                    {sh.startTime} – {sh.endTime}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">فترة السماح</dt>
                  <dd className="font-mono text-slate-800 tabular-nums">
                    دخول {sh.graceInMinutes}د · خروج {sh.graceOutMinutes}د
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">الاستراحة</dt>
                  <dd className="text-slate-800 tabular-nums">
                    {sh.breaks.length > 0 ? `${sh.breaks[0].durationMinutes} دقيقة` : 'بدون استراحة'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">تاريخ السريان</dt>
                  <dd className="font-mono text-slate-800 tabular-nums">{sh.effectiveFrom}</dd>
                </div>
              </dl>
            </div>

            {canEdit && (
              <div className="mt-4 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => openEditShift(sh)}
                  className="text-xs font-semibold text-brand-800 hover:underline"
                >
                  تعديل وإصدار نسخة جديدة (V{sh.version + 1})
                </button>
              </div>
            )}
          </div>
        ))}
      </section>

      {/* الجداول الأسبوعية والدورية */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-base font-semibold text-slate-900">جداول العمل المسندة (أسبوعية / دورية)</h2>
        </div>
        <div className="divide-y divide-slate-100">
          {schedules.map((ws) => (
            <div key={ws.id} className="space-y-2 px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">{ws.name}</p>
                  <p className="text-xs text-slate-500">
                    {ws.groupName || 'إسناد فردي'} · سريان: <span className="font-mono tabular-nums">{ws.effectiveFrom}</span> إلى <span className="font-mono tabular-nums">{ws.effectiveTo}</span>
                  </p>
                </div>
                <SemanticText tone={ws.isRotating ? 'brand' : 'neutral'} label={ws.isRotating ? 'جدول تناوب' : 'جدول ثابت'} />
              </div>
              <div className="flex flex-wrap gap-2 pt-1 text-xs">
                {ws.days.map((d) => (
                  <div
                    key={d.weekDay}
                    className={`rounded-md border px-2.5 py-1 ${
                      d.isWorkDay ? 'border-slate-200 bg-slate-50 text-slate-800' : 'border-dashed border-slate-200 text-slate-400'
                    }`}
                  >
                    {WEEKDAYS_AR[d.weekDay]}: {d.isWorkDay ? 'دوام' : 'راحة'}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* تقويم العطل الرسمية */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">تقويم العطل الرسمية</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {holidays.map((h) => (
            <div key={h.id} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
              <p className="text-sm font-medium text-slate-900">{h.name}</p>
              <p className="mt-1 font-mono text-xs text-slate-600 tabular-nums">{h.holidayDate}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {h.branchId ? branches.find((b) => b.id === h.branchId)?.name : 'عام لجميع الفروع'}
              </p>
            </div>
          ))}
        </div>

        {canEdit && (
          <form onSubmit={handleAddHoliday} className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">اسم العطلة</label>
              <input required value={holForm.name} onChange={(e) => setHolForm({ ...holForm, name: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">التاريخ</label>
              <input type="date" required value={holForm.holidayDate} onChange={(e) => setHolForm({ ...holForm, holidayDate: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm tabular-nums" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">النطاق</label>
              <select value={holForm.branchId} onChange={(e) => setHolForm({ ...holForm, branchId: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">
                <option value="">جميع الفروع</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <button type="submit" className="rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800">
              إضافة عطلة
            </button>
          </form>
        )}
      </section>

      {shiftModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveShift} className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">
                {editingId ? 'تعديل الوردية (إصدار سياسة جديدة)' : 'إنشاء وردية جديدة'}
              </h2>
              <button type="button" onClick={() => setShiftModal(false)} aria-label="إغلاق" className="p-1 text-slate-500"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">رمز الوردية *</label>
                <input required dir="ltr" disabled={Boolean(editingId)} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-sm disabled:bg-slate-100" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">نوع الوردية</label>
                <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as Shift['type'], crossesMidnight: e.target.value === 'Night' ? true : form.crossesMidnight })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                  <option value="Fixed">ثابتة</option>
                  <option value="Flexible">مرنة</option>
                  <option value="Night">ليلية (عابرة لمنتصف الليل)</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">اسم الوردية *</label>
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">وقت البداية *</label>
                <input type="time" required value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">وقت النهاية *</label>
                <input type="time" required value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">سماح الدخول (دقائق)</label>
                <input type="number" min={0} max={180} value={form.graceInMinutes} onChange={(e) => setForm({ ...form, graceInMinutes: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">مدة الاستراحة (دقائق)</label>
                <input type="number" min={0} max={180} value={form.breakMinutes} onChange={(e) => setForm({ ...form, breakMinutes: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums" />
              </div>
              <label className="sm:col-span-2 flex items-center gap-2 text-xs font-medium text-slate-800">
                <input type="checkbox" checked={form.crossesMidnight} onChange={(e) => setForm({ ...form, crossesMidnight: e.target.checked })} className="h-4 w-4 rounded border-slate-300" />
                وردية ليلية عابرة لمنتصف الليل (تُربط بتاريخ بداية الوردية)
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
              <button type="button" onClick={() => setShiftModal(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700">إلغاء</button>
              <button type="submit" className="rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800">حفظ الوردية</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
