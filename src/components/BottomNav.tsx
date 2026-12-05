import { BarChart3, FileUp, ListOrdered, Plus, SlidersHorizontal } from 'lucide-react';

export type AppTab = 'ledger' | 'import' | 'stats' | 'settings';

export function BottomNav({
  activeTab,
  onChange,
  onQuickAdd,
  hasImportAlert = false,
  hasLedgerAlert = false,
}: {
  activeTab: AppTab;
  onChange: (tab: AppTab) => void;
  onQuickAdd: () => void;
  hasImportAlert?: boolean;
  hasLedgerAlert?: boolean;
}) {
  const renderTab = (
    id: AppTab,
    label: string,
    Icon: typeof ListOrdered,
    showDot: boolean
  ) => {
    const active = activeTab === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => onChange(id)}
        className="relative flex flex-col items-center justify-center gap-0.5 py-1 transition"
      >
        <div
          className={`relative px-3.5 py-1 rounded-full transition-all ${
            active
              ? 'bg-teal-50 text-teal-700'
              : 'text-slate-400 active:text-slate-700'
          }`}
        >
          <Icon size={19} strokeWidth={active ? 2.4 : 1.9} />
          {showDot && (
            <span className="absolute top-0.5 right-2.5 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white" />
          )}
        </div>
        <span
          className={`text-[10px] leading-none font-medium ${
            active ? 'text-teal-800 font-semibold' : 'text-slate-500'
          }`}
        >
          {label}
        </span>
      </button>
    );
  };

  return (
    <nav className="fixed bottom-0 inset-x-0 z-30 bg-white/90 backdrop-blur-xl border-t border-slate-200/75 safe-pb">
      <div className="max-w-lg mx-auto grid grid-cols-5 items-center h-15 px-1">
        {renderTab('ledger', '账单', ListOrdered, hasLedgerAlert)}
        {renderTab('import', '导入', FileUp, hasImportAlert)}

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onQuickAdd}
            aria-label="记一笔"
            className="w-11 h-11 rounded-2xl bg-gradient-to-br from-teal-600 to-emerald-700 text-white shadow-md shadow-teal-900/20 flex items-center justify-center active:scale-92 transition"
          >
            <Plus size={22} strokeWidth={2.5} />
          </button>
        </div>

        {renderTab('stats', '统计', BarChart3, false)}
        {renderTab('settings', '设置', SlidersHorizontal, false)}
      </div>
    </nav>
  );
}
