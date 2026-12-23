import { useEffect, useState, type FormEvent } from 'react';
import { Plus, RefreshCw, X } from 'lucide-react';
import type { AttendanceDevice, Branch, IntegrationJob } from '../../shared/types';
import { apiFetch } from '../../services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { AlertBanner, ProblemAlert } from '../ui/AlertBanner';
import { SemanticText } from '../ui/StatusText';

export function DevicesPage() {
  const { hasRole } = useAuth();
  const isAdmin = hasRole('Admin');
  const canSync = hasRole('Admin', 'HR');

  const [devices, setDevices] = useState<AttendanceDevice[]>([]);
  const [jobs, setJobs] = useState<IntegrationJob[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const [newDev, setNewDev] = useState({
    deviceCode: '',
    name: '',
    model: 'ZKTeco SpeedFace V5L',
    serialNo: '',
    branchId: 'br-ryd',
    location: '',
    ipAddress: '',
    connectionType: 'PushApi',
  });

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [devRes, orgRes] = await Promise.all([
        apiFetch<{ devices: AttendanceDevice[]; jobs: IntegrationJob[] }>('/api/v1/devices'),
        apiFetch<{ branches: Branch[] }>('/api/v1/org'),
      ]);
      setDevices(devRes.devices);
      setJobs(devRes.jobs);
      setBranches(orgRes.branches);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleManualSync = async (dev: AttendanceDevice, forceReconnect = false) => {
    setSyncingId(dev.id);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ device: AttendanceDevice; job: IntegrationJob }>(`/api/v1/devices/${dev.id}/sync`, {
        method: 'POST',
        body: JSON.stringify({ forceReconnect }),
      });
      setSuccess(
        res.job.status === 'Succeeded'
          ? `اكتملت مزامنة ${dev.name}: استيراد ${res.job.importedCount} حركة (تجاهل ${res.job.duplicateCount} مكرر).`
          : `تم عزل خطأ الاتصال بالجهاز ${dev.name} وجدولة إعادة المحاولة التلقائية.`,
      );
      loadData();
    } catch (err) {
      setError(err);
    } finally {
      setSyncingId(null);
    }
  };

  const handleAddDevice = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch<AttendanceDevice>('/api/v1/devices', {
        method: 'POST',
        body: JSON.stringify(newDev),
      });
      setAddOpen(false);
      setNewDev({
        deviceCode: '',
        name: '',
        model: 'ZKTeco SpeedFace V5L',
        serialNo: '',
        branchId: 'br-ryd',
        location: '',
        ipAddress: '',
        connectionType: 'PushApi',
      });
      setSuccess('تم تسجيل الجهاز بنجاح وتشفير إعدادات الاتصال داخل الخادم.');
      loadData();
    } catch (err) {
      setError(err);
    }
  };

  const branchName = (id: string) => branches.find((b) => b.id === id)?.name || id;

  return (
    <div className="space-y-6">
      <ProblemAlert error={error} onDismiss={() => setError(null)} />
      {success && <AlertBanner variant="success" message={success} onDismiss={() => setSuccess(null)} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          مراقبة حالة اتصال أجهزة البصمة، انحراف الساعة (<span className="font-mono">ClockDriftSeconds</span>)، ومهام المزامنة المعزولة.
        </p>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            تسجيل جهاز جديد
          </button>
        )}
      </div>

      {/* جدول الأجهزة */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-base font-semibold text-slate-900">قائمة أجهزة الحضور المسجلة</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3 text-right">الجهاز</th>
                <th className="px-4 py-3 text-right">الفرع والمنطقة الزمنية</th>
                <th className="px-4 py-3 text-right">الربط / IP</th>
                <th className="px-4 py-3 text-center">الحالة</th>
                <th className="px-4 py-3 text-center">الانحراف الزمني</th>
                <th className="px-4 py-3 text-center">الحركات المستلمة</th>
                <th className="px-4 py-3 text-center">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">جارٍ تحميل الأجهزة...</td></tr>
              ) : devices.map((dev) => (
                <tr key={dev.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{dev.name}</p>
                    <p className="font-mono text-xs text-slate-500">{dev.deviceCode} · {dev.model}</p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <p className="text-slate-800">{branchName(dev.branchId)}</p>
                    <p className="font-mono text-slate-500" dir="ltr">{dev.timeZoneId}</p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <p className="text-slate-800">{dev.connectionType}</p>
                    <p className="font-mono text-slate-500 tabular-nums" dir="ltr">{dev.ipAddress}</p>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <SemanticText
                      tone={dev.status === 'Online' ? 'success' : 'danger'}
                      label={dev.status === 'Online' ? 'متصل' : 'غير متصل'}
                    />
                  </td>
                  <td className="px-4 py-3 text-center font-mono text-xs tabular-nums">
                    <span className={Math.abs(dev.clockDriftSeconds) > 15 ? 'font-semibold text-amber-700' : 'text-slate-700'}>
                      {dev.clockDriftSeconds}s
                    </span>
                  </td>
                  <td className="px-4 py-3 text-center font-mono text-xs tabular-nums text-slate-800">
                    {dev.receivedPunchesCount.toLocaleString('en-US')}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {canSync && (
                      <div className="flex items-center justify-center gap-2">
                        <button
                          type="button"
                          disabled={syncingId === dev.id}
                          onClick={() => handleManualSync(dev, false)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${syncingId === dev.id ? 'animate-spin' : ''}`} aria-hidden="true" />
                          مزامنة فورية
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* سجل مهام المزامنة IntegrationJob */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-base font-semibold text-slate-900">سجل مهام المزامنة والأخطاء (IntegrationJob)</h2>
          <p className="text-xs text-slate-500">تُطبّق سياسة إعادة المحاولة المتدرجة (1د · 5د · 15د) مع عزل الأخطاء الدائمة</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-600">
                <th className="px-4 py-2.5 text-right">معرّف التتبع</th>
                <th className="px-4 py-2.5 text-right">الجهاز</th>
                <th className="px-4 py-2.5 text-center">الحالة</th>
                <th className="px-4 py-2.5 text-center">المحاولة</th>
                <th className="px-4 py-2.5 text-center">مستورد / مكرر</th>
                <th className="px-4 py-2.5 text-right">تفاصيل الخطأ أو الملاحظات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {jobs.map((job) => (
                <tr key={job.id}>
                  <td className="px-4 py-2.5 font-mono text-slate-500" dir="ltr">{job.traceId}</td>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{job.deviceName || job.deviceId}</td>
                  <td className="px-4 py-2.5 text-center">
                    <SemanticText
                      tone={job.status === 'Succeeded' ? 'success' : job.status === 'Retrying' ? 'warning' : 'danger'}
                      label={job.status === 'Succeeded' ? 'ناجح' : job.status === 'Retrying' ? 'إعادة محاولة' : 'فشل دائم'}
                    />
                  </td>
                  <td className="px-4 py-2.5 text-center font-mono tabular-nums">{job.attempt}/{job.maxAttempts}</td>
                  <td className="px-4 py-2.5 text-center font-mono tabular-nums">
                    {job.importedCount} / {job.duplicateCount}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{job.errorDetails || 'اكتملت المزامنة بنجاح دون أخطاء.'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleAddDevice} className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">تسجيل جهاز حضور جديد</h2>
              <button type="button" onClick={() => setAddOpen(false)} aria-label="إغلاق" className="p-1 text-slate-500"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">رمز الجهاز *</label>
                <input required dir="ltr" placeholder="DEV-RYD-03" value={newDev.deviceCode} onChange={(e) => setNewDev({ ...newDev, deviceCode: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">اسم الجهاز *</label>
                <input required value={newDev.name} onChange={(e) => setNewDev({ ...newDev, name: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">الرقم التسلسلي *</label>
                <input required dir="ltr" value={newDev.serialNo} onChange={(e) => setNewDev({ ...newDev, serialNo: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">عنوان IP *</label>
                <input required dir="ltr" placeholder="10.10.1.50" value={newDev.ipAddress} onChange={(e) => setNewDev({ ...newDev, ipAddress: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">الفرع *</label>
                <select value={newDev.branchId} onChange={(e) => setNewDev({ ...newDev, branchId: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">آلية الاتصال</label>
                <select value={newDev.connectionType} onChange={(e) => setNewDev({ ...newDev, connectionType: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                  <option value="PushApi">Push API</option>
                  <option value="PullSdk">Pull SDK</option>
                  <option value="Middleware">خدمة وسيطة</option>
                  <option value="FileImport">استيراد ملفات</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">الموقع الفعلي</label>
                <input value={newDev.location} onChange={(e) => setNewDev({ ...newDev, location: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
              <button type="button" onClick={() => setAddOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700">إلغاء</button>
              <button type="submit" className="rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800">حفظ الجهاز</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
