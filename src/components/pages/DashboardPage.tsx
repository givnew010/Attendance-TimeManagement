import { useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import type { Branch, DashboardSummary, Department } from '../../shared/types';
import { EXCEPTION_TYPE_AR } from '../../shared/types';
import { apiFetch } from '../../services/apiClient';
import { useAuth } from '../../context/AuthContext';
import type { RouteId } from '../../navigation';
import { ProblemAlert } from '../ui/AlertBanner';
import { SemanticText } from '../ui/StatusText';

interface DashboardPageProps {
  onNavigate: (route: RouteId) => void;
}

export function DashboardPage({ onNavigate }: DashboardPageProps) {
  const { hasRole } = useAuth();
  const [workDate, setWorkDate] = useState('2026-12-21');
  const [branchId, setBranchId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const loadOrg = async () => {
    try {
      const org = await apiFetch<{ branches: Branch[]; departments: Department[] }>('/api/v1/org');
      setBranches(org.branches);
      setDepartments(org.departments);
    } catch {
      // handled silently on secondary filter metadata
    }
  };

  const loadSummary = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ workDate });
      if (branchId) params.set('branchId', branchId);
      if (departmentId) params.set('departmentId', departmentId);
      const res = await apiFetch<DashboardSummary>(`/api/v1/dashboard?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrg();
  }, []);

  useEffect(() => {
    loadSummary();
  }, [workDate, branchId, departmentId]);

  const filteredDepartments = branchId
    ? departments.filter((d) => d.branchId === branchId)
    : departments;

  const canSeeExceptions = hasRole('Admin', 'HR', 'Supervisor', 'Auditor');
  const canSeeDevices = hasRole('Admin', 'HR', 'Auditor');

  return (
    <div className="space-y-6">
      <ProblemAlert error={error} onDismiss={() => setError(null)} />

      {/* شريط التصفية حسب التاريخ والفرع والقسم */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <span>تاريخ اليوم</span>
            <input
              type="date"
              value={workDate}
              onChange={(e) => setWorkDate(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 tabular-nums outline-none focus:border-brand-700"
            />
          </label>
          <select
            aria-label="تصفية حسب الفرع"
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setDepartmentId('');
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-brand-700"
          >
            <option value="">جميع الفروع المصرح بها</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <select
            aria-label="تصفية حسب القسم"
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-brand-700"
          >
            <option value="">جميع الأقسام</option>
            {filteredDepartments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={loadSummary}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          تحديث المؤشرات
        </button>
      </div>

      {/* شبكة مؤشرات اليوم الرئيسية (60-30-10 بدون صناديق مزدحمة) */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'المتوقع حضورهم', value: data?.expectedCount ?? 0, tone: 'text-slate-900', onClick: () => onNavigate('attendance') },
          { label: 'الحاضرون', value: data?.presentCount ?? 0, tone: 'text-emerald-700', onClick: () => onNavigate('attendance') },
          { label: 'المتأخرون', value: data?.lateCount ?? 0, tone: 'text-amber-700', onClick: () => onNavigate('attendance') },
          { label: 'الغائبون', value: data?.absentCount ?? 0, tone: 'text-red-700', onClick: () => onNavigate('attendance') },
          { label: 'إجازات ومأموريات', value: (data?.onLeaveCount ?? 0) + (data?.missionCount ?? 0), tone: 'text-brand-800', onClick: () => hasRole('Admin', 'HR', 'Supervisor', 'Employee', 'Auditor') && onNavigate('requests') },
          { label: 'استثناءات معلقة', value: data?.openExceptionsCount ?? 0, tone: 'text-red-700', onClick: () => canSeeExceptions && onNavigate('exceptions') },
        ].map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={kpi.onClick}
            className="flex flex-col items-start rounded-xl border border-slate-200 bg-white p-4 text-right transition-colors hover:border-brand-700/50 hover:bg-slate-50/70"
          >
            <span className="text-xs font-medium text-slate-500">{kpi.label}</span>
            <span className={`mt-2 font-mono text-2xl font-bold tabular-nums ${kpi.tone}`}>
              {loading ? '—' : kpi.value}
            </span>
          </button>
        ))}
      </section>

      {/* شريط التنبيهات الفورية القابلة للنقر */}
      {(data?.offlineDevicesCount ?? 0) > 0 || (data?.openExceptionsCount ?? 0) > 0 ? (
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">الاستثناءات المفتوحة التي تتطلب مراجعة</h2>
                <p className="text-xs text-slate-500">
                  انقر للانتقال مباشرة إلى مركز الاستثناءات والتصحيح اليدوي
                </p>
              </div>
              {canSeeExceptions && (
                <button
                  type="button"
                  onClick={() => onNavigate('exceptions')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-800 hover:underline whitespace-nowrap"
                >
                  عرض الكل
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {data && data.recentExceptions.length > 0 ? (
              <ul className="divide-y divide-slate-100">
                {data.recentExceptions.map((ex) => (
                  <li key={ex.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">
                        {ex.employeeName} <span className="font-mono text-xs text-slate-500 tabular-nums">({ex.employeeNo})</span>
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600 line-clamp-2">{ex.description}</p>
                    </div>
                    <div className="shrink-0 text-left">
                      <SemanticText tone="danger" label={EXCEPTION_TYPE_AR[ex.exceptionType]} />
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">{ex.workDate}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-8 text-center text-sm text-slate-500">لا توجد استثناءات مفتوحة ضمن النطاق الحالي.</p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">تنبيهات الأجهزة والمزامنة</h2>
                <p className="text-xs text-slate-500">
                  الأجهزة غير المتصلة أو التي سجلت انحرافاً زمنياً
                </p>
              </div>
              {canSeeDevices && (
                <button
                  type="button"
                  onClick={() => onNavigate('devices')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-800 hover:underline whitespace-nowrap"
                >
                  إدارة الأجهزة
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {data && data.offlineDevices.length > 0 ? (
              <ul className="divide-y divide-slate-100">
                {data.offlineDevices.map((dev) => (
                  <li key={dev.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <div>
                      <p className="font-medium text-slate-900">
                        {dev.name} <span className="font-mono text-xs text-slate-500">({dev.deviceCode})</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {dev.location} · انحراف الساعة: <span className="font-mono tabular-nums">{dev.clockDriftSeconds}s</span>
                      </p>
                    </div>
                    <SemanticText tone="danger" label="غير متصل" />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-8 text-center text-sm text-slate-500">جميع الأجهزة ضمن النطاق متصلة وتعمل بصورة طبيعية.</p>
            )}
          </div>
        </section>
      ) : null}

      {/* جدول مؤشرات الفروع */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">توزيع الحضور حسب الفروع</h2>
          <p className="text-xs text-slate-500">ملخص يوم {workDate} محسوب مباشرة من نتائج محرك الدوام</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="px-5 py-3 text-right">الفرع</th>
                <th className="px-5 py-3 text-center">المتوقع</th>
                <th className="px-5 py-3 text-center">الحاضرون</th>
                <th className="px-5 py-3 text-center">المتأخرون</th>
                <th className="px-5 py-3 text-center">الغائبون</th>
                <th className="px-5 py-3 text-center">الإجازات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.branchBreakdown ?? []).map((br) => (
                <tr key={br.branchId} className="hover:bg-slate-50/60">
                  <td className="px-5 py-3 font-medium text-slate-900">{br.branchName}</td>
                  <td className="px-5 py-3 text-center font-mono tabular-nums text-slate-700">{br.expected}</td>
                  <td className="px-5 py-3 text-center font-mono tabular-nums text-emerald-700">{br.present}</td>
                  <td className="px-5 py-3 text-center font-mono tabular-nums text-amber-700">{br.late}</td>
                  <td className="px-5 py-3 text-center font-mono tabular-nums text-red-700">{br.absent}</td>
                  <td className="px-5 py-3 text-center font-mono tabular-nums text-brand-800">{br.onLeave}</td>
                </tr>
              ))}
              {!loading && (data?.branchBreakdown ?? []).length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-sm text-slate-500">
                    لا توجد بيانات فروع ضمن نطاق الصلاحية الحالي.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
