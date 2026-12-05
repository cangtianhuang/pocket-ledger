import { useMemo, useState } from 'react';
import { ChevronRight, Landmark, Pencil, Pin, X } from 'lucide-react';
import {
  computeLatestBankBalances,
  computeMonthlyTrend,
  computePeriodSummary,
} from '../core/analytics';
import { CATEGORY_MAP, getCategoryName } from '../core/categories';
import { formatCents, parseCents } from '../core/money';
import type { BudgetSettings, SourceRecord, Transaction } from '../core/types';
import { CategoryBadge } from './CategoryBadge';
import { MonthPillStrip } from './MonthPillStrip';
import { formatMonthChip } from './uiHelpers';

export function StatsView({
  transactions,
  sourceRecords,
  budgetSettings,
  selectedMonth,
  availableMonths,
  onSelectMonth,
  onSelectTx,
  onSaveBudgetSettings,
}: {
  transactions: Transaction[];
  sourceRecords: SourceRecord[];
  budgetSettings: BudgetSettings;
  selectedMonth: string;
  availableMonths: string[];
  onSelectMonth: (m: string) => void;
  onSelectTx: (tx: Transaction) => void;
  onSaveBudgetSettings: (settings: BudgetSettings) => Promise<void>;
}) {
  const [drillCategoryId, setDrillCategoryId] = useState<string | null>(null);
  const [activeSliceId, setActiveSliceId] = useState<string | null>(null);
  const [excludeFixedLarge, setExcludeFixedLarge] = useState(false);
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetInput, setBudgetInput] = useState(
    budgetSettings.monthlyBudgetCents > 0
      ? String(budgetSettings.monthlyBudgetCents / 100)
      : ''
  );

  const stats = useMemo(
    () =>
      computePeriodSummary(transactions, {
        month: selectedMonth,
        excludeFixedLarge,
      }),
    [transactions, selectedMonth, excludeFixedLarge]
  );

  const donutSegments = useMemo(() => {
    const totalCatSum = stats.categories.reduce((acc, c) => acc + c.netCents, 0);
    if (totalCatSum <= 0) return [];
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let accum = 0;

    return stats.categories.map((cat) => {
      const def = CATEGORY_MAP[cat.categoryId] ?? CATEGORY_MAP.other_expense;
      const ratio = cat.netCents / totalCatSum;
      const len = ratio * circumference;
      const gap = stats.categories.length > 1 ? Math.min(2.5, len * 0.15) : 0;
      const seg = {
        ...cat,
        color: def.color,
        pct: Math.round(ratio * 1000) / 10,
        dasharray: `${Math.max(1, len - gap)} ${circumference}`,
        dashoffset: -accum,
      };
      accum += len;
      return seg;
    });
  }, [stats.categories]);

  const bankBalances = useMemo(
    () => computeLatestBankBalances(sourceRecords),
    [sourceRecords]
  );

  const monthlyTrend = useMemo(
    () => computeMonthlyTrend(transactions, { excludeFixedLarge, maxMonths: 8 }),
    [transactions, excludeFixedLarge]
  );

  const drillTxs = useMemo(() => {
    if (!drillCategoryId) return [];
    return stats.periodTransactions.filter(
      (t) =>
        t.direction === 'expense' &&
        t.categoryId === drillCategoryId &&
        (!excludeFixedLarge || !t.isFixedLarge)
    );
  }, [stats.periodTransactions, drillCategoryId, excludeFixedLarge]);

  const handleSaveBudget = async () => {
    const cents = Math.max(0, Math.abs(parseCents(budgetInput)));
    await onSaveBudgetSettings({
      ...budgetSettings,
      monthlyBudgetCents: cents,
    });
    setEditingBudget(false);
  };

  const budgetCents = budgetSettings.monthlyBudgetCents;
  const budgetPct =
    budgetCents > 0 && selectedMonth !== 'ALL'
      ? Math.round((stats.netExpense / budgetCents) * 1000) / 10
      : 0;

  const activeSlice =
    donutSegments.find((s) => s.categoryId === activeSliceId) ?? null;

  return (
    <div className="pb-24 animate-fade-in">
      {/* Header */}
      <div className="bg-white border-b border-slate-200/80 px-4 pt-3 pb-3 safe-pt space-y-2.5">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-bold text-slate-900">收支统计</h1>
          <button
            type="button"
            onClick={() => setExcludeFixedLarge((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
              excludeFixedLarge
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                : 'bg-slate-50 text-slate-600 border-slate-200'
            }`}
          >
            <Pin size={12} />
            {excludeFixedLarge ? '已排除固定大额' : '排除固定大额'}
          </button>
        </div>

        {availableMonths.length > 0 && (
          <MonthPillStrip
            availableMonths={availableMonths}
            selectedMonth={selectedMonth}
            onSelectMonth={onSelectMonth}
          />
        )}
      </div>

      <div className="p-4 space-y-4">
        {/* Top Metrics */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200/75 p-4 shadow-2xs">
            <div className="text-xs text-slate-400">
              {excludeFixedLarge ? '日常净支出' : '实际净支出'}
            </div>
            <div className="text-xl font-bold text-slate-900 tabular-nums mt-1">
              {formatCents(stats.netExpense)}
            </div>
            <div className="text-[11px] text-emerald-600 mt-1 tabular-nums">
              已冲销 {formatCents(stats.refunded)}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/75 p-4 shadow-2xs">
            <div className="text-xs text-slate-400">总收入</div>
            <div className="text-xl font-bold text-emerald-600 tabular-nums mt-1">
              {formatCents(stats.income)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
              结余 {formatCents(stats.surplus, { signed: true })}
            </div>
          </div>
        </div>

        {/* Monthly Budget Bar */}
        <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-2.5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-800">月度预算水位</span>
            <button
              type="button"
              onClick={() => {
                setBudgetInput(budgetCents > 0 ? String(budgetCents / 100) : '');
                setEditingBudget((v) => !v);
              }}
              className="inline-flex items-center gap-1 text-xs text-teal-700 font-medium"
            >
              <Pencil size={12} />
              {budgetCents > 0 ? '修改' : '设置月预算'}
            </button>
          </div>

          {editingBudget && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="number"
                inputMode="decimal"
                value={budgetInput}
                onChange={(e) => setBudgetInput(e.target.value)}
                placeholder="输入月预算（元，0 为关闭）"
                className="flex-1 text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
              />
              <button
                type="button"
                onClick={handleSaveBudget}
                className="px-3.5 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold"
              >
                保存
              </button>
            </div>
          )}

          {budgetCents > 0 ? (
            selectedMonth === 'ALL' ? (
              <div className="text-xs text-slate-400">
                当前预算 {formatCents(budgetCents)}/月 · 点击上方具体月份查看进度
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs tabular-nums">
                  <span className="text-slate-600">
                    已用 {formatCents(stats.netExpense)} / {formatCents(budgetCents)} ({budgetPct}%)
                  </span>
                  <span
                    className={
                      stats.netExpense > budgetCents
                        ? 'text-rose-600 font-semibold'
                        : 'text-emerald-600 font-medium'
                    }
                  >
                    {stats.netExpense > budgetCents
                      ? `超支 ${formatCents(stats.netExpense - budgetCents)}`
                      : `剩余 ${formatCents(budgetCents - stats.netExpense)}`}
                  </span>
                </div>
                <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      budgetPct >= 100
                        ? 'bg-rose-500'
                        : budgetPct >= 80
                          ? 'bg-amber-500'
                          : 'bg-teal-600'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(2, budgetPct))}%` }}
                  />
                </div>
              </div>
            )
          ) : (
            !editingBudget && (
              <div className="text-xs text-slate-400">
                点击右上角配置每月支出上限提醒
              </div>
            )
          )}
        </div>

        {/* Category Donut Chart + Ranking */}
        <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-800">分类支出构成</h2>
            <span className="text-[11px] text-slate-400">轻触圆环高亮 · 点击行看明细</span>
          </div>

          {stats.categories.length === 0 ? (
            <div className="text-xs text-slate-400 text-center py-8">当前时段暂无支出数据</div>
          ) : (
            <>
              {/* Interactive SVG Donut Chart */}
              <div className="flex items-center gap-4">
                <div className="relative w-36 h-36 shrink-0">
                  <svg viewBox="0 0 160 160" className="w-full h-full -rotate-90">
                    <circle
                      cx="80"
                      cy="80"
                      r="56"
                      fill="none"
                      stroke="#f1f5f9"
                      strokeWidth="22"
                    />
                    {donutSegments.map((seg) => {
                      const isActive = activeSliceId === seg.categoryId;
                      return (
                        <circle
                          key={seg.categoryId}
                          cx="80"
                          cy="80"
                          r="56"
                          fill="none"
                          stroke={seg.color}
                          strokeWidth={isActive ? 26 : 22}
                          strokeDasharray={seg.dasharray}
                          strokeDashoffset={seg.dashoffset}
                          className="cursor-pointer transition-all duration-200"
                          opacity={activeSliceId && !isActive ? 0.35 : 1}
                          onClick={() =>
                            setActiveSliceId((prev) =>
                              prev === seg.categoryId ? null : seg.categoryId
                            )
                          }
                        />
                      );
                    })}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-4 text-center">
                    <div className="text-[10px] text-slate-400 truncate max-w-full">
                      {activeSlice ? `${activeSlice.name} ${activeSlice.pct}%` : '净支出'}
                    </div>
                    <div className="text-xs font-bold text-slate-900 tabular-nums mt-0.5">
                      {formatCents(activeSlice ? activeSlice.netCents : stats.netExpense)}
                    </div>
                  </div>
                </div>

                {/* Top 4 Quick Legend */}
                <div className="flex-1 min-w-0 space-y-2">
                  {donutSegments.slice(0, 4).map((seg) => (
                    <button
                      key={seg.categoryId}
                      type="button"
                      onClick={() => setDrillCategoryId(seg.categoryId)}
                      className="w-full flex items-center justify-between gap-2 text-xs text-left"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: seg.color }}
                        />
                        <span className="truncate text-slate-700 font-medium">{seg.name}</span>
                      </div>
                      <span className="tabular-nums text-slate-500 shrink-0">{seg.pct}%</span>
                    </button>
                  ))}
                  {donutSegments.length > 4 && (
                    <div className="text-[10px] text-slate-400 pl-4">
                      及另外 {donutSegments.length - 4} 个分类
                    </div>
                  )}
                </div>
              </div>

              {/* Detailed Category Progress Bars */}
              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                {donutSegments.map((cat) => (
                  <button
                    key={cat.categoryId}
                    type="button"
                    onClick={() => setDrillCategoryId(cat.categoryId)}
                    className="w-full text-left space-y-1.5 py-1 active:bg-slate-50 rounded-xl px-1.5 -mx-1.5 transition"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <CategoryBadge categoryId={cat.categoryId} size="sm" />
                        <span className="font-medium text-slate-800">{cat.name}</span>
                        <span className="text-slate-400 tabular-nums">{cat.pct}%</span>
                      </div>
                      <div className="flex items-center gap-1 font-semibold text-slate-900 tabular-nums">
                        <span>{formatCents(cat.netCents)}</span>
                        <ChevronRight size={14} className="text-slate-300" />
                      </div>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, Math.max(2, cat.pct))}%`,
                          backgroundColor: cat.color,
                        }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Interactive Vertical Monthly Bar Chart */}
        {monthlyTrend.list.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-3 shadow-2xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-800">月度收支趋势</h2>
              <div className="flex items-center gap-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <i className="w-2 h-2 rounded-xs bg-teal-600 inline-block" />
                  支出
                </span>
                <span className="inline-flex items-center gap-1">
                  <i className="w-2 h-2 rounded-xs bg-emerald-400 inline-block" />
                  收入
                </span>
              </div>
            </div>

            <div className="grid grid-flow-col auto-cols-fr gap-2 pt-2 items-end h-36">
              {monthlyTrend.list.map((m) => {
                const expH = Math.max(4, Math.round((m.netExpense / monthlyTrend.maxVal) * 96));
                const incH = Math.max(4, Math.round((m.income / monthlyTrend.maxVal) * 96));
                const isSelected = selectedMonth === m.month;
                return (
                  <button
                    key={m.month}
                    type="button"
                    onClick={() => onSelectMonth(m.month)}
                    className={`flex flex-col items-center justify-end gap-1.5 h-full rounded-xl py-1 transition ${
                      isSelected ? 'bg-teal-50/80 ring-1 ring-teal-200' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-end gap-1 h-24">
                      <div
                        className="w-3 bg-teal-600 rounded-t-md transition-all duration-300"
                        style={{ height: `${expH}px` }}
                        title={`支出 ${formatCents(m.netExpense)}`}
                      />
                      <div
                        className="w-3 bg-emerald-400 rounded-t-md transition-all duration-300"
                        style={{ height: `${incH}px` }}
                        title={`收入 ${formatCents(m.income)}`}
                      />
                    </div>
                    <span
                      className={`text-[10px] tabular-nums ${
                        isSelected ? 'text-teal-800 font-semibold' : 'text-slate-500'
                      }`}
                    >
                      {formatMonthChip(m.month).replace(/^\d+年/, '')}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* CMB Bank Card Balances */}
        {bankBalances.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-2.5 shadow-2xs">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
              <Landmark size={16} className="text-teal-700" />
              银行卡最新账面余额
            </div>
            {bankBalances.map((b) => (
              <div key={b.accountName} className="flex items-center justify-between text-xs py-0.5">
                <div>
                  <span className="font-medium text-slate-800">{b.accountName}</span>
                  <span className="text-slate-400 ml-2">截至 {b.dateOnly}</span>
                </div>
                <span className="font-bold text-slate-900 tabular-nums text-sm">
                  {formatCents(b.balanceCents)}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Accounts & Top Merchants */}
        {stats.accounts.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-2.5 shadow-2xs">
            <h2 className="text-sm font-semibold text-slate-800">账户净支出分布</h2>
            {stats.accounts.map((a) => (
              <div key={a.name} className="flex items-center justify-between text-xs py-0.5">
                <span className="text-slate-700">{a.name}</span>
                <span className="font-semibold tabular-nums text-slate-900">
                  {formatCents(a.netCents)}
                </span>
              </div>
            ))}
          </div>
        )}

        {stats.merchants.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-2.5 shadow-2xs">
            <h2 className="text-sm font-semibold text-slate-800">Top 消费商户</h2>
            {stats.merchants.map((m, i) => (
              <div key={m.merchant} className="flex items-center justify-between text-xs gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-4 text-slate-400 tabular-nums">{i + 1}.</span>
                  <span className="text-slate-700 truncate">{m.merchant}</span>
                  <span className="text-[11px] text-slate-400 shrink-0">{m.count}笔</span>
                </div>
                <span className="font-semibold tabular-nums text-slate-900 shrink-0">
                  {formatCents(m.netCents)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Category Drill-down Sheet */}
      {drillCategoryId && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 backdrop-blur-[1px]">
          <div className="w-full max-w-lg bg-white rounded-t-3xl max-h-[82vh] flex flex-col safe-pb animate-sheet-up">
            <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mt-2.5" />
            <div className="flex items-center justify-between px-5 pt-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <CategoryBadge categoryId={drillCategoryId} size="sm" />
                <span className="font-semibold text-sm text-slate-900">
                  {getCategoryName(drillCategoryId)} 明细（{drillTxs.length} 笔）
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDrillCategoryId(null)}
                className="p-2 rounded-full text-slate-400 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>
            <div className="overflow-y-auto divide-y divide-slate-100 px-4">
              {drillTxs.map((tx) => (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => {
                    setDrillCategoryId(null);
                    onSelectTx(tx);
                  }}
                  className="w-full text-left py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">
                      {tx.merchant}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      {tx.datetime} · {tx.accountName}
                    </div>
                  </div>
                  <div className="text-sm font-semibold tabular-nums text-slate-900 shrink-0">
                    {formatCents(Math.max(0, tx.amountCents - tx.refundedAmountCents))}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
