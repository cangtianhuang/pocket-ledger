import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Download,
  ExternalLink,
  FileUp,
  Hash,
  ListOrdered,
  Lock,
  Moon,
  Plus,
  Receipt,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from 'lucide-react';
import { formatCents } from '../core/money';
import { formatMonthChip } from './uiHelpers';

export type AppTab = 'ledger' | 'import' | 'stats' | 'settings';

export interface SidebarTagSummary {
  tag: string;
  count: number;
  netExpenseCents: number;
}

export function BottomNav({
  activeTab,
  onChange,
  onQuickAdd,
  hasImportAlert = false,
  hasLedgerAlert = false,
  selectedMonth = 'ALL',
  availableMonths = [],
  onSelectMonth,
  periodNetExpenseCents = 0,
  periodIncomeCents = 0,
  periodSurplusCents = 0,
  monthlyBudgetCents = 0,
  totalTxCount = 0,
  suspectCount = 0,
  fallbackMerchantCount = 0,
  pendingReimbursementCents = 0,
  topTags = [],
  isDarkResolved = false,
  lockEnabled = false,
  onOpenSuspects,
  onOpenBatchCategorize,
  onOpenReimbursements,
  onOpenBudget,
  onSelectTag,
  onToggleTheme,
  onQuickBackup,
  onLockNow,
}: {
  activeTab: AppTab;
  onChange: (tab: AppTab) => void;
  onQuickAdd: () => void;
  hasImportAlert?: boolean;
  hasLedgerAlert?: boolean;
  selectedMonth?: string;
  availableMonths?: string[];
  onSelectMonth?: (m: string) => void;
  periodNetExpenseCents?: number;
  periodIncomeCents?: number;
  periodSurplusCents?: number;
  monthlyBudgetCents?: number;
  totalTxCount?: number;
  suspectCount?: number;
  fallbackMerchantCount?: number;
  pendingReimbursementCents?: number;
  topTags?: SidebarTagSummary[];
  isDarkResolved?: boolean;
  lockEnabled?: boolean;
  onOpenSuspects?: () => void;
  onOpenBatchCategorize?: () => void;
  onOpenReimbursements?: () => void;
  onOpenBudget?: () => void;
  onSelectTag?: (tag: string) => void;
  onToggleTheme?: () => void;
  onQuickBackup?: () => void;
  onLockNow?: () => void;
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
              ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300'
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
            active ? 'text-teal-800 dark:text-teal-300 font-semibold' : 'text-slate-500'
          }`}
        >
          {label}
        </span>
      </button>
    );
  };

  const navItems: {
    id: AppTab;
    label: string;
    Icon: typeof ListOrdered;
    showDot: boolean;
  }[] = [
    { id: 'ledger', label: '账本', Icon: ListOrdered, showDot: hasLedgerAlert },
    { id: 'import', label: '导入', Icon: FileUp, showDot: hasImportAlert },
    { id: 'stats', label: '统计', Icon: BarChart3, showDot: false },
    { id: 'settings', label: '偏好', Icon: SlidersHorizontal, showDot: false },
  ];

  const budgetPct =
    monthlyBudgetCents > 0 && selectedMonth !== 'ALL'
      ? Math.round((periodNetExpenseCents / monthlyBudgetCents) * 100)
      : 0;
  const hasTodoItems =
    suspectCount > 0 || fallbackMerchantCount > 0 || pendingReimbursementCents > 0;

  return (
    <>
      {/* Desktop / Wide-Screen Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-68 shrink-0 sticky top-0 h-screen bg-white border-r border-slate-200/80 px-4 py-5 justify-between z-20">
        <div className="space-y-4 overflow-y-auto no-scrollbar pr-0.5">
          {/* Brand */}
          <div className="flex items-center justify-between px-1.5">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-teal-700 to-emerald-800 text-white flex items-center justify-center font-bold text-sm shadow-xs">
                简
              </div>
              <span className="text-base font-bold text-slate-900 tracking-tight">简账</span>
            </div>
            <span className="text-[10px] font-medium text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-md tabular-nums">
              v1.4
            </span>
          </div>

          <button
            type="button"
            onClick={onQuickAdd}
            className="w-full py-2.5 px-3.5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-700 text-white font-semibold text-sm flex items-center justify-center gap-1.5 shadow-sm hover:brightness-105 active:scale-[0.99] transition"
          >
            <Plus size={17} strokeWidth={2.5} />
            记一笔
          </button>

          {/* Primary Navigation */}
          <nav className="space-y-0.5">
            {navItems.map(({ id, label, Icon, showDot }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChange(id)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition ${
                    active
                      ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300 font-semibold'
                      : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon size={17} strokeWidth={active ? 2.3 : 1.9} />
                    <span>{label}</span>
                  </span>
                  {showDot && <span className="w-2 h-2 rounded-full bg-amber-500" />}
                </button>
              );
            })}
          </nav>

          {/* Live Glance Card */}
          <div className="rounded-2xl bg-slate-50 border border-slate-200/75 p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-700">
                {selectedMonth === 'ALL' ? '全部账期' : formatMonthChip(selectedMonth)}
              </span>
              <span
                className={`tabular-nums font-medium ${
                  periodSurplusCents >= 0 ? 'text-emerald-600' : 'text-rose-600'
                }`}
              >
                结余 {formatCents(periodSurplusCents, { signed: true })}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <div>
                <div className="text-[10px] text-slate-400">净支出</div>
                <div className="text-xs font-bold text-slate-900 tabular-nums mt-0.5 truncate">
                  {formatCents(periodNetExpenseCents)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">收入</div>
                <div className="text-xs font-bold text-emerald-600 tabular-nums mt-0.5 truncate">
                  {formatCents(periodIncomeCents)}
                </div>
              </div>
            </div>

            {monthlyBudgetCents > 0 && selectedMonth !== 'ALL' ? (
              <div className="space-y-1 pt-1 border-t border-slate-200/70">
                <div className="flex justify-between text-[10px] text-slate-500 tabular-nums">
                  <span>月预算</span>
                  <span className={budgetPct >= 100 ? 'text-rose-600 font-semibold' : ''}>
                    {budgetPct}%
                  </span>
                </div>
                <div className="h-1.5 bg-slate-200/80 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      budgetPct >= 100
                        ? 'bg-rose-500'
                        : budgetPct >= 80
                          ? 'bg-amber-500'
                          : 'bg-teal-600'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(4, budgetPct))}%` }}
                  />
                </div>
              </div>
            ) : (
              onOpenBudget && (
                <button
                  type="button"
                  onClick={onOpenBudget}
                  className="w-full pt-1.5 border-t border-slate-200/70 text-[11px] text-teal-700 dark:text-teal-400 font-medium flex items-center justify-between hover:opacity-80"
                >
                  <span>设置预算</span>
                  <ArrowUpRight size={12} />
                </button>
              )
            )}
          </div>

          {/* Period Quick Switcher */}
          <div className="space-y-1.5">
            <div className="px-1 text-[11px] font-semibold text-slate-400">账期</div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onSelectMonth?.('ALL')}
                className={`text-[11px] px-2.5 py-1 rounded-lg font-medium transition ${
                  selectedMonth === 'ALL'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                全部
              </button>
              {availableMonths.slice(0, 5).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onSelectMonth?.(m)}
                  className={`text-[11px] px-2.5 py-1 rounded-lg font-medium tabular-nums transition ${
                    selectedMonth === m
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {formatMonthChip(m)}
                </button>
              ))}
            </div>
          </div>

          {/* Pending Shortcuts or First-Time Prompt */}
          {hasTodoItems ? (
            <div className="space-y-1.5">
              <div className="px-1 text-[11px] font-semibold text-slate-400">待处理</div>
              <div className="space-y-1">
                {suspectCount > 0 && onOpenSuspects && (
                  <button
                    type="button"
                    onClick={onOpenSuspects}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-orange-50 text-orange-900 text-xs font-medium hover:brightness-97 transition"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <AlertTriangle size={13} className="text-orange-600 shrink-0" />
                      <span className="truncate">疑似重复</span>
                    </span>
                    <span className="tabular-nums font-semibold shrink-0">{suspectCount}</span>
                  </button>
                )}
                {fallbackMerchantCount > 0 && onOpenBatchCategorize && (
                  <button
                    type="button"
                    onClick={onOpenBatchCategorize}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-amber-50 text-amber-900 text-xs font-medium hover:brightness-97 transition"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <Sparkles size={13} className="text-amber-600 shrink-0" />
                      <span className="truncate">待归类商户</span>
                    </span>
                    <span className="tabular-nums font-semibold shrink-0">
                      {fallbackMerchantCount}
                    </span>
                  </button>
                )}
                {pendingReimbursementCents > 0 && onOpenReimbursements && (
                  <button
                    type="button"
                    onClick={onOpenReimbursements}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-sky-50 text-sky-900 text-xs font-medium hover:brightness-97 transition"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <Receipt size={13} className="text-sky-600 shrink-0" />
                      <span className="truncate">待报销</span>
                    </span>
                    <span className="tabular-nums font-semibold shrink-0">
                      {formatCents(pendingReimbursementCents)}
                    </span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            totalTxCount === 0 && (
              <button
                type="button"
                onClick={() => onChange('import')}
                className="w-full px-3 py-2.5 rounded-xl border border-dashed border-slate-300 text-xs text-slate-600 hover:border-teal-600 hover:text-teal-700 flex items-center justify-between transition"
              >
                <span>导入账单</span>
                <ArrowUpRight size={14} />
              </button>
            )
          )}

          {/* #Tag Quick Filters */}
          {topTags.length > 0 && (
            <div className="space-y-1.5">
              <div className="px-1 text-[11px] font-semibold text-slate-400">专项标签</div>
              <div className="space-y-0.5">
                {topTags.slice(0, 6).map((t) => (
                  <button
                    key={t.tag}
                    type="button"
                    onClick={() => onSelectTag?.(t.tag)}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs text-slate-600 hover:bg-slate-100/80 transition"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <Hash size={12} className="text-teal-700 dark:text-teal-400 shrink-0" />
                      <span className="truncate font-medium text-slate-800">{t.tag}</span>
                    </span>
                    <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                      {formatCents(t.netExpenseCents)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Utility Bar */}
        <div className="pt-3 mt-3 border-t border-slate-200/80 flex items-center justify-between gap-1.5">
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              title={isDarkResolved ? '切换浅色模式' : '切换深色模式'}
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-medium hover:bg-slate-200/80 transition"
            >
              {isDarkResolved ? <Sun size={13} /> : <Moon size={13} />}
              <span>{isDarkResolved ? '浅色' : '深色'}</span>
            </button>
          )}
          {onQuickBackup && (
            <button
              type="button"
              onClick={onQuickBackup}
              title="一键导出 .json 备份"
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-medium hover:bg-slate-200/80 transition"
            >
              <Download size={13} />
              <span>备份</span>
            </button>
          )}
          {lockEnabled && onLockNow && (
            <button
              type="button"
              onClick={onLockNow}
              title="立即锁定"
              aria-label="立即锁定"
              className="p-2 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200/80 transition"
            >
              <Lock size={13} />
            </button>
          )}
          <a
            href="https://github.com/cangtianhuang/pocket-ledger"
            target="_blank"
            rel="noopener noreferrer"
            title="GitHub 仓库"
            aria-label="GitHub 仓库"
            className="p-2 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200/80 transition"
          >
            <ExternalLink size={13} />
          </a>
        </div>
      </aside>

      {/* Mobile Bottom Dock */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/90 backdrop-blur-xl border-t border-slate-200/75 safe-pb">
        <div className="max-w-lg mx-auto grid grid-cols-5 items-center h-15 px-1">
          {renderTab('ledger', '账本', ListOrdered, hasLedgerAlert)}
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
          {renderTab('settings', '偏好', SlidersHorizontal, false)}
        </div>
      </nav>
    </>
  );
}
