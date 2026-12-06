import { getCategoryName } from './categories';
import { addDays, addMonths, diffDays, diffMonths } from './money';
import { isBankSource } from './sources';
import type {
  BudgetSettings,
  CategoryDef,
  SourceRecord,
  Transaction,
} from './types';

export type AccountingMode = 'cash' | 'amortized';

export interface CategoryBreakdownItem {
  categoryId: string;
  name: string;
  netCents: number;
  count: number;
}

export interface PeriodSummary {
  periodTransactions: Transaction[];
  grossExpense: number;
  refunded: number;
  netExpense: number;
  income: number;
  surplus: number;
  fixedLargeNet: number;
  mergedCount: number;
  amortizedCount: number;
  categories: CategoryBreakdownItem[];
  accounts: { name: string; netCents: number }[];
  merchants: { merchant: string; netCents: number; count: number }[];
}

export interface MonthlyTrendPoint {
  month: string;
  netExpense: number;
  income: number;
}

export interface BankBalanceSnapshot {
  accountName: string;
  balanceCents: number;
  dateOnly: string;
  orderKey: string;
}

export interface FallbackMerchantGroup {
  merchant: string;
  direction: 'expense' | 'income';
  count: number;
  totalCents: number;
}

export interface DailyTransactionGroup {
  dateOnly: string;
  dayNetExpense: number;
  dayIncome: number;
  items: Transaction[];
}

export interface TagSummary {
  tag: string;
  count: number;
  netExpenseCents: number;
  incomeCents: number;
  firstDate: string;
  lastDate: string;
  transactions: Transaction[];
}

export interface ReimbursementSummary {
  totalAdvanceCents: number;
  reimbursedCents: number;
  pendingCents: number;
  pendingItems: Transaction[];
  settledItems: Transaction[];
}

export interface RecurringSubscriptionItem {
  key: string;
  merchant: string;
  categoryId: string;
  cadence: 'monthly' | 'quarterly' | 'yearly' | 'subscription';
  latestAmountCents: number;
  estimatedMonthlyCents: number;
  estimatedYearlyCents: number;
  occurrenceCount: number;
  lastDate: string;
  nextExpectedDate: string;
  daysUntilNext: number;
  allMarkedFixed: boolean;
}

export interface RecurringSummary {
  items: RecurringSubscriptionItem[];
  totalEstimatedMonthlyCents: number;
  totalEstimatedYearlyCents: number;
}

export interface SpendingInsight {
  id: string;
  tone: 'info' | 'warn' | 'good';
  text: string;
}

/**
 * Return the amortized net expense share (integer cents) of `tx` belonging to
 * `targetMonth` ('YYYY-MM'). Remainder cents sit on the first month so the sum
 * over all `N` months strictly equals `net`.
 */
export function getAmortizedShareForMonth(
  tx: Transaction,
  targetMonth: string
): number {
  if (tx.direction !== 'expense') return 0;
  const net = Math.max(0, tx.amountCents - tx.refundedAmountCents);
  if (net === 0) return 0;

  if (!tx.amortizeMonths || tx.amortizeMonths < 2) {
    return tx.dateOnly.startsWith(targetMonth) ? net : 0;
  }

  const startYm = tx.dateOnly.slice(0, 7);
  const offset = diffMonths(startYm, targetMonth);
  if (offset < 0 || offset >= tx.amortizeMonths) return 0;

  const base = Math.floor(net / tx.amortizeMonths);
  const rem = net - base * tx.amortizeMonths;
  return offset === 0 ? base + rem : base;
}

function collectTransactionMonths(
  transactions: Transaction[],
  accountingMode: AccountingMode
): string[] {
  const set = new Set<string>();
  for (const tx of transactions) {
    const startYm = tx.dateOnly.slice(0, 7);
    set.add(startYm);
    if (
      accountingMode === 'amortized' &&
      tx.direction === 'expense' &&
      tx.amortizeMonths &&
      tx.amortizeMonths >= 2
    ) {
      for (let i = 1; i < tx.amortizeMonths; i++) {
        set.add(addMonths(startYm, i));
      }
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/**
 * Compute authoritative net expense, income, AA/refund offsets, category ranking,
 * account breakdown, and top merchants for a period (`'ALL'` or `'YYYY-MM'`).
 */
export function computePeriodSummary(
  transactions: Transaction[],
  opts?: {
    month?: string;
    excludeFixedLarge?: boolean;
    accountingMode?: AccountingMode;
    customCategories?: CategoryDef[];
  }
): PeriodSummary {
  const month = opts?.month ?? 'ALL';
  const excludeFixedLarge = Boolean(opts?.excludeFixedLarge);
  const accountingMode: AccountingMode = opts?.accountingMode ?? 'cash';
  const customCats = opts?.customCategories ?? [];

  const isAmortizedMonthView = accountingMode === 'amortized' && month !== 'ALL';

  const periodTransactions =
    month === 'ALL'
      ? transactions
      : transactions.filter((t) => {
          if (t.dateOnly.startsWith(month)) return true;
          if (isAmortizedMonthView && getAmortizedShareForMonth(t, month) > 0) {
            return true;
          }
          return false;
        });

  let grossExpense = 0;
  let refunded = 0;
  let income = 0;
  let fixedLargeNet = 0;
  let mergedCount = 0;
  let amortizedCount = 0;

  const byCat = new Map<string, CategoryBreakdownItem>();
  const byAccount = new Map<string, number>();
  const byMerchant = new Map<
    string,
    { merchant: string; netCents: number; count: number }
  >();

  for (const tx of periodTransactions) {
    if (tx.dateOnly.startsWith(month) || month === 'ALL') {
      if (
        tx.mergeKind === '1to1' ||
        tx.mergeKind === 'n_to_1' ||
        tx.mergeKind === '3tier' ||
        tx.mergeKind === 'manual'
      ) {
        mergedCount++;
      }
    }

    if (tx.direction === 'expense') {
      if (tx.amortizeMonths && tx.amortizeMonths >= 2) amortizedCount++;

      const net = isAmortizedMonthView
        ? getAmortizedShareForMonth(tx, month)
        : Math.max(0, tx.amountCents - tx.refundedAmountCents);

      if (tx.isFixedLarge) {
        fixedLargeNet += net;
        if (excludeFixedLarge) continue;
      }

      if (isAmortizedMonthView) {
        grossExpense += net;
        if (tx.dateOnly.startsWith(month)) {
          refunded += tx.refundedAmountCents;
        }
      } else {
        grossExpense += tx.amountCents;
        refunded += tx.refundedAmountCents;
      }

      if (net > 0) {
        const cEntry = byCat.get(tx.categoryId) ?? {
          categoryId: tx.categoryId,
          name: getCategoryName(tx.categoryId, customCats),
          netCents: 0,
          count: 0,
        };
        cEntry.netCents += net;
        cEntry.count++;
        byCat.set(tx.categoryId, cEntry);

        byAccount.set(tx.accountName, (byAccount.get(tx.accountName) ?? 0) + net);
        const mEntry = byMerchant.get(tx.merchant) ?? {
          merchant: tx.merchant,
          netCents: 0,
          count: 0,
        };
        mEntry.netCents += net;
        mEntry.count++;
        byMerchant.set(tx.merchant, mEntry);
      }
    } else if (
      tx.direction === 'income' &&
      !tx.manualOffsetTargetId &&
      (month === 'ALL' || tx.dateOnly.startsWith(month))
    ) {
      income += tx.amountCents;
    } else if (
      tx.direction === 'refund' &&
      !tx.linkedExpenseId &&
      (month === 'ALL' || tx.dateOnly.startsWith(month))
    ) {
      refunded += tx.amountCents;
    }
  }

  const netExpense = isAmortizedMonthView
    ? Math.max(0, grossExpense)
    : Math.max(0, grossExpense - refunded);

  return {
    periodTransactions,
    grossExpense,
    refunded,
    netExpense,
    income,
    surplus: income - netExpense,
    fixedLargeNet,
    mergedCount,
    amortizedCount,
    categories: Array.from(byCat.values())
      .filter((c) => c.netCents > 0)
      .sort((a, b) => b.netCents - a.netCents),
    accounts: Array.from(byAccount.entries())
      .map(([name, netCents]) => ({ name, netCents }))
      .sort((a, b) => b.netCents - a.netCents),
    merchants: Array.from(byMerchant.values())
      .sort((a, b) => b.netCents - a.netCents)
      .slice(0, 8),
  };
}

export function computeMonthlyTrend(
  transactions: Transaction[],
  opts?: {
    excludeFixedLarge?: boolean;
    maxMonths?: number;
    accountingMode?: AccountingMode;
  }
): { list: MonthlyTrendPoint[]; maxVal: number } {
  const excludeFixedLarge = Boolean(opts?.excludeFixedLarge);
  const maxMonths = opts?.maxMonths ?? 8;
  const accountingMode: AccountingMode = opts?.accountingMode ?? 'cash';

  const months = collectTransactionMonths(transactions, accountingMode);
  const map = new Map<string, MonthlyTrendPoint>(
    months.map((m) => [m, { month: m, netExpense: 0, income: 0 }])
  );

  for (const tx of transactions) {
    if (tx.direction === 'expense') {
      if (excludeFixedLarge && tx.isFixedLarge) continue;
      const startYm = tx.dateOnly.slice(0, 7);
      if (accountingMode === 'amortized' && tx.amortizeMonths && tx.amortizeMonths >= 2) {
        for (let i = 0; i < tx.amortizeMonths; i++) {
          const m = addMonths(startYm, i);
          const entry = map.get(m);
          if (entry) entry.netExpense += getAmortizedShareForMonth(tx, m);
        }
      } else {
        const entry = map.get(startYm);
        if (entry) {
          entry.netExpense += Math.max(0, tx.amountCents - tx.refundedAmountCents);
        }
      }
    } else if (tx.direction === 'income' && !tx.manualOffsetTargetId) {
      const m = tx.dateOnly.slice(0, 7);
      const entry = map.get(m);
      if (entry) entry.income += tx.amountCents;
    }
  }

  const list = Array.from(map.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-maxMonths);
  const maxVal = Math.max(1, ...list.flatMap((x) => [x.netExpense, x.income]));
  return { list, maxVal };
}

export function computeLatestBankBalances(
  sourceRecords: SourceRecord[]
): BankBalanceSnapshot[] {
  const map = new Map<string, BankBalanceSnapshot>();
  for (const r of sourceRecords) {
    if (!isBankSource(r.source) || r.balanceCents === undefined) continue;
    const orderKey = `${r.dateOnly}_${r.datetime}`;
    const prev = map.get(r.accountName);
    if (!prev || orderKey >= prev.orderKey) {
      map.set(r.accountName, {
        accountName: r.accountName,
        balanceCents: r.balanceCents,
        dateOnly: r.dateOnly,
        orderKey,
      });
    }
  }
  return Array.from(map.values());
}

export function groupFallbackMerchants(
  transactions: Transaction[]
): FallbackMerchantGroup[] {
  const map = new Map<string, FallbackMerchantGroup>();
  for (const tx of transactions) {
    if (tx.direction !== 'expense' && tx.direction !== 'income') continue;
    if (tx.categoryOrigin !== 'fallback') continue;
    const key = `${tx.direction}::${tx.merchant}`;
    const existing = map.get(key) ?? {
      merchant: tx.merchant,
      direction: tx.direction,
      count: 0,
      totalCents: 0,
    };
    existing.count += 1;
    existing.totalCents += tx.amountCents;
    map.set(key, existing);
  }
  return Array.from(map.values()).sort((a, b) => b.totalCents - a.totalCents);
}

export function groupTransactionsByDay(
  transactions: Transaction[]
): DailyTransactionGroup[] {
  const groups: DailyTransactionGroup[] = [];
  const map = new Map<string, DailyTransactionGroup>();

  for (const t of transactions) {
    let grp = map.get(t.dateOnly);
    if (!grp) {
      grp = { dateOnly: t.dateOnly, dayNetExpense: 0, dayIncome: 0, items: [] };
      map.set(t.dateOnly, grp);
      groups.push(grp);
    }
    grp.items.push(t);
    if (t.direction === 'expense') {
      grp.dayNetExpense += Math.max(0, t.amountCents - t.refundedAmountCents);
    } else if (t.direction === 'income' && !t.manualOffsetTargetId) {
      grp.dayIncome += t.amountCents;
    }
  }
  return groups;
}

export function computeTagSummaries(transactions: Transaction[]): TagSummary[] {
  const map = new Map<string, TagSummary>();
  for (const tx of transactions) {
    for (const rawTag of tx.userTags ?? []) {
      const tag = rawTag.trim();
      if (!tag) continue;
      const prev = map.get(tag) ?? {
        tag,
        count: 0,
        netExpenseCents: 0,
        incomeCents: 0,
        firstDate: tx.dateOnly,
        lastDate: tx.dateOnly,
        transactions: [],
      };
      prev.count += 1;
      prev.transactions.push(tx);
      if (tx.dateOnly < prev.firstDate) prev.firstDate = tx.dateOnly;
      if (tx.dateOnly > prev.lastDate) prev.lastDate = tx.dateOnly;
      if (tx.direction === 'expense') {
        prev.netExpenseCents += Math.max(0, tx.amountCents - tx.refundedAmountCents);
      } else if (tx.direction === 'income' && !tx.manualOffsetTargetId) {
        prev.incomeCents += tx.amountCents;
      }
      map.set(tag, prev);
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => b.netExpenseCents - a.netExpenseCents || b.count - a.count
  );
}

export function computeReimbursementSummary(
  transactions: Transaction[]
): ReimbursementSummary {
  const marked = transactions.filter(
    (t) =>
      t.direction === 'expense' &&
      (t.reimbursable || t.userTags?.includes('待报销'))
  );
  let totalAdvanceCents = 0;
  let reimbursedCents = 0;
  const pendingItems: Transaction[] = [];
  const settledItems: Transaction[] = [];

  for (const tx of marked) {
    totalAdvanceCents += tx.amountCents;
    const recovered = Math.min(tx.amountCents, tx.refundedAmountCents);
    reimbursedCents += recovered;
    if (tx.amountCents - tx.refundedAmountCents > 0) {
      pendingItems.push(tx);
    } else {
      settledItems.push(tx);
    }
  }

  return {
    totalAdvanceCents,
    reimbursedCents,
    pendingCents: Math.max(0, totalAdvanceCents - reimbursedCents),
    pendingItems,
    settledItems,
  };
}

function normalizeMerchantKey(merchant: string): string {
  return merchant
    .replace(/[-－—]?\s*订单编号\d+.*$/i, '')
    .replace(/\d{4}[-/年]\d{1,2}(?:[-/月]\d{1,2}日?)?/g, '')
    .replace(/[（(][^()（）]{0,12}[)）]/g, '')
    .replace(/\s+/g, '')
    .trim()
    .toLowerCase();
}

const SUBSCRIPTION_KEYWORD_RE =
  /会员|VIP|自动续费|连续包月|包月|包年|PLUS|iCloud|Apple\s*One|宽带|话费|房租|物业/i;

export function detectRecurringSubscriptions(
  transactions: Transaction[],
  todayDateOnly: string = new Date().toISOString().slice(0, 10)
): RecurringSummary {
  const byKey = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    if (tx.direction !== 'expense') continue;
    const net = Math.max(0, tx.amountCents - tx.refundedAmountCents);
    if (net <= 0) continue;
    const key = normalizeMerchantKey(tx.merchant);
    if (!key) continue;
    const list = byKey.get(key) ?? [];
    list.push(tx);
    byKey.set(key, list);
  }

  const items: RecurringSubscriptionItem[] = [];

  for (const [key, list] of byKey) {
    const asc = [...list].sort((a, b) => a.dateOnly.localeCompare(b.dateOnly));
    const latest = asc[asc.length - 1];
    const netAmounts = asc.map((t) => Math.max(0, t.amountCents - t.refundedAmountCents));
    const latestAmount = netAmounts[netAmounts.length - 1];
    const isSubKeyword = SUBSCRIPTION_KEYWORD_RE.test(
      `${latest.merchant} ${latest.description}`
    );

    // Deduplicate same-day double entries when measuring billing cycle intervals
    const uniqueDays: string[] = [];
    for (const t of asc) {
      if (uniqueDays[uniqueDays.length - 1] !== t.dateOnly) {
        uniqueDays.push(t.dateOnly);
      }
    }

    if (!isSubKeyword && uniqueDays.length < 3) continue;

    const intervals: number[] = [];
    for (let i = 1; i < uniqueDays.length; i++) {
      intervals.push(diffDays(uniqueDays[i - 1], uniqueDays[i]));
    }
    intervals.sort((a, b) => a - b);
    const medianGap =
      intervals.length > 0 ? intervals[Math.floor(intervals.length / 2)] : 0;

    const meanAmt =
      netAmounts.reduce((acc, a) => acc + a, 0) / netAmounts.length;
    const maxDev = Math.max(...netAmounts.map((a) => Math.abs(a - meanAmt)));
    const amountConsistent = meanAmt > 0 && maxDev / meanAmt <= 0.35;

    let cadence: RecurringSubscriptionItem['cadence'] | null = null;
    let cycleDays = 30;
    let monthly = latestAmount;
    let yearly = latestAmount * 12;

    if (intervals.length >= 1 && medianGap >= 24 && medianGap <= 37 && amountConsistent) {
      cadence = 'monthly';
      cycleDays = 30;
      monthly = Math.round(meanAmt);
      yearly = monthly * 12;
    } else if (intervals.length >= 1 && medianGap >= 80 && medianGap <= 105 && amountConsistent) {
      cadence = 'quarterly';
      cycleDays = 91;
      monthly = Math.round(meanAmt / 3);
      yearly = Math.round(meanAmt * 4);
    } else if (intervals.length >= 1 && medianGap >= 345 && medianGap <= 385 && amountConsistent) {
      cadence = 'yearly';
      cycleDays = 365;
      monthly = Math.round(meanAmt / 12);
      yearly = Math.round(meanAmt);
    } else if (isSubKeyword) {
      cadence = /年|Annual/i.test(`${latest.merchant} ${latest.description}`)
        ? 'yearly'
        : 'subscription';
      cycleDays = cadence === 'yearly' ? 365 : 30;
      monthly = cadence === 'yearly' ? Math.round(latestAmount / 12) : latestAmount;
      yearly = cadence === 'yearly' ? latestAmount : latestAmount * 12;
    }

    if (!cadence) continue;

    let nextExpected = addDays(latest.dateOnly, cycleDays);
    while (nextExpected < todayDateOnly) {
      nextExpected = addDays(nextExpected, cycleDays);
    }
    const daysUntilNext = diffDays(todayDateOnly, nextExpected);

    items.push({
      key,
      merchant: latest.merchant,
      categoryId: latest.categoryId,
      cadence,
      latestAmountCents: latestAmount,
      estimatedMonthlyCents: monthly,
      estimatedYearlyCents: yearly,
      occurrenceCount: asc.length,
      lastDate: latest.dateOnly,
      nextExpectedDate: nextExpected,
      daysUntilNext,
      allMarkedFixed: asc.every((t) => Boolean(t.isFixedLarge)),
    });
  }

  items.sort((a, b) => b.estimatedMonthlyCents - a.estimatedMonthlyCents);
  return {
    items,
    totalEstimatedMonthlyCents: items.reduce(
      (acc, i) => acc + i.estimatedMonthlyCents,
      0
    ),
    totalEstimatedYearlyCents: items.reduce(
      (acc, i) => acc + i.estimatedYearlyCents,
      0
    ),
  };
}

export function computeSpendingInsights(
  transactions: Transaction[],
  opts: {
    selectedMonth: string;
    budgetSettings: BudgetSettings;
    excludeFixedLarge?: boolean;
    accountingMode?: AccountingMode;
    customCategories?: CategoryDef[];
  }
): SpendingInsight[] {
  const {
    selectedMonth,
    budgetSettings,
    excludeFixedLarge = false,
    accountingMode = 'cash',
    customCategories = [],
  } = opts;
  const insights: SpendingInsight[] = [];

  if (selectedMonth === 'ALL') {
    const tagCount = computeTagSummaries(transactions).length;
    if (tagCount > 0) {
      insights.push({
        id: 'tags_all',
        tone: 'info',
        text: `已沉淀 ${tagCount} 个专项标签账本，切换任意具体月份可查看环比波动`,
      });
    }
    return insights;
  }

  const current = computePeriodSummary(transactions, {
    month: selectedMonth,
    excludeFixedLarge,
    accountingMode,
    customCategories,
  });

  // Collect up to 3 preceding months that have expenses
  const allMonths = Array.from(
    new Set(transactions.map((t) => t.dateOnly.slice(0, 7)))
  )
    .filter((m) => m < selectedMonth)
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 3);

  if (allMonths.length > 0 && current.netExpense > 0) {
    const priorSummaries = allMonths.map((m) =>
      computePeriodSummary(transactions, {
        month: m,
        excludeFixedLarge,
        accountingMode,
        customCategories,
      })
    );
    const avgNet = Math.round(
      priorSummaries.reduce((acc, s) => acc + s.netExpense, 0) /
        priorSummaries.length
    );

    if (avgNet > 0) {
      const pctDiff = Math.round(((current.netExpense - avgNet) / avgNet) * 100);
      if (Math.abs(pctDiff) >= 8) {
        insights.push({
          id: 'mom_total',
          tone: pctDiff > 15 ? 'warn' : pctDiff < -8 ? 'good' : 'info',
          text:
            pctDiff > 0
              ? `当月净支出较近 ${priorSummaries.length} 月均值上升 +${pctDiff}%`
              : `当月净支出较近 ${priorSummaries.length} 月均值节省 ${Math.abs(pctDiff)}%`,
        });
      }
    }

    // Category surge check
    let topSurge: { name: string; pct: number } | null = null;
    for (const cat of current.categories) {
      if (cat.netCents < 10000) continue;
      const priorCatAvg =
        priorSummaries.reduce(
          (acc, s) =>
            acc +
            (s.categories.find((c) => c.categoryId === cat.categoryId)?.netCents ??
              0),
          0
        ) / priorSummaries.length;
      if (priorCatAvg >= 5000) {
        const catPct = Math.round(((cat.netCents - priorCatAvg) / priorCatAvg) * 100);
        if (catPct >= 25 && (!topSurge || catPct > topSurge.pct)) {
          topSurge = { name: cat.name, pct: catPct };
        }
      }
    }
    if (topSurge) {
      insights.push({
        id: 'cat_surge',
        tone: 'warn',
        text: `「${topSurge.name}」较近期月均上涨 +${topSurge.pct}%`,
      });
    }
  }

  // Category sub-budget alert
  for (const cat of current.categories) {
    const limit = budgetSettings.categoryBudgets?.[cat.categoryId] ?? 0;
    if (limit > 0) {
      const pct = Math.round((cat.netCents / limit) * 100);
      if (pct >= 85) {
        insights.push({
          id: `budget_${cat.categoryId}`,
          tone: 'warn',
          text: `「${cat.name}」分类预算已消耗 ${pct}%`,
        });
        break;
      }
    }
  }

  // High-frequency merchant check
  const topFreq = [...current.merchants].sort((a, b) => b.count - a.count)[0];
  if (topFreq && topFreq.count >= 4) {
    insights.push({
      id: 'top_freq',
      tone: 'info',
      text: `本月最高频商户：${topFreq.merchant}（共消费 ${topFreq.count} 笔）`,
    });
  }

  return insights.slice(0, 3);
}
