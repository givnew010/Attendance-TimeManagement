import { useState, type FormEvent } from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ProblemAlert } from '../ui/AlertBanner';

const DEMO_ACCOUNTS = [
  { username: 'hr', role: 'مسؤول الموارد البشرية', name: 'نورة القحطاني', scope: 'جميع الفروع · الإقفال والتصحيح' },
  { username: 'admin', role: 'مدير النظام', name: 'م. فيصل الدوسري', scope: 'صلاحيات شاملة · الأجهزة والمستخدمون' },
  { username: 'supervisor', role: 'مشرف فرع/قسم', name: 'خالد العتيبي', scope: 'الرياض — تقنية المعلومات فقط' },
  { username: 'employee', role: 'موظف', name: 'عبدالرحمن السعيدي', scope: 'سجله الشخصي وتقديم الطلبات فقط' },
  { username: 'payroll', role: 'مسؤول الرواتب', name: 'فهد الشمري', scope: 'تقارير الفترات المقفلة والتصدير' },
  { username: 'auditor', role: 'مدقق', name: 'د. محمد العسيري', scope: 'قراءة التقارير وسجل التدقيق فقط' },
];

export function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState('hr');
  const [password, setPassword] = useState('Madar@2026');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(username, password);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-12" dir="rtl">
      {/* لوحة التعريف المؤسسي */}
      <div className="flex flex-col justify-between bg-slate-900 p-8 text-white lg:col-span-5 lg:p-12">
        <div>
          <span className="text-xl font-bold tracking-tight text-white">مدار الدوام</span>
          <h1 className="mt-10 text-3xl font-bold leading-snug text-white lg:text-4xl" style={{ textWrap: 'balance' }}>
            نظام إدارة الحضور والانصراف والدوام
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-300">
            منصة مؤسسية متكاملة لربط أجهزة البصمة، احتساب الورديات الثابتة والمرنة والليلية، معالجة الاستثناءات، واعتماد وإقفال فترات الرواتب مع سجل تدقيق غير قابل للتعديل.
          </p>
        </div>

        <div className="mt-10 space-y-3 border-t border-slate-800 pt-6 text-xs text-slate-300">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 text-cyan-400 shrink-0" aria-hidden="true" />
            <span>تخزين طوابع UTC وعرض بالتوقيت المحلي لكل فرع</span>
          </div>
          <p className="text-slate-400">
            حماية الفترات المقفلة (409 Conflict) · منع تكرار الحركات (SHA-256) · عزل النطاق التنظيمي على مستوى الخادم
          </p>
        </div>
      </div>

      {/* نموذج تسجيل الدخول */}
      <div className="flex items-center justify-center p-6 sm:p-10 lg:col-span-7">
        <div className="w-full max-w-lg space-y-8">
          <div className="space-y-1.5">
            <h2 className="text-2xl font-bold text-slate-900">تسجيل الدخول</h2>
            <p className="text-sm text-slate-600">
              أدخل بيانات حسابك للوصول إلى الشاشات المصرح بها وفق دورك ونطاقك التنظيمي.
            </p>
          </div>

          <ProblemAlert error={error} onDismiss={() => setError(null)} />

          <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
            <div className="space-y-1.5">
              <label htmlFor="login-username" className="block text-sm font-medium text-slate-800">
                اسم المستخدم
              </label>
              <input
                id="login-username"
                type="text"
                autoComplete="username"
                required
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-left text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="login-password" className="block text-sm font-medium text-slate-800">
                كلمة المرور
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-left text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-800 disabled:opacity-50"
            >
              <span>{submitting ? 'جارٍ التحقق...' : 'دخول إلى النظام'}</span>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>

          {/* اختيار سريع لتجربة الأدوار الستة والتحقق من RBAC + Data Scoping */}
          <div className="space-y-3">
            <p className="text-xs font-semibold text-slate-600">
              حسابات تجريبية للتحقق من صلاحيات الأدوار والنطاق التنظيمي (كلمة المرور: <span className="font-mono" dir="ltr">Madar@2026</span>):
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {DEMO_ACCOUNTS.map((acc) => {
                const selected = username === acc.username;
                return (
                  <button
                    key={acc.username}
                    type="button"
                    onClick={() => {
                      setUsername(acc.username);
                      setPassword('Madar@2026');
                      setError(null);
                    }}
                    className={`rounded-lg border px-3.5 py-2.5 text-right transition-colors ${
                      selected
                        ? 'border-brand-700 bg-brand-50 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">{acc.role}</span>
                      <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                        {acc.username}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 truncate">{acc.scope}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
