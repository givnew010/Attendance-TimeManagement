import { useEffect, useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import type {
  AuditLogEntry,
  Branch,
  PaginatedResult,
  UserProfile,
  UserRole,
} from '../../shared/types';
import { ROLE_LABELS_AR } from '../../shared/types';
import { apiFetch } from '../../services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { AlertBanner, ProblemAlert } from '../ui/AlertBanner';
import { DataTable, type TableColumn } from '../ui/DataTable';
import { SemanticText } from '../ui/StatusText';

export function AdminPage() {
  const { hasRole } = useAuth();
  const isAdmin = hasRole('Admin');

  const [tab, setTab] = useState<'audit' | 'users'>('audit');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [entityFilter, setEntityFilter] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [page, setPage] = useState(1);

  const [auditData, setAuditData] = useState<PaginatedResult<AuditLogEntry>>({
    items: [],
    page: 1,
    pageSize: 10,
    totalCount: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [newUser, setNewUser] = useState({
    username: '',
    fullName: '',
    email: '',
    password: '',
    role: 'Supervisor' as UserRole,
    branchIds: ['br-ryd'],
  });

  const loadAudit = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '10' });
      if (entityFilter) params.set('entityName', entityFilter);
      if (actorFilter.trim()) params.set('actorName', actorFilter.trim());
      if (fromDate) params.set('fromDate', fromDate);
      setAuditData(await apiFetch<PaginatedResult<AuditLogEntry>>(`/api/v1/audit-logs?${params.toString()}`));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  const loadUsers = async () => {
    try {
      const [uRes, orgRes] = await Promise.all([
        apiFetch<UserProfile[]>('/api/v1/admin/users'),
        apiFetch<{ branches: Branch[] }>('/api/v1/org'),
      ]);
      setUsers(uRes);
      setBranches(orgRes.branches);
    } catch (err) {
      setError(err);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  useEffect(() => {
    loadAudit();
  }, [page, entityFilter, actorFilter, fromDate]);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/v1/admin/users', {
        method: 'POST',
        body: JSON.stringify(newUser),
      });
      setCreateUserOpen(false);
      setNewUser({ username: '', fullName: '', email: '', password: '', role: 'Supervisor', branchIds: ['br-ryd'] });
      setSuccess('تم إنشاء حساب المستخدم وتجزئة كلمة المرور بـ scrypt وربطه بالنطاق التنظيمي.');
      loadUsers();
      loadAudit();
    } catch (err) {
      setError(err);
    }
  };

  const auditColumns: TableColumn<AuditLogEntry>[] = [
    {
      key: 'time',
      header: 'التوقيت (UTC)',
      render: (l) => (
        <span className="font-mono text-xs text-slate-600 tabular-nums" dir="ltr">
          {l.createdAtUtc.replace('T', ' ').slice(0, 19)}
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'المنفذ',
      render: (l) => (
        <div className="text-xs">
          <p className="font-medium text-slate-900">{l.actorName}</p>
          <p className="text-slate-500">{ROLE_LABELS_AR[l.actorRole]}</p>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'الإجراء / الكيان',
      render: (l) => (
        <div className="text-xs">
          <p className="font-mono font-semibold text-slate-900">{l.action}</p>
          <p className="text-slate-500">{l.entityName} ({l.entityId})</p>
        </div>
      ),
    },
    {
      key: 'reason',
      header: 'السبب الموثق',
      render: (l) => <p className="max-w-sm text-xs text-slate-700 leading-relaxed">{l.reason}</p>,
    },
    {
      key: 'diff',
      header: 'مقارنة القيم',
      align: 'center',
      render: (l) => (
        <button
          type="button"
          onClick={() => setSelectedLog(l)}
          className="text-xs font-semibold text-brand-800 hover:underline whitespace-nowrap"
        >
          قبل / بعد
        </button>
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
            onClick={() => setTab('audit')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'audit' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            سجل التدقيق (AuditLog)
          </button>
          <button
            type="button"
            onClick={() => setTab('users')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'users' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            المستخدمون والأدوار والنطاقات
          </button>
        </div>

        {tab === 'users' && isAdmin && (
          <button
            type="button"
            onClick={() => setCreateUserOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-900 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            إضافة مستخدم
          </button>
        )}
      </div>

      {tab === 'audit' ? (
        <DataTable
          columns={auditColumns}
          rows={auditData.items}
          rowKey={(l) => l.id}
          loading={loading}
          page={auditData.page}
          totalPages={auditData.totalPages}
          totalCount={auditData.totalCount}
          onPageChange={setPage}
          searchValue={actorFilter}
          onSearchChange={(v) => { setActorFilter(v); setPage(1); }}
          searchPlaceholder="بحث باسم المنفذ..."
          filters={
            <>
              <select aria-label="الكيان" value={entityFilter} onChange={(e) => { setEntityFilter(e.target.value); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                <option value="">كل الكيانات</option>
                <option value="Employee">Employee</option>
                <option value="AttendanceDay">AttendanceDay</option>
                <option value="AttendanceException">AttendanceException</option>
                <option value="AttendancePeriod">AttendancePeriod</option>
                <option value="Shift">Shift</option>
                <option value="EmployeeRequest">EmployeeRequest</option>
                <option value="AttendanceDevice">AttendanceDevice</option>
                <option value="User">User</option>
              </select>
              <input type="date" aria-label="من تاريخ" value={fromDate} onChange={(e) => { setFromDate(e.target.value); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums" />
            </>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3 text-right">المستخدم</th>
                  <th className="px-4 py-3 text-right">الدور</th>
                  <th className="px-4 py-3 text-right">نطاق الفروع المصرح بها</th>
                  <th className="px-4 py-3 text-center">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{u.fullName}</p>
                      <p className="font-mono text-xs text-slate-500" dir="ltr">{u.username} · {u.email}</p>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-800">{u.roleLabelAr}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {u.branchIds.length === 0
                        ? 'جميع الفروع'
                        : u.branchIds.map((bid) => branches.find((b) => b.id === bid)?.name || bid).join(' · ')}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <SemanticText tone={u.isLocked ? 'danger' : 'success'} label={u.isLocked ? 'مقفل مؤقتاً' : 'نشط'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* نافذة مقارنة القيم قبل / بعد بصيغة مقروءة */}
      {selectedLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-3xl rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">تفاصيل سجل التدقيق — مقارنة القيم</h2>
                <p className="text-xs text-slate-500">
                  {selectedLog.action} · {selectedLog.entityName} ({selectedLog.entityId}) · IP: <span className="font-mono" dir="ltr">{selectedLog.ipAddress}</span>
                </p>
              </div>
              <button type="button" onClick={() => setSelectedLog(null)} aria-label="إغلاق" className="p-1 text-slate-500"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-4 p-5">
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <span className="font-semibold">السبب:</span> {selectedLog.reason}
              </p>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <h3 className="text-xs font-bold text-slate-700">القيمة السابقة (BeforeJson)</h3>
                  <pre dir="ltr" className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-200">
                    {selectedLog.beforeJson || 'null (سجل جديد)'}
                  </pre>
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-xs font-bold text-brand-900">القيمة الجديدة (AfterJson)</h3>
                  <pre dir="ltr" className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-emerald-300">
                    {selectedLog.afterJson || 'null'}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {createUserOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreateUser} className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">إنشاء مستخدم جديد</h2>
              <button type="button" onClick={() => setCreateUserOpen(false)} aria-label="إغلاق" className="p-1 text-slate-500"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3 p-5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">اسم المستخدم *</label>
                <input required dir="ltr" value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">الاسم الكامل *</label>
                <input required value={newUser.fullName} onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">البريد الإلكتروني</label>
                <input type="email" dir="ltr" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">كلمة المرور (8 أحرف فأكثر) *</label>
                <input required minLength={8} type="password" dir="ltr" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">الدور</label>
                <select value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value as UserRole })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                  {Object.entries(ROLE_LABELS_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
              <button type="button" onClick={() => setCreateUserOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700">إلغاء</button>
              <button type="submit" className="rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800">إنشاء الحساب</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
