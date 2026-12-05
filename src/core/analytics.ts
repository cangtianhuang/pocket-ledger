import { getCategoryName } from './categories';
import { isBankSource } from './sources';
import type { SourceRecord, Transaction } from './types';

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

/**
 * Compute authoritative net expense, income, AA/refund offsets, category ranking,
 * account breakdown, and top merchants for a period (`'ALL'` or `'YYYY-MM'`).
 */
export function computePeriodSummary(
  transactions: Transaction[],
  opts?: { month?: string; excludeFixedLarge?: boolean }
): PeriodSummary {
  const month = opts?.month ?? 'ALL';
  const excludeFixedLarge = Boolean(opts?.excludeFixedLarge);
  const periodTransactions =
    month === 'ALL'
      ? transactions
      : transactions.filter((t) => t.dateOnly.startsWith(month));

  let grossExpense = 0;
  let refunded = 0;
  let income = 0;
  let fixedLargeNet = 0;
  let mergedCount = 0;

  const byCat = new Map<string, CategoryBreakdownItem>();
  const byAccount = new Map<string, number>();
  const byMerchant = new Map<string, { merchant: string; netCents: number; count: number }>();

  for (const tx of periodTransactions) {
    if (
      tx.mergeKind === '1to1' ||
      tx.mergeKind === 'n_to_1' ||
      tx.mergeKind === '3tier' ||
      tx.mergeKind === 'manual'
    ) {
      mergedCount++;
    }

    if (tx.direction === 'expense') {
      const net = Math.max(0, tx.amountCents - tx.refundedAmountCents);
      if (tx.isFixedLarge) {
        fixedLargeNet += net;
        if (excludeFixedLarge) continue;
      }
      grossExpense += tx.amountCents;
      refunded += tx.refundedAmountCents;

      const cEntry = byCat.get(tx.categoryId) ?? {
        categoryId: tx.categoryId,
        name: getCategoryName(tx.categoryId),
        netCents: 0,
        count: 0,
      };
      cEntry.netCents += net;
      cEntry.count++;
      byCat.set(tx.categoryId, cEntry);

      if (net > 0) {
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
    } else if (tx.direction === 'income' && !tx.manualOffsetTargetId) {
      income += tx.amountCents;
    } else if (tx.direction === 'refund' && !tx.linkedExpenseId) {
      refunded += tx.amountCents;
    }
  }

  const netExpense = Math.max(0, grossExpense - refunded);

  return {
    periodTransactions,
    grossExpense,
    refunded,
    netExpense,
    income,
    surplus: income - netExpense,
    fixedLargeNet,
    mergedCount,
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
  opts?: { excludeFixedLarge?: boolean; maxMonths?: number }
): { list: MonthlyTrendPoint[]; maxVal: number } {
  const excludeFixedLarge = Boolean(opts?.excludeFixedLarge);
  const maxMonths = opts?.maxMonths ?? 8;

  const map = new Map<string, MonthlyTrendPoint>();
  for (const tx of transactions) {
    const m = tx.dateOnly.slice(0, 7);
    const entry = map.get(m) ?? { month: m, netExpense: 0, income: 0 };
    if (tx.direction === 'expense') {
      if (!excludeFixedLarge || !tx.isFixedLarge) {
        entry.netExpense += Math.max(0, tx.amountCents - tx.refundedAmountCents);
      }
    } else if (tx.direction === 'income' && !tx.manualOffsetTargetId) {
      entry.income += tx.amountCents;
    }
    map.set(m, entry);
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
