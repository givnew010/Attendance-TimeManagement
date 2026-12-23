// مكونات نصية نظيفة للحالات بدون صناديق pill أو نقاط زخرفية (Zero-Pill Discipline)

export function SemanticText({
  tone,
  label,
}: {
  tone: 'neutral' | 'success' | 'warning' | 'danger' | 'brand';
  label: string;
}) {
  const colorMap = {
    neutral: 'text-slate-600',
    success: 'text-emerald-700 font-medium',
    warning: 'text-amber-700 font-medium',
    danger: 'text-red-700 font-medium',
    brand: 'text-brand-800 font-medium',
  };
  return <span className={`whitespace-nowrap ${colorMap[tone]}`}>{label}</span>;
}

export function formatMinutesAsHours(minutes: number): string {
  if (!minutes || minutes <= 0) return '0:00';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}
