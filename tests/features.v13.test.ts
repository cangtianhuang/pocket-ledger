import { describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import {
  computeMonthlyTrend,
  computePeriodSummary,
  computeReimbursementSummary,
  computeSpendingInsights,
  computeTagSummaries,
  detectRecurringSubscriptions,
  getAmortizedShareForMonth,
} from '../src/core/analytics';
import { recommendCategoryVisual } from '../src/core/categories';
import { classifyTransaction } from '../src/core/categorizer';
import { PocketLedgerDB } from '../src/core/db';
import { createLedgerStore } from '../src/core/ledgerStore';
import { hashPin, isEncryptedBackup, verifyPin } from '../src/core/security';
import type { Transaction } from '../src/core/types';

function makeFreshDb(name: string): PocketLedgerDB {
  return new PocketLedgerDB(
    `${name}_${Date.now()}_${Math.random().toString(36).slice(2)}`
  );
}

describe('PocketLedger v1.3.0 Features (#1, #2, #3, #4, #5, #8)', () => {
  it('#5 recommends appropriate icons & colors automatically for custom categories', () => {
    expect(recommendCategoryVisual('咖啡奶茶').icon).toBe('Coffee');
    expect(recommendCategoryVisual('家里养猫').icon).toBe('PawPrint');
    expect(recommendCategoryVisual('健身私教课').icon).toBe('Dumbbell');
    expect(recommendCategoryVisual('国庆旅行').icon).toBe('Plane');
    expect(recommendCategoryVisual('护肤美妆').icon).toBe('Sparkles');
    expect(recommendCategoryVisual('下班兼职副业', 'income').icon).toBe('PiggyBank');
    expect(recommendCategoryVisual('完全随机名词').icon).toBe('ShoppingBag');
  });

  it('#5 persists custom categories and applies multi-condition rules (amount bounds, account, autoTags)', async () => {
    const db = makeFreshDb('v13_custom_cat_rules');
    const store = createLedgerStore(db);

    const visual = recommendCategoryVisual('咖啡饮品', 'expense');
    await store.saveCustomCategory({
      id: 'cat_coffee',
      name: '咖啡饮品',
      direction: 'expense',
      icon: visual.icon,
      color: visual.color,
    });

    // Multi-condition rule: 便利蜂 <= 25元 on 招商银行 -> 咖啡饮品 + #早餐
    await store.saveRule({
      id: 'rule_coffee_small',
      keyword: '便利蜂',
      matchType: 'contains',
      categoryId: 'cat_coffee',
      direction: 'expense',
      maxAmountCents: 2500,
      accountKeyword: '招商银行',
      autoTags: ['早餐'],
      priority: 120,
      enabled: true,
      createdAt: '2026-10-01 08:00:00',
    });

    const csv =
      '日期,商户,说明,收支,金额,账户\n' +
      '2026-10-01 08:30:00,便利蜂便利店,冰美式,支出,15.00,招商银行(0001)\n' +
      '2026-10-01 20:30:00,便利蜂便利店,生活大采购,支出,120.00,招商银行(0001)\n';
    const buf = new TextEncoder().encode(csv).buffer;
    const mapped = await store.importFile(buf, 'multi.csv');
    expect(mapped.kind).toBe('needs_mapping');
    if (mapped.kind !== 'needs_mapping') return;
    await store.importMappedTable(buf, 'multi.csv', mapped.preview.suggestedMapping);

    const snap = await store.getSnapshot();
    expect(snap.customCategories).toHaveLength(1);
    const smallTx = snap.transactions.find((t) => t.amountCents === 1500)!;
    const largeTx = snap.transactions.find((t) => t.amountCents === 12000)!;

    expect(smallTx.categoryId).toBe('cat_coffee');
    expect(smallTx.userTags).toContain('早餐');
    // 120元 exceeds maxAmountCents (25元), so it falls through to built-in grocery rule
    expect(largeTx.categoryId).toBe('grocery');

    // Direct classifier test preserves autoTags even when category is manually pinned
    const cls = classifyTransaction(
      {
        direction: 'expense',
        merchant: '便利蜂',
        description: '',
        amountCents: 1800,
        accountName: '招商银行(0001)',
        manualCategoryId: 'food',
      },
      snap.rules
    );
    expect(cls.categoryOrigin).toBe('manual');
    expect(cls.matchedRuleAutoTags).toEqual(['早餐']);
  });

  it('#1 spreads amortized expenses accurately across N months with integer-cent conservation', async () => {
    const db = makeFreshDb('v13_amortize');
    const store = createLedgerStore(db);

    await store.addManualEntry({
      datetime: '2026-10-01 10:00:00',
      direction: 'expense',
      amountCents: 10000, // ¥100.00 over 3 months -> 3334 + 3333 + 3333
      accountName: '现金',
      merchant: '季度宽带套餐',
      description: '3个月费',
      categoryId: 'housing',
    });

    let snap = await store.getSnapshot();
    const tx = snap.transactions[0];
    await store.updateTransaction(tx.id, {
      categoryId: tx.categoryId,
      amortizeMonths: 3,
    });

    snap = await store.getSnapshot();
    const updated = snap.transactions[0];
    expect(getAmortizedShareForMonth(updated, '2026-10')).toBe(3334);
    expect(getAmortizedShareForMonth(updated, '2026-11')).toBe(3333);
    expect(getAmortizedShareForMonth(updated, '2026-12')).toBe(3333);
    expect(getAmortizedShareForMonth(updated, '2027-01')).toBe(0);

    const cashNov = computePeriodSummary(snap.transactions, {
      month: '2026-11',
      accountingMode: 'cash',
    });
    const amortNov = computePeriodSummary(snap.transactions, {
      month: '2026-11',
      accountingMode: 'amortized',
    });
    expect(cashNov.netExpense).toBe(0);
    expect(amortNov.netExpense).toBe(3333);

    const trend = computeMonthlyTrend(snap.transactions, {
      accountingMode: 'amortized',
    });
    expect(trend.list.map((p) => p.month)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(trend.list.reduce((acc, p) => acc + p.netExpense, 0)).toBe(10000);
  });

  it('#2 aggregates #tags and tracks reimbursable advances vs settled offsets', async () => {
    const db = makeFreshDb('v13_tags_reimburse');
    const store = createLedgerStore(db);

    await store.addManualEntry({
      datetime: '2026-10-05 09:00:00',
      direction: 'expense',
      amountCents: 50000,
      accountName: '招商银行',
      merchant: '出差高铁票',
      description: '北京-上海',
      categoryId: 'transport',
    });
    await store.addManualEntry({
      datetime: '2026-10-05 18:00:00',
      direction: 'expense',
      amountCents: 20000,
      accountName: '微信',
      merchant: '客户晚餐',
      description: '',
      categoryId: 'food',
    });
    await store.addManualEntry({
      datetime: '2026-10-12 10:00:00',
      direction: 'income',
      amountCents: 50000,
      accountName: '招商银行',
      merchant: '公司报销入账',
      description: '',
      categoryId: 'reimburse',
    });

    let snap = await store.getSnapshot();
    const trainTx = snap.transactions.find((t) => t.merchant === '出差高铁票')!;
    const dinnerTx = snap.transactions.find((t) => t.merchant === '客户晚餐')!;
    const reimburseIncome = snap.transactions.find((t) => t.merchant === '公司报销入账')!;

    await store.batchAddTag([trainTx.id, dinnerTx.id], '上海出差');
    await store.updateTransaction(trainTx.id, {
      categoryId: trainTx.categoryId,
      reimbursable: true,
    });
    await store.updateTransaction(dinnerTx.id, {
      categoryId: dinnerTx.categoryId,
      reimbursable: true,
    });
    await store.updateTransaction(reimburseIncome.id, {
      categoryId: reimburseIncome.categoryId,
      manualOffsetTargetId: trainTx.id,
    });

    snap = await store.getSnapshot();
    const tags = computeTagSummaries(snap.transactions);
    expect(tags).toHaveLength(1);
    expect(tags[0].tag).toBe('上海出差');
    expect(tags[0].netExpenseCents).toBe(20000); // 50000 reimbursed + 20000 net

    const reimb = computeReimbursementSummary(snap.transactions);
    expect(reimb.totalAdvanceCents).toBe(70000);
    expect(reimb.reimbursedCents).toBe(50000);
    expect(reimb.pendingCents).toBe(20000);
    expect(reimb.pendingItems).toHaveLength(1);
    expect(reimb.settledItems).toHaveLength(1);
  });

  it('#3 & #4 detect recurring subscriptions, sub-budget warnings, and MoM spending insights', () => {
    const baseTx = (
      id: string,
      dateOnly: string,
      merchant: string,
      categoryId: string,
      amountCents: number
    ): Transaction => ({
      id,
      primaryFingerprint: id,
      sourceFingerprints: [id],
      sources: ['wechat'],
      batchIds: ['b1'],
      datetime: `${dateOnly} 10:00:00`,
      dateOnly,
      direction: 'expense',
      amountCents,
      refundedAmountCents: 0,
      linkedRefundIds: [],
      accountName: '微信',
      merchant,
      description: '',
      categoryId,
      categoryOrigin: 'builtin_rule',
      note: '',
      tags: [],
      userTags: [],
    });

    const txs: Transaction[] = [
      baseTx('m1', '2026-08-05', '云盘连续包月', 'digital', 2000),
      baseTx('m2', '2026-09-05', '云盘连续包月', 'digital', 2000),
      baseTx('m3', '2026-10-05', '云盘连续包月', 'digital', 2000),
      baseTx('f1', '2026-08-10', '食堂快餐', 'food', 10000),
      baseTx('f2', '2026-09-10', '食堂快餐', 'food', 10000),
      baseTx('f3', '2026-10-02', '高端聚餐', 'food', 40000),
    ];

    const recurring = detectRecurringSubscriptions(txs, '2026-10-15');
    expect(recurring.items).toHaveLength(1);
    expect(recurring.items[0].cadence).toBe('monthly');
    expect(recurring.totalEstimatedMonthlyCents).toBe(2000);
    expect(recurring.items[0].nextExpectedDate).toBe('2026-11-04');

    const insights = computeSpendingInsights(txs, {
      selectedMonth: '2026-10',
      budgetSettings: {
        monthlyBudgetCents: 100000,
        categoryBudgets: { food: 40000 },
      },
    });
    expect(insights.some((i) => i.id === 'mom_total' && i.tone === 'warn')).toBe(true);
    expect(insights.some((i) => i.id === 'budget_food')).toBe(true);
  });

  it('#8 encrypts/decrypts backups with AES-256-GCM (.plbak) and verifies salted PINs', async () => {
    const db = makeFreshDb('v13_crypto_export');
    const store = createLedgerStore(db);

    await store.addManualEntry({
      datetime: '2026-11-01 12:00:00',
      direction: 'expense',
      amountCents: 4200,
      accountName: '现金',
      merchant: '加密测试消费',
      description: '',
      categoryId: 'food',
    });

    const encrypted = await store.exportBackupJson('StrongPass123!');
    expect(isEncryptedBackup(encrypted)).toBe(true);
    expect(encrypted).not.toContain('加密测试消费');

    const db2 = makeFreshDb('v13_crypto_restore');
    const store2 = createLedgerStore(db2);

    const encOutcome = await store2.importFile(
      new TextEncoder().encode(encrypted).buffer,
      'backup.plbak'
    );
    expect(encOutcome.kind).toBe('needs_password');

    await expect(store2.restoreBackup(encrypted, 'replace', 'WrongPass')).rejects.toThrow(
      '备份口令错误或加密数据已损坏'
    );

    const okRes = await store2.restoreBackup(encrypted, 'replace', 'StrongPass123!');
    expect(okRes.records).toBe(1);
    expect((await store2.getSnapshot()).transactions[0].merchant).toBe('加密测试消费');

    const { pinHash, pinSalt } = await hashPin('2580');
    expect(await verifyPin('2580', pinHash, pinSalt)).toBe(true);
    expect(await verifyPin('0000', pinHash, pinSalt)).toBe(false);
  });

  it('v1.4 falls back cleanly to in-memory storage when IndexedDB open fails (file:// sandbox)', async () => {
    const blockedDb = {
      open: async () => {
        throw new DOMException('SecurityError: The operation is insecure.', 'SecurityError');
      },
    } as unknown as PocketLedgerDB;

    const store = createLedgerStore(blockedDb);
    const snap0 = await store.getSnapshot();
    expect(snap0.storageMode).toBe('ephemeral_file');
    expect(snap0.transactions).toHaveLength(0);

    await store.addManualEntry({
      datetime: '2026-11-12 09:30:00',
      direction: 'expense',
      amountCents: 3500,
      accountName: '现金',
      merchant: '离线内存测试咖啡',
      description: 'Standalone HTML',
      categoryId: 'food',
    });

    const snap1 = await store.getSnapshot();
    expect(snap1.storageMode).toBe('ephemeral_file');
    expect(snap1.transactions).toHaveLength(1);
    expect(snap1.transactions[0].merchant).toBe('离线内存测试咖啡');
    const txId = snap1.transactions[0].id;

    await store.updateTransaction(txId, {
      categoryId: 'food',
      userTags: ['测试标签'],
      note: '内存模式下可正常编辑与备份',
    });
    const backup = await store.exportBackupJson();
    expect(backup).toContain('离线内存测试咖啡');

    await store.deleteManualEntry(txId);
    expect((await store.getSnapshot()).transactions).toHaveLength(0);
  });
});
