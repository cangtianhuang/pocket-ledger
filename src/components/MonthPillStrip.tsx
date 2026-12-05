import { formatMonthChip } from './uiHelpers';

export function MonthPillStrip({
  availableMonths,
  selectedMonth,
  onSelectMonth,
  variant = 'light',
}: {
  availableMonths: string[];
  selectedMonth: string;
  onSelectMonth: (m: string) => void;
  variant?: 'dark' | 'light';
}) {
  const options = ['ALL', ...availableMonths];

  return (
    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
      {options.map((m) => {
        const active = selectedMonth === m;
        const cls =
          variant === 'dark'
            ? active
              ? 'bg-white text-teal-900 font-semibold shadow-xs'
              : 'bg-white/12 text-teal-50/90 hover:bg-white/20'
            : active
              ? 'bg-slate-900 text-white font-semibold shadow-2xs'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70';

        return (
          <button
            key={m}
            type="button"
            onClick={() => onSelectMonth(m)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-xs tabular-nums transition active:scale-95 ${cls}`}
          >
            {formatMonthChip(m)}
          </button>
        );
      })}
    </div>
  );
}
