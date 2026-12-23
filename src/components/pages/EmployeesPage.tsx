import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRightLeft, Plus, Upload, X } from 'lucide-react';
import type {
  AttendanceDevice,
  Branch,
  Company,
  Department,
  Employee,
  ImportEmployeesResponse,
  PaginatedResult,
} from '../../shared/types';
import { EMPLOYEE_STATUS_AR } from '../../shared/types';
import { apiFetch, exportRowsToCsv } from '../../services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { AlertBanner, ProblemAlert } from '../ui/AlertBanner';
import { DataTable, type TableColumn } from '../ui/DataTable';
import { ReasonDialog } from '../ui/ReasonDialog';
import { SemanticText } from '../ui/StatusText';

type SubTab = 'employees' | 'org' | 'import';

const SAMPLE_CSV = `employeeNo,fullName,branchCode,departmentCode,deviceUserCode,hireDate
1051,سالم بن محفوظ,RYD-HQ,IT-01,1051,2026-12-22
1001,اسم مكرر لاختبار الفحص,RYD-HQ,HR-01,1099,2026-12-22
1052,هند العتيبي,BAD-BR,FIN-01,1052,2026-12-22
1053,زياد الحربي,JED-OPS,OPS-01,1053,2026-12-25`;

export function EmployeesPage() {
  const { hasRole } = useAuth();
  const canEdit = hasRole('Admin', 'HR');

  const [tab, setTab] = useState<SubTab>('employees');
  const [companies, setCompanies] = useState<Company[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [devices, setDevices] = useState<AttendanceDevice[]>([]);

  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedResult<Employee>>({
    items: [],
    page: 1,
    pageSize: 8,
    totalCount: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Selected employee drawer
  const [selectedEmp, setSelectedEmp] = useState<Employee | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferBranch, setTransferBranch] = useState('');
  const [transferDept, setTransferDept] = useState('');
  const [transferDate, setTransferDate] = useState('2026-12-25');

  // Create employee modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newEmp, setNewEmp] = useState({
    employeeNo: '',
    fullName: '',
    email: '',
    phone: '',
    jobTitle: '',
    branchId: 'br-ryd',
    departmentId: 'dep-it',
    hireDate: '2026-12-22',
    deviceId: 'dev-ryd-1',
    deviceUserCode: '',
  });

  // Device identity quick link
  const [linkDeviceId, setLinkDeviceId] = useState('dev-ryd-1');
  const [linkUserCode, setLinkUserCode] = useState('');

  // Import wizard (Dry-Run -> Commit)
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [importResult, setImportResult] = useState<ImportEmployeesResponse | null>(null);
  const [importBusy, setImportBusy] = useState(false);

  const loadMeta = async () => {
    try {
      const org = await apiFetch<{ companies: Company[]; branches: Branch[]; departments: Department[] }>('/api/v1/org');
      setCompanies(org.companies);
      setBranches(org.branches);
      setDepartments(org.departments);
      if (hasRole('Admin', 'HR', 'Auditor')) {
        const devRes = await apiFetch<{ devices: AttendanceDevice[] }>('/api/v1/devices');
        setDevices(devRes.devices);
      }
    } catch {
      // silent
    }
  };

  const loadEmployees = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '8' });
      if (search.trim()) params.set('search', search.trim());
      if (branchFilter) params.set('branchId', branchFilter);
      if (statusFilter) params.set('status', statusFilter);
      const res = await apiFetch<PaginatedResult<Employee>>(`/api/v1/employees?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMeta();
  }, []);

  useEffect(() => {
    loadEmployees();
  }, [page, search, branchFilter, statusFilter]);

  const branchName = (id: string) => branches.find((b) => b.id === id)?.name || id;
  const deptName = (id: string) => departments.find((d) => d.id === id)?.name || id;

  const handleCreateEmployee = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch<Employee>('/api/v1/employees', {
        method: 'POST',
        body: JSON.stringify(newEmp),
      });
      setCreateOpen(false);
      setNewEmp({
        employeeNo: '',
        fullName: '',
        email: '',
        phone: '',
        jobTitle: '',
        branchId: 'br-ryd',
        departmentId: 'dep-it',
        hireDate: '2026-12-22',
        deviceId: 'dev-ryd-1',
        deviceUserCode: '',
      });
      setSuccess('تمت إضافة ملف الموظف بنجاح وربط معرّف الجهاز.');
      loadEmployees();
    } catch (err) {
      setError(err);
    }
  };

  const handleTransfer = async (reason: string) => {
    if (!selectedEmp) return;
    setError(null);
    setSuccess(null);
    try {
      const updated = await apiFetch<Employee>(`/api/v1/employees/${selectedEmp.id}/transfer`, {
        method: 'POST',
        body: JSON.stringify({
          toBranchId: transferBranch || selectedEmp.branchId,
          toDepartmentId: transferDept || selectedEmp.departmentId,
          effectiveFrom: transferDate,
          reason,
        }),
      });
      setTransferOpen(false);
      setSelectedEmp(updated);
      setSuccess(`تم نقل الموظف ${updated.fullName} وحفظ تاريخ السريان في سجل التنقلات.`);
      loadEmployees();
    } catch (err) {
      setError(err);
    }
  };

  const handleLinkDevice = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedEmp) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/employees/${selectedEmp.id}/device-identities`, {
        method: 'POST',
        body: JSON.stringify({ deviceId: linkDeviceId, deviceUserCode: linkUserCode }),
      });
      const fresh = await apiFetch<Employee>(`/api/v1/employees/${selectedEmp.id}`);
      setSelectedEmp(fresh);
      setLinkUserCode('');
      setSuccess('تم ربط معرّف البصمة بالجهاز بنجاح.');
      loadEmployees();
    } catch (err) {
      setError(err);
    }
  };

  const runImport = async (dryRun: boolean) => {
    setImportBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<ImportEmployeesResponse>('/api/v1/employees/import', {
        method: 'POST',
        body: JSON.stringify({ dryRun, csvText }),
      });
      setImportResult(res);
      if (!dryRun && res.committedCount > 0) {
        setSuccess(`تم اعتماد واستيراد ${res.committedCount} موظف بنجاح إلى النظام.`);
        loadEmployees();
      }
    } catch (err) {
      setError(err);
    } finally {
      setImportBusy(false);
    }
  };

  const columns: TableColumn<Employee>[] = [
    {
      key: 'employeeNo',
      header: 'الرقم الوظيفي',
      render: (e) => <span className="font-mono text-xs font-semibold tabular-nums text-slate-800">{e.employeeNo}</span>,
    },
    {
      key: 'fullName',
      header: 'الاسم والمسمى',
      render: (e) => (
        <div>
          <p className="font-medium text-slate-900">{e.fullName}</p>
          <p className="text-xs text-slate-500">{e.jobTitle}</p>
        </div>
      ),
    },
    {
      key: 'org',
      header: 'الفرع / القسم',
      render: (e) => (
        <div className="text-xs">
          <p className="text-slate-800">{branchName(e.branchId)}</p>
          <p className="text-slate-500">{deptName(e.departmentId)}</p>
        </div>
      ),
    },
    {
      key: 'devices',
      header: 'معرّفات الأجهزة',
      render: (e) => (
        <span className="font-mono text-xs text-slate-700 tabular-nums">
          {e.deviceIdentities.length > 0
            ? e.deviceIdentities.map((d) => `${d.deviceCode || 'جهاز'}:${d.deviceUserCode}`).join(' · ')
            : 'غير مرتبط'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (e) => (
        <SemanticText
          tone={e.status === 'Active' ? 'success' : e.status === 'Suspended' ? 'warning' : 'danger'}
          label={EMPLOYEE_STATUS_AR[e.status]}
        />
      ),
    },
    {
      key: 'actions',
      header: 'إجراء',
      align: 'center',
      render: (e) => (
        <button
          type="button"
          onClick={() => {
            setSelectedEmp(e);
            setTransferBranch(e.branchId);
            setTransferDept(e.departmentId);
          }}
          className="text-xs font-semibold text-brand-800 hover:underline whitespace-nowrap"
        >
          عرض الملف
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <ProblemAlert error={error} onDismiss={() => setError(null)} />
      {success && <AlertBanner variant="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* شريط التبويبات */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          {[
            { id: 'employees' as SubTab, label: 'دليل الموظفين' },
            { id: 'org' as SubTab, label: 'الهيكل التنظيمي (الشركات/الفروع/الأقسام)' },
            ...(canEdit ? [{ id: 'import' as SubTab, label: 'معالج الاستيراد (Dry-Run)' }] : []),
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {canEdit && tab === 'employees' && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            إضافة موظف
          </button>
        )}
      </div>

      {tab === 'employees' && (
        <DataTable
          columns={columns}
          rows={data.items}
          rowKey={(e) => e.id}
          loading={loading}
          page={data.page}
          totalPages={data.totalPages}
          totalCount={data.totalCount}
          onPageChange={setPage}
          searchValue={search}
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          searchPlaceholder="بحث بالاسم أو الرقم الوظيفي..."
          filters={
            <>
              <select
                aria-label="تصفية حسب الفرع"
                value={branchFilter}
                onChange={(e) => {
                  setBranchFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-800 outline-none focus:border-brand-700"
              >
                <option value="">كل الفروع</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
              <select
                aria-label="تصفية حسب الحالة"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-800 outline-none focus:border-brand-700"
              >
                <option value="">كل الحالات</option>
                <option value="Active">نشط</option>
                <option value="Suspended">موقوف مؤقتاً</option>
                <option value="Resigned">مستقيل</option>
                <option value="Terminated">منتهي الخدمة</option>
              </select>
            </>
          }
          onExport={() =>
            exportRowsToCsv(
              'employees.csv',
              ['الرقم الوظيفي', 'الاسم', 'المسمى', 'الفرع', 'القسم', 'الحالة'],
              data.items.map((e) => [e.employeeNo, e.fullName, e.jobTitle, branchName(e.branchId), deptName(e.departmentId), EMPLOYEE_STATUS_AR[e.status]]),
            )
          }
        />
      )}

      {tab === 'org' && (
        <div className="space-y-4">
          {companies.map((c) => (
            <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">{c.name}</h2>
                  <p className="font-mono text-xs text-slate-500">رمز الكيان: {c.code}</p>
                </div>
                <SemanticText tone="success" label="كيان نشط" />
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
                {branches
                  .filter((b) => b.companyId === c.id)
                  .map((b) => {
                    const brDepts = departments.filter((d) => d.branchId === b.id);
                    const rootDepts = brDepts.filter((d) => !d.parentId);
                    return (
                      <div key={b.id} className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 space-y-3">
                        <div>
                          <p className="font-semibold text-slate-900">{b.name}</p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {b.city} · <span className="font-mono" dir="ltr">{b.timeZoneId}</span> · <span className="font-mono">{b.code}</span>
                          </p>
                        </div>

                        <ul className="space-y-2 border-t border-slate-200 pt-3 text-xs">
                          {rootDepts.map((dep) => {
                            const children = brDepts.filter((d) => d.parentId === dep.id);
                            return (
                              <li key={dep.id} className="space-y-1">
                                <div className="flex items-center justify-between font-medium text-slate-800">
                                  <span>{dep.name}</span>
                                  <span className="font-mono text-slate-500">{dep.costCenter}</span>
                                </div>
                                {children.length > 0 && (
                                  <ul className="mr-4 space-y-1 border-r border-slate-300 pr-3 text-slate-600">
                                    {children.map((ch) => (
                                      <li key={ch.id} className="flex items-center justify-between">
                                        <span>{ch.name}</span>
                                        <span className="font-mono text-slate-400">{ch.costCenter}</span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'import' && canEdit && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">معالج الاستيراد الجماعي للموظفين (Dry-Run Validation)</h2>
            <p className="mt-1 text-xs text-slate-600">
              يُجرى الفحص المسبق لكل صف للتحقق من عدم تكرار الرقم الوظيفي وصحة رموز الفروع والأقسام وتاريخ التعيين. يُمنع اعتماد الحفظ طالما توجد صفوف غير صالحة.
            </p>
          </div>

          <textarea
            aria-label="بيانات ملف CSV للموظفين"
            rows={6}
            dir="ltr"
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setImportResult(null);
            }}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-900 outline-none focus:border-brand-700"
          />

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={importBusy}
              onClick={() => runImport(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-brand-800 bg-white px-4 py-2 text-sm font-medium text-brand-900 transition-colors hover:bg-brand-50 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              فحص مسبق (Dry-Run)
            </button>
            <button
              type="button"
              disabled={importBusy || !importResult || importResult.invalidRows > 0 || importResult.validRows === 0}
              onClick={() => runImport(false)}
              className="rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              اعتماد الحفظ ({importResult?.validRows ?? 0} صف صالح)
            </button>
          </div>

          {importResult && (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center gap-4 text-xs font-medium">
                <span className="text-slate-700 tabular-nums">الإجمالي: {importResult.totalRows}</span>
                <span className="text-emerald-700 tabular-nums">صالح: {importResult.validRows}</span>
                <span className="text-red-700 tabular-nums">غير صالح: {importResult.invalidRows}</span>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-3 py-2 text-center">الصف</th>
                      <th className="px-3 py-2 text-right">الرقم الوظيفي</th>
                      <th className="px-3 py-2 text-right">الاسم</th>
                      <th className="px-3 py-2 text-right">الفرع / القسم</th>
                      <th className="px-3 py-2 text-right">الحالة والتفاصيل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {importResult.rows.map((row) => (
                      <tr key={row.rowNumber} className={row.isValid ? '' : 'bg-red-50/40'}>
                        <td className="px-3 py-2 text-center font-mono tabular-nums">{row.rowNumber}</td>
                        <td className="px-3 py-2 font-mono tabular-nums">{row.employeeNo}</td>
                        <td className="px-3 py-2">{row.fullName}</td>
                        <td className="px-3 py-2 font-mono">{row.branchCode} / {row.departmentCode}</td>
                        <td className="px-3 py-2">
                          {row.isValid ? (
                            <SemanticText tone="success" label="صالح للاستيراد" />
                          ) : (
                            <span className="text-red-700 font-medium">{row.errors.join(' ')}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* نافذة تفاصيل الموظف + ربط الأجهزة + سجل التنقلات */}
      {selectedEmp && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/40 p-4" role="dialog" aria-modal="true">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">{selectedEmp.fullName}</h2>
                <p className="text-xs text-slate-500">
                  الرقم الوظيفي: <span className="font-mono tabular-nums">{selectedEmp.employeeNo}</span> · {selectedEmp.jobTitle}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedEmp(null)} aria-label="إغلاق ملف الموظف" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-5 p-5 text-sm">
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                <div><span className="text-slate-500">الفرع:</span> <p className="font-medium text-slate-900">{branchName(selectedEmp.branchId)}</p></div>
                <div><span className="text-slate-500">القسم:</span> <p className="font-medium text-slate-900">{deptName(selectedEmp.departmentId)}</p></div>
                <div><span className="text-slate-500">تاريخ التعيين:</span> <p className="font-mono tabular-nums text-slate-900">{selectedEmp.hireDate}</p></div>
              </div>

              {canEdit && (
                <button
                  type="button"
                  onClick={() => setTransferOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  نقل الموظف لفرع أو قسم آخر
                </button>
              )}

              <div className="border-t border-slate-200 pt-4 space-y-2.5">
                <h3 className="text-xs font-bold text-slate-700">معرّفات الموظف على أجهزة البصمة</h3>
                <ul className="space-y-1.5 text-xs">
                  {selectedEmp.deviceIdentities.map((di) => (
                    <li key={di.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                      <span>{di.deviceCode || 'جميع الأجهزة'}</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">معرّف: {di.deviceUserCode}</span>
                    </li>
                  ))}
                </ul>
                {canEdit && (
                  <form onSubmit={handleLinkDevice} className="flex flex-wrap items-center gap-2 pt-1">
                    <select
                      aria-label="اختر الجهاز"
                      value={linkDeviceId}
                      onChange={(e) => setLinkDeviceId(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    >
                      {devices.map((d) => (
                        <option key={d.id} value={d.id}>{d.deviceCode} — {d.name}</option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      placeholder="رقم البصمة على الجهاز"
                      value={linkUserCode}
                      onChange={(e) => setLinkUserCode(e.target.value)}
                      className="w-40 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                    />
                    <button type="submit" className="rounded-lg bg-brand-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-800">
                      ربط معرّف
                    </button>
                  </form>
                )}
              </div>

              <div className="border-t border-slate-200 pt-4 space-y-2">
                <h3 className="text-xs font-bold text-slate-700">سجل التنقلات (EmployeeTransferHistory)</h3>
                {selectedEmp.transferHistory.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد تنقلات مسجلة لهذا الموظف.</p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {selectedEmp.transferHistory.map((t) => (
                      <li key={t.id} className="rounded-lg border border-slate-200 p-3">
                        <p className="font-medium text-slate-900">
                          من {deptName(t.fromDepartmentId)} إلى {deptName(t.toDepartmentId)}
                        </p>
                        <p className="mt-0.5 text-slate-500">
                          سريان: <span className="font-mono tabular-nums">{t.effectiveFrom}</span> · السبب: {t.reason}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* حوار نقل الموظف مع سبب إلزامي */}
      <ReasonDialog
        open={transferOpen}
        title={`نقل الموظف: ${selectedEmp?.fullName ?? ''}`}
        confirmLabel="تأكيد النقل"
        onCancel={() => setTransferOpen(false)}
        onConfirm={handleTransfer}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">الفرع الجديد</label>
            <select value={transferBranch} onChange={(e) => setTransferBranch(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">القسم الجديد</label>
            <select value={transferDept} onChange={(e) => setTransferDept(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">تاريخ سريان النقل</label>
            <input type="date" value={transferDate} onChange={(e) => setTransferDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums" />
          </div>
        </div>
      </ReasonDialog>

      {/* نموذج إضافة موظف */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreateEmployee} className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">إضافة موظف جديد</h2>
              <button type="button" onClick={() => setCreateOpen(false)} aria-label="إغلاق" className="p-1 text-slate-500 hover:text-slate-900"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-1 gap-3.5 p-5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">الرقم الوظيفي *</label>
                <input required value={newEmp.employeeNo} onChange={(e) => setNewEmp({ ...newEmp, employeeNo: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">الاسم الكامل *</label>
                <input required value={newEmp.fullName} onChange={(e) => setNewEmp({ ...newEmp, fullName: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">البريد الإلكتروني</label>
                <input type="email" dir="ltr" value={newEmp.email} onChange={(e) => setNewEmp({ ...newEmp, email: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">المسمى الوظيفي</label>
                <input value={newEmp.jobTitle} onChange={(e) => setNewEmp({ ...newEmp, jobTitle: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">الفرع *</label>
                <select value={newEmp.branchId} onChange={(e) => setNewEmp({ ...newEmp, branchId: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">القسم *</label>
                <select value={newEmp.departmentId} onChange={(e) => setNewEmp({ ...newEmp, departmentId: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">تاريخ التعيين *</label>
                <input type="date" required value={newEmp.hireDate} onChange={(e) => setNewEmp({ ...newEmp, hireDate: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">معرّف البصمة على الجهاز</label>
                <input value={newEmp.deviceUserCode} onChange={(e) => setNewEmp({ ...newEmp, deviceUserCode: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums" />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">إلغاء</button>
              <button type="submit" className="rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800">حفظ الموظف</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
