import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Download, Search } from 'lucide-react';

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'right' | 'left' | 'center';
  className?: string;
  render: (row: T) => ReactNode;
}

interface DataTableProps<T> {
  columns: TableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  page?: number;
  totalPages?: number;
  totalCount?: number;
  onPageChange?: (page: number) => void;
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  searchPlaceholder?: string;
  filters?: ReactNode;
  onExport?: () => void;
  exportLabel?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
}

/**
 * جدول بيانات متقدم قابل لإعادة الاستخدام (FE-03)
 * يدعم الترقيم من الخادم، البحث، الفلاتر، التصدير، وحالات التحميل والفراغ.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  page = 1,
  totalPages = 1,
  totalCount,
  onPageChange,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'بحث...',
  filters,
  onExport,
  exportLabel = 'تصدير CSV',
  emptyTitle = 'لا توجد سجلات مطابقة',
  emptyDescription = 'جرّب تعديل معايير البحث أو النطاق الزمني.',
  emptyAction,
}: DataTableProps<T>) {
  const showToolbar = Boolean(onSearchChange || filters || onExport);

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      {showToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {onSearchChange && (
              <div className="relative">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  type="search"
                  value={searchValue ?? ''}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  className="w-60 rounded-lg border border-slate-300 bg-white py-1.5 pl-3 pr-9 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15"
                />
              </div>
            )}
            {filters}
          </div>

          {onExport && (
            <button
              type="button"
              onClick={onExport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {exportLabel}
            </button>
          )}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/50 text-xs font-semibold text-slate-600">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`px-4 py-3 whitespace-nowrap ${
                    col.align === 'left'
                      ? 'text-left'
                      : col.align === 'center'
                        ? 'text-center'
                        : 'text-right'
                  } ${col.className ?? ''}`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i} className="animate-pulse">
                  {columns.map((col) => (
                    <td key={col.key} className="px-4 py-3.5">
                      <div className="h-4 w-24 rounded bg-slate-200/70" />
                    </td>
                  ))}
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-12 text-center">
                  <p className="text-sm font-semibold text-slate-800">{emptyTitle}</p>
                  <p className="mt-1 text-xs text-slate-500">{emptyDescription}</p>
                  {emptyAction && <div className="mt-4">{emptyAction}</div>}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={rowKey(row)}
                  className="transition-colors hover:bg-slate-50/80"
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-4 py-3 text-slate-800 ${
                        col.align === 'left'
                          ? 'text-left'
                          : col.align === 'center'
                            ? 'text-center'
                            : 'text-right'
                      } ${col.className ?? ''}`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {onPageChange && (totalPages > 1 || (totalCount !== undefined && totalCount > 0)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/50 px-4 py-2.5 text-xs text-slate-600">
          <div className="tabular-nums">
            {totalCount !== undefined ? (
              <span>إجمالي السجلات: {totalCount}</span>
            ) : null}
            <span className="mx-2 text-slate-300">·</span>
            <span>
              صفحة {page} من {totalPages}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              السابق
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              التالي
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
