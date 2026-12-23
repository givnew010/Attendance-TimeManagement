import { useState, useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ReasonDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  confirmVariant?: 'primary' | 'danger';
  reasonLabel?: string;
  reasonPlaceholder?: string;
  children?: ReactNode;
  submitting?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
}

/**
 * حوار تأكيد موحد للإجراءات الحساسة مع حقل سبب إلزامي (FE-03)
 * يعطل زر التأكيد تلقائياً إذا كان السبب فارغاً.
 */
export function ReasonDialog({
  open,
  title,
  description,
  confirmLabel,
  confirmVariant = 'primary',
  reasonLabel = 'سبب الإجراء (إلزامي ويُسجّل في سجل التدقيق)',
  reasonPlaceholder = 'اكتب السبب بوضوح...',
  children,
  submitting = false,
  onCancel,
  onConfirm,
}: ReasonDialogProps) {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  if (!open) return null;
  const canSubmit = reason.trim().length > 0 && !submitting;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reason-dialog-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 id="reason-dialog-title" className="text-base font-semibold text-slate-900">
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="إغلاق النافذة"
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) onConfirm(reason.trim());
          }}
          className="space-y-4 p-5"
        >
          {description && <p className="text-sm leading-relaxed text-slate-600">{description}</p>}
          {children}
          <div className="space-y-1.5">
            <label htmlFor="mandatory-reason-input" className="block text-sm font-medium text-slate-800">
              {reasonLabel} <span className="text-red-600">*</span>
            </label>
            <textarea
              id="mandatory-reason-input"
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className={`rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-45 ${
                confirmVariant === 'danger'
                  ? 'bg-red-700 hover:bg-red-800'
                  : 'bg-brand-900 hover:bg-brand-800'
              }`}
            >
              {submitting ? 'جارٍ التنفيذ...' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
