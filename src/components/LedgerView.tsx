import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarRange,
  Download,
  Hash,
  Link2,
  Pin,
  Plus,
  Receipt,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  computePeriodSummary,
  groupFallbackMerchants,
  groupTransactionsByDay,
} from '../core/analytics';
import { CATEGORIES, getCategoryName } from '../core/categories';
import { formatCents } from '../core/money';
import type {
  BillSource,
  CategoryDef,
  Direction,
  SuspectPair,
  Transaction,
} from '../core/types';
import { CategoryBadge } from './CategoryBadge';
import { MonthPillStrip } from './MonthPillStrip';
import { formatDayHeader, getSourceMeta } from './uiHelpers';

export function LedgerView({
  transactions,
  allCategories = CATEGORIES,
  allUserTags = [],
  selectedMonth,
  availableMonths,
  suspectPairs,
  showBackupReminder,
  externalTagJump,
  externalOpenSuspect,
  onSelectMonth,
  onSelectTx,
  onOpenManual,
  onOpenImport,
  onOpenBatchCategorize,
  onBatchAddTag,
  onMergeSuspect,
  onDismissSuspect,
  onQuickBackup,
  onDismissBackupReminder,
}: {
  transactions: Transaction[];
  allCategories?: CategoryDef[];
  allUserTags?: string[];
  selectedMonth: string; // 'ALL' or 'YYYY-MM'
  availableMonths: string[];
  suspectPairs: SuspectPair[];
  showBackupReminder: boolean;
  externalTagJump?: { tag: string; seq: number } | null;
  externalOpenSuspect?: number;
  onSelectMonth: (m: string) => void;
  onSelectTx: (tx: Transaction) => void;
  onOpenManual: () => void;
  onOpenImport: () => void;
  onOpenBatchCategorize: () => void;
  onBatchAddTag: (txIds: string[], tag: string) => Promise<void>;
  onMergeSuspect: (pair: SuspectPair) => Promise<void>;
  onDismissSuspect: (pair: SuspectPair) => Promise<void>;
  onQuickBackup: () => Promise<void>;
  onDismissBackupReminder: () => void;
}) {
  const [search, setSearch] = useState('');
  const [dirFilter, setDirFilter] = useState<'active' | Direction | 'all'>('active');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'merged' | BillSource>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [showSuspectPanel, setShowSuspectPanel] = useState(false);
  const [showBatchTagBox, setShowBatchTagBox] = useState(false);
  const [batchTagInput, setBatchTagInput] = useState('');

  useEffect(() => {
    if (externalTagJump?.tag) {
      setTagFilter(externalTagJump.tag);
      setDirFilter('active');
    }
  }, [externalTagJump]);

  useEffect(() => {
    if (externalOpenSuspect && externalOpenSuspect > 0) {
      setShowSuspectPanel(true);
    }
  }, [externalOpenSuspect]);

  const summary = useMemo(
    () =>
      computePeriodSummary(transactions, {
        month: selectedMonth,
        customCategories: allCategories,
      }),
    [transactions, selectedMonth, allCategories]
  );

  const fallbackMerchantCount = useMemo(
    () => groupFallbackMerchants(transactions).length,
    [transactions]
  );

  const hasCustomFilterActive =
    Boolean(search.trim()) ||
    sourceFilter !== 'all' ||
    categoryFilter !== 'all' ||
    tagFilter !== 'all';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summary.periodTransactions.filter((t) => {
      if (dirFilter === 'active') {
        if (t.direction === 'transfer') return false;
      } else if (dirFilter !== 'all' && t.direction !== dirFilter) {
        return false;
      }

      if (sourceFilter === 'merged') {
        if (t.sources.length < 2) return false;
      } else if (sourceFilter !== 'all' && !t.sources.includes(sourceFilter)) {
        return false;
      }

      if (categoryFilter !== 'all' && t.categoryId !== categoryFilter) {
        return false;
      }

      if (tagFilter !== 'all' && !(t.userTags ?? []).includes(tagFilter)) {
        return false;
      }

      if (q) {
        const hay = `${t.merchant} ${t.description} ${t.accountName} ${t.note} ${(t.userTags ?? []).join(' ')} ${getCategoryName(
          t.categoryId,
          allCategories
        )}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    summary.periodTransactions,
    dirFilter,
    sourceFilter,
    categoryFilter,
    tagFilter,
    search,
    allCategories,
  ]);

  const groupedByDay = useMemo(() => groupTransactionsByDay(filtered), [filtered]);

  const hasTodoPills =
    fallbackMerchantCount > 0 ||
    suspectPairs.length > 0 ||
    (showBackupReminder && transactions.length > 0);

  const handleApplyBatchTag = async () => {
    const clean = batchTagInput.trim().replace(/^#/, '');
    if (!clean || filtered.length === 0) return;
    await onBatchAddTag(
      filtered.map((t) => t.id),
      clean
    );
    setBatchTagInput('');
    setShowBatchTagBox(false);
  };

  return (
    <div className="pb-24 md:pb-8 animate-fade-in">
      {/* Fintech Hero Header */}
      <div className="bg-gradient-to-br from-teal-800 via-teal-700 to-emerald-800 text-white px-4 md:px-6 pt-3 pb-5 rounded-b-3xl md:rounded-3xl shadow-sm safe-pt md:pt-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-base font-bold tracking-tight">简账</span>
          </div>

          <button
            type="button"
            onClick={onOpenManual}
            className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-full bg-emerald-50 text-teal-950 shadow-xs active:scale-95 transition"
          >
            <Plus size={14} strokeWidth={2.4} />
            记一笔
          </button>
        </div>

        {availableMonths.length > 0 && (
          <MonthPillStrip
            availableMonths={availableMonths}
            selectedMonth={selectedMonth}
            onSelectMonth={onSelectMonth}
            variant="dark"
          />
        )}

        <div className="pt-0.5 space-y-3">
          <div>
            <div className="text-xs text-teal-100/80">净支出</div>
            <div className="text-[32px] leading-tight font-bold tracking-tight tabular-nums mt-0.5">
              {formatCents(summary.netExpense)}
            </div>
            {summary.refunded > 0 && (
              <div className="text-[11px] text-teal-100/85 mt-0.5 tabular-nums">
                已扣减退款与冲销 {formatCents(summary.refunded)}
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white/10 backdrop-blur-xs rounded-2xl px-2.5 py-2">
              <div className="text-[10px] text-teal-100/75">收入</div>
              <div className="text-xs font-semibold tabular-nums mt-0.5 truncate">
                {formatCents(summary.income)}
              </div>
            </div>
            <div className="bg-white/10 backdrop-blur-xs rounded-2xl px-2.5 py-2">
              <div className="text-[10px] text-teal-100/75">退款冲抵</div>
              <div className="text-xs font-semibold tabular-nums mt-0.5 truncate">
                {formatCents(summary.refunded)}
              </div>
            </div>
            <div className="bg-white/10 backdrop-blur-xs rounded-2xl px-2.5 py-2">
              <div className="text-[10px] text-teal-100/75">合并记录</div>
              <div className="text-xs font-semibold tabular-nums mt-0.5">
                {summary.mergedCount} 笔
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Compact Smart Action Pills */}
      {hasTodoPills && (
        <div className="px-4 pt-3 space-y-2">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {suspectPairs.length > 0 && (
              <button
                type="button"
                onClick={() => setShowSuspectPanel((v) => !v)}
                className={`shrink-0 inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full border transition ${
                  showSuspectPanel
                    ? 'bg-orange-600 text-white border-orange-600'
                    : 'bg-orange-50 text-orange-800 border-orange-200/80'
                }`}
              >
                <AlertTriangle size={13} />
                疑似重复 ({suspectPairs.length})
              </button>
            )}

            {fallbackMerchantCount > 0 && (
              <button
                type="button"
                onClick={onOpenBatchCategorize}
                className="shrink-0 inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200/80 active:scale-95 transition"
              >
                <Sparkles size={13} className="text-amber-600" />
                待归类商户 ({fallbackMerchantCount})
              </button>
            )}

            {showBackupReminder && transactions.length > 0 && (
              <div className="shrink-0 inline-flex items-center rounded-full bg-sky-50 border border-sky-200/80 pl-3 pr-1 py-1 gap-1.5 text-xs text-sky-900">
                <button
                  type="button"
                  onClick={onQuickBackup}
                  className="inline-flex items-center gap-1 font-medium"
                >
                  <Download size={12} className="text-sky-700" />
                  备份提醒
                </button>
                <button
                  type="button"
                  onClick={onDismissBackupReminder}
                  className="p-0.5 rounded-full text-sky-400 hover:text-sky-700"
                  aria-label="关闭提醒"
                >
                  <X size={12} />
                </button>
              </div>
            )}
          </div>

          {showSuspectPanel && suspectPairs.length > 0 && (
            <div className="bg-white border border-orange-200 rounded-2xl p-3 space-y-2 text-xs shadow-2xs animate-fade-in">
              <div className="flex items-center justify-between text-orange-900 font-semibold">
                <span>疑似重复记录（合并后按银行实扣金额计入）</span>
                <button
                  type="button"
                  onClick={() => setShowSuspectPanel(false)}
                  className="text-slate-400 p-0.5"
                >
                  <X size={14} />
                </button>
              </div>
              {suspectPairs.map((p) => (
                <div
                  key={p.id}
                  className="bg-orange-50/50 rounded-xl border border-orange-100 p-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 truncate">
                      {p.walletMerchant} ({formatCents(p.walletAmountCents)}) ↔{' '}
                      {p.cmbMerchant} ({formatCents(p.cmbAmountCents)})
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {p.walletDateOnly} · 差额 {formatCents(p.diffCents)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onMergeSuspect(p)}
                      className="px-2.5 py-1 rounded-lg bg-teal-700 text-white font-medium"
                    >
                      合并
                    </button>
                    <button
                      type="button"
                      onClick={() => onDismissSuspect(p)}
                      className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600"
                    >
                      忽略
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Search & Filters */}
      <div className="px-4 pt-3 space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="flex-1 relative">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索商户、商品、#标签或备注"
              className="w-full bg-white border border-slate-200/90 rounded-2xl pl-9 pr-8 py-2.5 text-sm shadow-2xs focus:outline-none focus:border-teal-600"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
              >
                <X size={15} />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowMoreFilters((v) => !v)}
            className={`p-2.5 rounded-2xl border shadow-2xs transition ${
              showMoreFilters ||
              sourceFilter !== 'all' ||
              categoryFilter !== 'all' ||
              tagFilter !== 'all'
                ? 'bg-teal-50 border-teal-600 text-teal-700'
                : 'bg-white border-slate-200/90 text-slate-600'
            }`}
            aria-label="更多筛选"
          >
            <SlidersHorizontal size={17} />
          </button>
        </div>

        {/* Direction Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {[
            { id: 'active', label: '收支明细' },
            { id: 'expense', label: '支出' },
            { id: 'income', label: '收入' },
            { id: 'refund', label: '退款' },
            { id: 'transfer', label: '内部流转' },
            { id: 'all', label: '全部记录' },
          ].map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setDirFilter(chip.id as typeof dirFilter)}
              className={`shrink-0 text-xs px-3 py-1.5 rounded-full font-medium transition ${
                dirFilter === chip.id
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'bg-white text-slate-600 border border-slate-200/80'
              }`}
            >
              {chip.label}
            </button>
          ))}
          {tagFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setTagFilter('all')}
              className="shrink-0 inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-full font-medium bg-teal-50 text-teal-800 border border-teal-200"
            >
              <span>#{tagFilter}</span>
              <X size={12} />
            </button>
          )}
        </div>

        {showMoreFilters && (
          <div className="bg-white border border-slate-200/80 rounded-2xl p-3.5 space-y-3 shadow-2xs animate-fade-in">
            <div>
              <div className="text-[11px] font-medium text-slate-400 mb-1.5">账单来源</div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'all', label: '不限来源' },
                  { id: 'merged', label: '跨渠道已合并' },
                  { id: 'wechat', label: '微信' },
                  { id: 'alipay', label: '支付宝' },
                  { id: 'jd', label: '京东' },
                  { id: 'meituan', label: '美团' },
                  { id: 'cmb', label: '招商银行' },
                  { id: 'manual', label: '手动' },
                ].map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSourceFilter(s.id as typeof sourceFilter)}
                    className={`text-xs px-2.5 py-1 rounded-xl font-medium ${
                      sourceFilter === s.id
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <div className="text-[11px] font-medium text-slate-400 mb-1">分类筛选</div>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2"
                >
                  <option value="all">全部分类</option>
                  {allCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-400 mb-1">专项 #标签</div>
                <select
                  value={tagFilter}
                  onChange={(e) => setTagFilter(e.target.value)}
                  className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2"
                >
                  <option value="all">全部标签</option>
                  {allUserTags.map((t) => (
                    <option key={t} value={t}>
                      #{t}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}

        {/* Batch Tag Action when Filtered */}
        {hasCustomFilterActive && filtered.length > 0 && (
          <div className="bg-white border border-teal-200/80 rounded-2xl px-3.5 py-2 text-xs flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-slate-600">
                当前筛选命中 <strong className="text-slate-900">{filtered.length}</strong> 笔
              </span>
              <button
                type="button"
                onClick={() => setShowBatchTagBox((v) => !v)}
                className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-semibold"
              >
                <Hash size={12} />
                {showBatchTagBox ? '收起' : '批量打 #标签'}
              </button>
            </div>
            {showBatchTagBox && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={batchTagInput}
                  onChange={(e) => setBatchTagInput(e.target.value)}
                  placeholder="输入标签（如：南京旅行 或 待报销）"
                  className="flex-1 text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5"
                />
                <button
                  type="button"
                  onClick={handleApplyBatchTag}
                  className="px-3 py-1.5 rounded-xl bg-teal-700 text-white font-semibold"
                >
                  应用到 {filtered.length} 笔
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Transaction List */}
      <div className="px-4 pt-3 space-y-3">
        {groupedByDay.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200/80 p-8 text-center space-y-3 shadow-2xs">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-800">
                {transactions.length === 0 ? '暂无账单记录' : '无匹配记录'}
              </div>
              {transactions.length === 0 && (
                <div className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                  支持导入微信、支付宝、京东、美团及招行账单，自动合并重复记录并扣减退款。
                </div>
              )}
            </div>
            {transactions.length === 0 && (
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onOpenImport}
                  className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold"
                >
                  导入账单
                </button>
                <button
                  type="button"
                  onClick={onOpenManual}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold"
                >
                  记一笔
                </button>
              </div>
            )}
          </div>
        ) : (
          groupedByDay.map((grp) => (
            <div
              key={grp.dateOnly}
              className="bg-white rounded-2xl border border-slate-200/75 overflow-hidden shadow-2xs"
            >
              <div className="flex items-center justify-between px-3.5 py-2 bg-slate-50/70 border-b border-slate-100 text-xs">
                <span className="font-semibold text-slate-700 tabular-nums">
                  {formatDayHeader(grp.dateOnly)}
                </span>
                <div className="flex items-center gap-3 text-[11px] tabular-nums text-slate-500">
                  {grp.dayIncome > 0 && (
                    <span className="text-emerald-600 font-medium">
                      收 {formatCents(grp.dayIncome)}
                    </span>
                  )}
                  {grp.dayNetExpense > 0 && <span>净支 {formatCents(grp.dayNetExpense)}</span>}
                </div>
              </div>

              <div className="divide-y divide-slate-100/80">
                {grp.items.map((tx) => {
                  const isRefund = tx.direction === 'refund';
                  const isTransfer = tx.direction === 'transfer';
                  const isIncome = tx.direction === 'income';
                  const fullyRefunded =
                    tx.direction === 'expense' && tx.refundedAmountCents >= tx.amountCents;
                  const partiallyRefunded =
                    tx.direction === 'expense' &&
                    tx.refundedAmountCents > 0 &&
                    tx.refundedAmountCents < tx.amountCents;
                  const catName = isTransfer
                    ? '内部流转'
                    : getCategoryName(tx.categoryId, allCategories);

                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => onSelectTx(tx)}
                      className="w-full text-left px-3.5 py-3 flex items-center gap-3 active:bg-slate-50/90 transition"
                    >
                      <CategoryBadge
                        categoryId={isTransfer ? 'other_expense' : tx.categoryId}
                        customCategories={allCategories}
                      />

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-[14px] font-medium truncate ${
                              fullyRefunded ? 'line-through text-slate-400' : 'text-slate-900'
                            }`}
                          >
                            {tx.merchant}
                          </span>
                          {tx.sources.length >= 2 && (
                            <span
                              title="已跨渠道合并"
                              className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md bg-teal-50 text-teal-700 font-medium shrink-0"
                            >
                              <Link2 size={10} />
                              {tx.sources.length >= 3 ? '三方' : '合并'}
                            </span>
                          )}
                          {tx.amortizeMonths && tx.amortizeMonths >= 2 && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md bg-sky-50 text-sky-700 font-medium shrink-0">
                              <CalendarRange size={9} />
                              分摊{tx.amortizeMonths}期
                            </span>
                          )}
                          {tx.reimbursable && !fullyRefunded && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-700 font-medium shrink-0">
                              <Receipt size={9} />
                              待报销
                            </span>
                          )}
                          {tx.isFixedLarge && !tx.amortizeMonths && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-medium shrink-0">
                              <Pin size={9} />
                              固定
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5 min-w-0">
                          <span className="tabular-nums shrink-0">
                            {tx.datetime.slice(11, 16)}
                          </span>
                          <span className="shrink-0">·</span>
                          <span className="shrink-0 text-slate-500">{catName}</span>
                          <span className="inline-flex items-center gap-0.5 shrink-0">
                            {tx.sources.map((src) => {
                              const meta = getSourceMeta(src);
                              return (
                                <span
                                  key={src}
                                  className={`text-[9px] leading-none px-1 py-0.5 rounded border font-medium ${meta.chipCls}`}
                                >
                                  {meta.shortLabel}
                                </span>
                              );
                            })}
                          </span>
                          {(tx.userTags ?? []).slice(0, 1).map((tag) => (
                            <span
                              key={tag}
                              className="text-[10px] text-teal-700 dark:text-teal-400 shrink-0 font-medium"
                            >
                              #{tag}
                            </span>
                          ))}
                          {(tx.note || tx.description) && (
                            <span className="truncate">
                              · {tx.note || tx.description}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0 pl-1">
                        <div
                          className={`text-[14px] font-semibold tabular-nums ${
                            isIncome || isRefund
                              ? 'text-emerald-600'
                              : isTransfer
                                ? 'text-slate-400'
                                : fullyRefunded
                                  ? 'text-slate-400 line-through'
                                  : 'text-slate-900'
                          }`}
                        >
                          {isIncome || isRefund
                            ? '+'
                            : tx.direction === 'expense'
                              ? '-'
                              : ''}
                          {formatCents(tx.amountCents)}
                        </div>
                        {fullyRefunded && (
                          <div className="text-[10px] text-emerald-600 font-medium">
                            已全额退
                          </div>
                        )}
                        {partiallyRefunded && (
                          <div className="text-[10px] text-teal-700 font-medium tabular-nums">
                            净 {formatCents(tx.amountCents - tx.refundedAmountCents)}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
