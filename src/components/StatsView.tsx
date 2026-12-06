import { useMemo, useState } from 'react';
import {
  CalendarClock,
  ChevronRight,
  Hash,
  Landmark,
  Pencil,
  Pin,
  Receipt,
  Repeat,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  computeLatestBankBalances,
  computeMonthlyTrend,
  computePeriodSummary,
  computeReimbursementSummary,
  computeSpendingInsights,
  computeTagSummaries,
  detectRecurringSubscriptions,
  type AccountingMode,
} from '../core/analytics';
import { CATEGORIES, getCategoryDef, getCategoryName } from '../core/categories';
import { formatCents, parseCents } from '../core/money';
import type {
  BudgetSettings,
  CategoryDef,
  SourceRecord,
  Transaction,
} from '../core/types';
import { CategoryBadge } from './CategoryBadge';
import { MonthPillStrip } from './MonthPillStrip';
import { formatMonthChip } from './uiHelpers';

type StatsSubTab = 'overview' | 'projects' | 'recurring';

export function StatsView({
  transactions,
  sourceRecords,
  budgetSettings,
  allCategories = CATEGORIES,
  selectedMonth,
  availableMonths,
  onSelectMonth,
  onSelectTx,
  onSaveBudgetSettings,
  onMarkMerchantFixedLarge,
}: {
  transactions: Transaction[];
  sourceRecords: SourceRecord[];
  budgetSettings: BudgetSettings;
  allCategories?: CategoryDef[];
  selectedMonth: string;
  availableMonths: string[];
  onSelectMonth: (m: string) => void;
  onSelectTx: (tx: Transaction) => void;
  onSaveBudgetSettings: (settings: BudgetSettings) => Promise<void>;
  onMarkMerchantFixedLarge: (merchant: string, isFixedLarge: boolean) => Promise<void>;
}) {
  const [subTab, setSubTab] = useState<StatsSubTab>('overview');
  const [accountingMode, setAccountingMode] = useState<AccountingMode>('cash');
  const [drillCategoryId, setDrillCategoryId] = useState<string | null>(null);
  const [drillTag, setDrillTag] = useState<string | null>(null);
  const [activeSliceId, setActiveSliceId] = useState<string | null>(null);
  const [excludeFixedLarge, setExcludeFixedLarge] = useState(false);
  const [editingBudget, setEditingBudget] = useState(false);
  const [editingCatBudgetId, setEditingCatBudgetId] = useState<string | null>(null);
  const [catBudgetInput, setCatBudgetInput] = useState('');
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
        accountingMode,
        customCategories: allCategories,
      }),
    [transactions, selectedMonth, excludeFixedLarge, accountingMode, allCategories]
  );

  const insights = useMemo(
    () =>
      computeSpendingInsights(transactions, {
        selectedMonth,
        budgetSettings,
        excludeFixedLarge,
        accountingMode,
        customCategories: allCategories,
      }),
    [
      transactions,
      selectedMonth,
      budgetSettings,
      excludeFixedLarge,
      accountingMode,
      allCategories,
    ]
  );

  const donutSegments = useMemo(() => {
    const totalCatSum = stats.categories.reduce((acc, c) => acc + c.netCents, 0);
    if (totalCatSum <= 0) return [];
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let accum = 0;

    return stats.categories.map((cat) => {
      const def = getCategoryDef(cat.categoryId, allCategories);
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
  }, [stats.categories, allCategories]);

  const bankBalances = useMemo(
    () => computeLatestBankBalances(sourceRecords),
    [sourceRecords]
  );

  const monthlyTrend = useMemo(
    () =>
      computeMonthlyTrend(transactions, {
        excludeFixedLarge,
        maxMonths: 8,
        accountingMode,
      }),
    [transactions, excludeFixedLarge, accountingMode]
  );

  const tagSummaries = useMemo(
    () => computeTagSummaries(transactions),
    [transactions]
  );

  const reimbursementSummary = useMemo(
    () => computeReimbursementSummary(transactions),
    [transactions]
  );

  const recurringSummary = useMemo(
    () => detectRecurringSubscriptions(transactions),
    [transactions]
  );

  const drillTxs = useMemo(() => {
    if (drillTag) {
      return tagSummaries.find((t) => t.tag === drillTag)?.transactions ?? [];
    }
    if (!drillCategoryId) return [];
    return stats.periodTransactions.filter(
      (t) =>
        t.direction === 'expense' &&
        t.categoryId === drillCategoryId &&
        (!excludeFixedLarge || !t.isFixedLarge)
    );
  }, [
    stats.periodTransactions,
    drillCategoryId,
    drillTag,
    tagSummaries,
    excludeFixedLarge,
  ]);

  const handleSaveBudget = async () => {
    const cents = Math.max(0, Math.abs(parseCents(budgetInput)));
    await onSaveBudgetSettings({
      ...budgetSettings,
      monthlyBudgetCents: cents,
    });
    setEditingBudget(false);
  };

  const handleSaveCatBudget = async (catId: string) => {
    const cents = Math.max(0, Math.abs(parseCents(catBudgetInput)));
    const nextCatBudgets = { ...budgetSettings.categoryBudgets };
    if (cents > 0) {
      nextCatBudgets[catId] = cents;
    } else {
      delete nextCatBudgets[catId];
    }
    await onSaveBudgetSettings({
      ...budgetSettings,
      categoryBudgets: nextCatBudgets,
    });
    setEditingCatBudgetId(null);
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
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg font-bold text-slate-900">收支统计与洞察</h1>

          {/* 3-Tab Switcher */}
          <div className="inline-flex bg-slate-100 p-0.5 rounded-xl text-[11px] font-medium">
            {[
              { id: 'overview', label: '概览' },
              { id: 'projects', label: '专项报销' },
              { id: 'recurring', label: '周期订阅' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id as StatsSubTab)}
                className={`px-2.5 py-1 rounded-lg transition ${
                  subTab === t.id
                    ? 'bg-white text-teal-800 font-semibold shadow-2xs'
                    : 'text-slate-500'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {subTab === 'overview' && (
          <>
            {availableMonths.length > 0 && (
              <MonthPillStrip
                availableMonths={availableMonths}
                selectedMonth={selectedMonth}
                onSelectMonth={onSelectMonth}
              />
            )}

            <div className="flex items-center justify-between gap-2 pt-0.5">
              {/* Accounting Mode Toggle (#1) */}
              <div className="inline-flex bg-slate-100 p-0.5 rounded-xl text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => setAccountingMode('cash')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    accountingMode === 'cash'
                      ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                      : 'text-slate-500'
                  }`}
                >
                  现金流水
                </button>
                <button
                  type="button"
                  onClick={() => setAccountingMode('amortized')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    accountingMode === 'amortized'
                      ? 'bg-white text-teal-800 font-semibold shadow-2xs'
                      : 'text-slate-500'
                  }`}
                >
                  按月分摊成本
                </button>
              </div>

              <button
                type="button"
                onClick={() => setExcludeFixedLarge((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border transition ${
                  excludeFixedLarge
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                <Pin size={11} />
                {excludeFixedLarge ? '已排除固定' : '排除固定大额'}
              </button>
            </div>
          </>
        )}
      </div>

      {/* SubTab 1: Overview */}
      {subTab === 'overview' && (
        <div className="p-4 space-y-4">
          {/* Spending Insights (#4) */}
          {insights.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200/75 p-3.5 space-y-2 shadow-2xs">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <TrendingUp size={14} className="text-teal-700 dark:text-teal-400" />
                当期消费波动洞察
              </div>
              <div className="space-y-1.5">
                {insights.map((ins) => (
                  <div
                    key={ins.id}
                    className={`text-xs px-3 py-2 rounded-xl border ${
                      ins.tone === 'warn'
                        ? 'bg-amber-50/70 border-amber-200/70 text-amber-900'
                        : ins.tone === 'good'
                          ? 'bg-emerald-50/70 border-emerald-200/70 text-emerald-900'
                          : 'bg-slate-50 border-slate-200/70 text-slate-700'
                    }`}
                  >
                    {ins.text}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Top Metrics */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200/75 p-4 shadow-2xs">
              <div className="text-xs text-slate-400">
                {accountingMode === 'amortized'
                  ? '分摊后净支出'
                  : excludeFixedLarge
                    ? '日常净支出'
                    : '实际净支出'}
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

          {/* Monthly Budget + Category Sub-budgets (#4) */}
          <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-3 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-800">月度预算与分类限额</span>
              <button
                type="button"
                onClick={() => {
                  setBudgetInput(budgetCents > 0 ? String(budgetCents / 100) : '');
                  setEditingBudget((v) => !v);
                }}
                className="inline-flex items-center gap-1 text-xs text-teal-700 dark:text-teal-400 font-medium"
              >
                <Pencil size={12} />
                {budgetCents > 0 ? '修改总预算' : '设置月预算'}
              </button>
            </div>

            {editingBudget && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="number"
                  inputMode="decimal"
                  value={budgetInput}
                  onChange={(e) => setBudgetInput(e.target.value)}
                  placeholder="输入月总预算（元，0 为关闭）"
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
                  当前总预算 {formatCents(budgetCents)}/月 · 选择具体月份查看执行进度
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs tabular-nums">
                    <span className="text-slate-600">
                      总计 {formatCents(stats.netExpense)} / {formatCents(budgetCents)} ({budgetPct}%)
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
                  可配置月总预算，并点击下方分类的「设限额」设置分类子预算
                </div>
              )
            )}
          </div>

          {/* Category Donut Chart + Ranking + Sub-budget Setting */}
          <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-800">分类支出构成</h2>
              <span className="text-[11px] text-slate-400">轻触圆环高亮 · 点击行看明细</span>
            </div>

            {stats.categories.length === 0 ? (
              <div className="text-xs text-slate-400 text-center py-8">当前时段暂无支出数据</div>
            ) : (
              <>
                <div className="flex items-center gap-4">
                  <div className="relative w-36 h-36 shrink-0">
                    <svg viewBox="0 0 160 160" className="w-full h-full -rotate-90">
                      <circle
                        cx="80"
                        cy="80"
                        r="56"
                        fill="none"
                        stroke="currentColor"
                        className="text-slate-100 dark:text-slate-800"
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

                {/* Category Rows with Sub-budget Progress */}
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  {donutSegments.map((cat) => {
                    const catLimit = budgetSettings.categoryBudgets?.[cat.categoryId] ?? 0;
                    const catBudgetPct =
                      catLimit > 0 && selectedMonth !== 'ALL'
                        ? Math.round((cat.netCents / catLimit) * 100)
                        : 0;
                    const isEditingThis = editingCatBudgetId === cat.categoryId;

                    return (
                      <div key={cat.categoryId} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <button
                            type="button"
                            onClick={() => setDrillCategoryId(cat.categoryId)}
                            className="flex items-center gap-2 flex-1 min-w-0 text-left"
                          >
                            <CategoryBadge
                              categoryId={cat.categoryId}
                              customCategories={allCategories}
                              size="sm"
                            />
                            <span className="font-medium text-slate-800 truncate">{cat.name}</span>
                            <span className="text-slate-400 tabular-nums shrink-0">{cat.pct}%</span>
                          </button>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setCatBudgetInput(catLimit > 0 ? String(catLimit / 100) : '');
                                setEditingCatBudgetId(isEditingThis ? null : cat.categoryId);
                              }}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500"
                            >
                              {catLimit > 0 ? `限 ${formatCents(catLimit)}` : '设限额'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDrillCategoryId(cat.categoryId)}
                              className="flex items-center gap-0.5 font-semibold text-slate-900 tabular-nums"
                            >
                              <span>{formatCents(cat.netCents)}</span>
                              <ChevronRight size={14} className="text-slate-300" />
                            </button>
                          </div>
                        </div>

                        {isEditingThis && (
                          <div className="flex items-center gap-1.5 pl-9 py-1">
                            <input
                              type="number"
                              inputMode="decimal"
                              value={catBudgetInput}
                              onChange={(e) => setCatBudgetInput(e.target.value)}
                              placeholder="月限额（元，0 清空）"
                              className="flex-1 text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveCatBudget(cat.categoryId)}
                              className="px-2.5 py-1 rounded-lg bg-teal-700 text-white text-xs font-medium"
                            >
                              确定
                            </button>
                          </div>
                        )}

                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${Math.min(100, Math.max(2, catLimit > 0 && selectedMonth !== 'ALL' ? catBudgetPct : cat.pct))}%`,
                              backgroundColor:
                                catLimit > 0 && catBudgetPct >= 100 ? '#e11d48' : cat.color,
                            }}
                          />
                        </div>
                        {catLimit > 0 && selectedMonth !== 'ALL' && (
                          <div className="text-[10px] text-slate-400 flex justify-between tabular-nums">
                            <span>子预算消耗 {catBudgetPct}%</span>
                            {cat.netCents > catLimit && (
                              <span className="text-rose-600 font-medium">
                                超支 {formatCents(cat.netCents - catLimit)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* Interactive Vertical Monthly Bar Chart */}
          {monthlyTrend.list.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-3 shadow-2xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-800">
                  {accountingMode === 'amortized' ? '月度分摊成本趋势' : '月度收支趋势'}
                </h2>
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
                        isSelected
                          ? 'bg-teal-50/80 ring-1 ring-teal-200 dark:bg-teal-950/60 dark:ring-teal-700'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-end gap-1 h-24">
                        <div
                          className="w-3 bg-teal-600 rounded-t-md transition-all duration-300"
                          style={{ height: `${expH}px` }}
                        />
                        <div
                          className="w-3 bg-emerald-400 rounded-t-md transition-all duration-300"
                          style={{ height: `${incH}px` }}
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

          {bankBalances.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-2.5 shadow-2xs">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <Landmark size={16} className="text-teal-700 dark:text-teal-400" />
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
      )}

      {/* SubTab 2: Projects (#Tags) & Pending Reimbursements (#2) */}
      {subTab === 'projects' && (
        <div className="p-4 space-y-4">
          {/* Pending Reimbursements Card */}
          <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-3 shadow-2xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <Receipt size={16} className="text-amber-600" />
                待报销垫付追踪
              </div>
              <span className="text-[11px] text-slate-400">详情页勾选「待报销」即纳入统计</span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="bg-slate-50 rounded-xl p-2.5">
                <div className="text-[10px] text-slate-400">总垫付</div>
                <div className="text-xs font-bold tabular-nums mt-0.5 text-slate-900">
                  {formatCents(reimbursementSummary.totalAdvanceCents)}
                </div>
              </div>
              <div className="bg-slate-50 rounded-xl p-2.5">
                <div className="text-[10px] text-slate-400">已核销/退款</div>
                <div className="text-xs font-bold tabular-nums mt-0.5 text-emerald-600">
                  {formatCents(reimbursementSummary.reimbursedCents)}
                </div>
              </div>
              <div className="bg-amber-50 rounded-xl p-2.5">
                <div className="text-[10px] text-amber-700">待收回净额</div>
                <div className="text-xs font-bold tabular-nums mt-0.5 text-amber-800">
                  {formatCents(reimbursementSummary.pendingCents)}
                </div>
              </div>
            </div>

            {reimbursementSummary.pendingItems.length === 0 ? (
              <div className="text-xs text-slate-400 text-center py-4">
                暂无未核销的垫付账单
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {reimbursementSummary.pendingItems.map((tx) => (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => onSelectTx(tx)}
                    className="w-full py-2.5 flex items-center justify-between gap-2 text-left text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800 truncate">{tx.merchant}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {tx.dateOnly} · {tx.accountName}
                      </div>
                    </div>
                    <span className="font-semibold tabular-nums text-amber-700 shrink-0">
                      待收 {formatCents(tx.amountCents - tx.refundedAmountCents)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* #Tag Project Ledgers */}
          <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-3 shadow-2xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <Hash size={16} className="text-teal-700 dark:text-teal-400" />
                专项 #标签 账本（{tagSummaries.length}）
              </div>
              <span className="text-[11px] text-slate-400">点击标签看全部明细</span>
            </div>

            {tagSummaries.length === 0 ? (
              <div className="text-xs text-slate-400 text-center py-6">
                还没有场景标签。在账单详情或账单页筛选后批量打标签（如 #旅行、#搬家）即可自动汇总。
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {tagSummaries.map((tg) => (
                  <button
                    key={tg.tag}
                    type="button"
                    onClick={() => setDrillTag(tg.tag)}
                    className="w-full py-3 flex items-center justify-between gap-2 text-left"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 px-2 py-0.5 rounded-full">
                          #{tg.tag}
                        </span>
                        <span className="text-[11px] text-slate-400">{tg.count} 笔</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
                        {tg.firstDate} ~ {tg.lastDate}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-sm font-bold tabular-nums text-slate-900">
                        {formatCents(tg.netExpenseCents)}
                      </span>
                      <ChevronRight size={14} className="text-slate-300" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SubTab 3: Recurring Subscription Radar (#3) */}
      {subTab === 'recurring' && (
        <div className="p-4 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-3 shadow-2xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <Repeat size={16} className="text-indigo-600" />
                周期订阅与刚性扣款雷达
              </div>
              <span className="text-[11px] text-slate-400">自动聚类规律周期扣款</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-slate-50 rounded-xl p-3">
                <div className="text-[11px] text-slate-400">预估每月固定</div>
                <div className="text-lg font-bold tabular-nums text-slate-900 mt-0.5">
                  {formatCents(recurringSummary.totalEstimatedMonthlyCents)}
                </div>
              </div>
              <div className="bg-slate-50 rounded-xl p-3">
                <div className="text-[11px] text-slate-400">折合年化成本</div>
                <div className="text-lg font-bold tabular-nums text-indigo-600 mt-0.5">
                  {formatCents(recurringSummary.totalEstimatedYearlyCents)}
                </div>
              </div>
            </div>
          </div>

          {recurringSummary.items.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/75 p-8 text-center text-xs text-slate-400 shadow-2xs">
              当前历史记录尚未发现规律性的包月/包年订阅或固定扣款（同商户连续 2 个以上周期或含会员续费关键词时自动识别）
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/75 divide-y divide-slate-100 shadow-2xs">
              {recurringSummary.items.map((item) => (
                <div key={item.key} className="p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <CategoryBadge
                      categoryId={item.categoryId}
                      customCategories={allCategories}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-900 truncate">
                          {item.merchant}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium shrink-0">
                          {item.cadence === 'monthly'
                            ? '按月'
                            : item.cadence === 'quarterly'
                              ? '按季'
                              : item.cadence === 'yearly'
                                ? '按年'
                                : '会员订阅'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1.5 tabular-nums">
                        <CalendarClock size={11} />
                        <span>
                          已扣 {item.occurrenceCount} 次 · 下次约 {item.nextExpectedDate}（
                          {item.daysUntilNext <= 0 ? '近期' : `${item.daysUntilNext}天后`}）
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0 space-y-1">
                    <div className="text-xs font-bold tabular-nums text-slate-900">
                      {formatCents(item.latestAmountCents)}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onMarkMerchantFixedLarge(item.merchant, !item.allMarkedFixed)
                      }
                      className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                        item.allMarkedFixed
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {item.allMarkedFixed ? '已标固定' : '标为固定'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Drill-down Sheet (Category or #Tag) */}
      {(drillCategoryId || drillTag) && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-[1px]">
          <div className="w-full max-w-lg bg-white rounded-t-3xl max-h-[82vh] flex flex-col safe-pb animate-sheet-up">
            <div className="w-10 h-1 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto mt-2.5" />
            <div className="flex items-center justify-between px-5 pt-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                {drillCategoryId ? (
                  <CategoryBadge
                    categoryId={drillCategoryId}
                    customCategories={allCategories}
                    size="sm"
                  />
                ) : (
                  <Hash size={16} className="text-teal-700" />
                )}
                <span className="font-semibold text-sm text-slate-900">
                  {drillTag
                    ? `#${drillTag}`
                    : getCategoryName(drillCategoryId!, allCategories)}{' '}
                  明细（{drillTxs.length} 笔）
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDrillCategoryId(null);
                  setDrillTag(null);
                }}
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
                    setDrillTag(null);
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
