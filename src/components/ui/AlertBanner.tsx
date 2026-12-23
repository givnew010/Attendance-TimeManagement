import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { ApiError } from '../../services/apiClient';

interface AlertBannerProps {
  variant: 'error' | 'success' | 'info' | 'warning';
  title?: string;
  message: string;
  traceId?: string;
  onDismiss?: () => void;
}

const STYLES = {
  error: 'bg-red-50/90 border-red-200 text-red-900',
  success: 'bg-emerald-50/90 border-emerald-200 text-emerald-900',
  warning: 'bg-amber-50/90 border-amber-200 text-amber-900',
  info: 'bg-slate-100 border-slate-200 text-slate-800',
};

export function AlertBanner({ variant, title, message, traceId, onDismiss }: AlertBannerProps) {
  const Icon = variant === 'error' ? AlertCircle : variant === 'success' ? CheckCircle2 : Info;
  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${STYLES[variant]}`}
    >
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
        <div className="space-y-0.5">
          {title && <p className="font-semibold">{title}</p>}
          <p className="leading-relaxed">{message}</p>
          {traceId && (
            <p className="font-mono text-[11px] opacity-70 tabular-nums" dir="ltr">
              Trace: {traceId}
            </p>
          )}
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="إغلاق التنبيه"
          className="rounded p-1 opacity-70 transition-opacity hover:opacity-100"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function ProblemAlert({ error, onDismiss }: { error: unknown; onDismiss?: () => void }) {
  if (!error) return null;
  if (error instanceof ApiError) {
    return (
      <AlertBanner
        variant="error"
        title={`${error.title} (${error.status})`}
        message={error.detail}
        traceId={error.traceId}
        onDismiss={onDismiss}
      />
    );
  }
  return (
    <AlertBanner
      variant="error"
      title="تعذر تنفيذ العملية"
      message={error instanceof Error ? error.message : 'حدث خطأ غير متوقع.'}
      onDismiss={onDismiss}
    />
  );
}
