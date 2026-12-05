import { describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import * as XLSX from 'xlsx';
import {
  computeLatestBankBalances,
  computePeriodSummary,
} from '../src/core/analytics';
import { classifyTransaction } from '../src/core/categorizer';
import { PocketLedgerDB } from '../src/core/db';
import { buildExportWorkbook } from '../src/core/fileExport';
import { createLedgerStore } from '../src/core/ledgerStore';
import { reconcileLedger } from '../src/core/merger';
import { formatCents, normalizeDateTimeString, parseCents } from '../src/core/money';
import {
  createParserRegistry,
  parseBillFile,
  parseGenericTable,
  previewGenericTable,
  type TableStatementAdapter,
} from '../src/core/parsers';
import { parseAlipayMatrix } from '../src/core/parsers/alipay';
import { parseJdMatrix } from '../src/core/parsers/jd';
import { parseMeituanMatrix } from '../src/core/parsers/meituan';
import { parseWeChatMatrix } from '../src/core/parsers/wechat';
import type { SourceRecord, TxOverride } from '../src/core/types';

function makeFreshDb(name: string): PocketLedgerDB {
  return new PocketLedgerDB(`${name}_${Date.now()}_${Math.random().toString(36).slice(2)}`);
}

describe('Money & date helpers', () => {
  it('parses and formats integer cents without float drift', () => {
    expect(parseCents('1,234.56')).toBe(123456);
    expect(parseCents('-¥88.20')).toBe(-8820);
    expect(parseCents('(123.45)')).toBe(-12345);
    expect(parseCents('（99.05）')).toBe(-9905);
    expect(parseCents('0.00')).toBe(0);
    expect(formatCents(123456)).toBe('¥1,234.56');
    expect(formatCents(-8820, { signed: true })).toBe('-¥88.20');
  });

  it('converts WeChat Excel serial date accurately without timezone shift', () => {
    const res = normalizeDateTimeString(46360.91341435185);
    expect(res).toEqual({
      datetime: '2026-12-04 21:55:19',
      dateOnly: '2026-12-04',
    });
  });
});

describe('Parsers & Extensible Adapter Seam', () => {
  it('parses WeChat XLSX rows with Excel serial time & neutral transfer filtering', () => {
    const rows = [
      ['微信支付账单明细'],
      ['交易时间', '交易类型', '交易对方', '商品', '收/支', '金额(元)', '支付方式', '当前状态', '交易单号', '商户单号', '备注'],
      [46300.5, '商户消费', '示例咖啡店', '拿铁', '支出', '18.50', '招商银行储蓄卡(0001)', '支付成功', 'WX1001', 'M1001', '/'],
      [46301.25, '转入零钱通-来自零钱', '/', '/', '/', '100.00', '零钱', '已转入零钱通', 'WX1002', '/', '/'],
      [46302.5, '示例咖啡店-退款', '示例咖啡店', '示例咖啡店', '收入', '18.50', '招商银行储蓄卡(0001)', '已全额退款', 'WX1003', '/', '/'],
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const parsed = parseWeChatMatrix(rows);
    expect(parsed.records).toHaveLength(3);
    expect(parsed.records[0].direction).toBe('expense');
    expect(parsed.records[0].bankKey).toBe('CMB:0001');
    expect(parsed.records[1].direction).toBe('transfer');
    expect(parsed.records[2].direction).toBe('refund');
    expect(buf.byteLength).toBeGreaterThan(0);
  });

  it('parses Alipay CSV rows including closed-with-refund and promo suffix', () => {
    const matrix = [
      ['交易时间', '交易分类', '交易对方', '对方账号', '商品说明', '收/支', '金额', '收/付款方式', '交易状态', '交易订单号', '商家订单号', '备注'],
      ['2026-08-01 10:00:00', '餐饮美食', '测试餐厅', '', '午餐', '支出', '29.00', '招商银行储蓄卡(0001)&碰一下立减', '交易关闭', 'AP1001', 'M1', ''],
      ['2026-08-01 10:05:00', '退款', '测试餐厅', '', '退款-午餐', '不计收支', '29.00', '招商银行储蓄卡(0001)', '退款成功', 'AP1001_RF1', 'M1', ''],
      ['2026-08-02 12:00:00', '服饰装扮', '未付款店铺', '', '未付款订单', '支出', '99.00', '招商银行储蓄卡(0001)', '交易关闭', 'AP1002', 'M2', ''],
      ['2026-08-03 09:00:00', '医疗健康', '药房', '', '医保支付', '支出', '0.00', '', '支付成功', 'AP1003', 'M3', ''],
    ];

    const parsed = parseAlipayMatrix(matrix);
    expect(parsed.skippedCount).toBe(1);
    expect(parsed.records).toHaveLength(3);
    expect(parsed.records[0].direction).toBe('expense');
    expect(parsed.records[0].promoNote).toBe('碰一下立减');
    expect(parsed.records[1].direction).toBe('refund');
    expect(parsed.records[1].linkedParentFingerprint).toBe('alipay:AP1001');
    expect(parsed.records[2].direction).toBe('transfer');
  });

  it('parses JD CSV rows including partial/full refund annotations, split orders, and Baitiao repayments', () => {
    const matrix = [
      ['交易时间', '商户名称', '交易说明', '金额', '收/付款方式', '交易状态', '收/支', '交易分类', '交易订单号', '商家订单号', '备注'],
      ['2026-08-19 01:43:38', '京东平台商户', '人体工学椅', '764.34(已退款563.57)', '招商银行储蓄卡(0001)', '交易成功', '支出', '家居家装 日用百货', 'JD_TX_1', 'M_A', ''],
      ['2026-08-19 08:51:11', '京东平台商户', '退款-人体工学椅', '563.57', '招商银行储蓄卡(0001)', '退款成功', '不计收支', '网购', 'JD_TX_2', 'M_RF', ''],
      ['2026-07-15 20:52:57', '京东平台商户', '笔记本保护壳', '100.55(已全额退款)', '京东白条', '交易成功', '不计收支', '电脑办公', 'JD_TX_3', 'M_B1', ''],
      ['2026-07-15 20:54:07', '京东平台商户', '退款-笔记本保护壳', '100.55', '京东白条', '退款成功', '不计收支', '网购', 'JD_TX_3', 'M_B2', ''],
      ['2026-08-03 09:37:36', '京东白条', '白条自动还款', '160.80', '工商银行储蓄卡(0002)', '还款成功', '不计收支', '白条', 'JD_TX_4', 'M_C', ''],
      ['2026-09-12 08:28:56', '京东平台商户', '空气炸锅', '144.50', '微信支付', '交易成功', '支出', '数码电器', 'JD_TX_5', 'M_D', ''],
    ];

    const parsed = parseJdMatrix(matrix);
    expect(parsed.records).toHaveLength(6);
    expect(parsed.records[0].amountCents).toBe(76434);
    expect(parsed.records[0].bankKey).toBe('CMB:0001');
    expect(parsed.records[1].direction).toBe('refund');
    expect(parsed.records[2].direction).toBe('expense');
    expect(parsed.records[3].direction).toBe('refund');
    expect(parsed.records[2].fingerprint).not.toBe(parsed.records[3].fingerprint);
    expect(parsed.records[4].isCreditRepayment).toBe(true);
    expect(parsed.records[4].direction).toBe('transfer');
    expect(parsed.records[5].walletChannel).toBe('wechat');
  });

  it('parses Meituan CSV rows with paid amount, Yuefu repayment, and Xiaoxiang order refunds', () => {
    const matrix = [
      ['交易创建时间', '交易成功时间', '交易类型', '订单标题', '收/支', '支付方式', '订单金额', '实付金额', '交易单号', '商家单号', '备注'],
      ['2026-11-28 11:48:07', '2026-11-28 11:48:08', '支付', '小象超市-订单编号1690001 订单详情', '支出', '美团月付', '¥82.80', '¥82.77', 'MT_1', '1690001-abc', '/'],
      ['2026-11-28 12:33:20', '2026-11-28 12:33:24', '退款', '小象超市-订单编号1690001', '收入', '美团月付', '¥0.03', '¥0.03', 'MT_2', '1690001-rf1', '/'],
      ['2026-11-08 14:08:00', '2026-11-08 14:08:01', '还款', '【美团月付】代扣还款-2026年11月账单', '支出', '招商银行储蓄卡(0001)', '¥816.38', '¥816.38', 'MT_3', 'MT_3', '/'],
    ];

    const parsed = parseMeituanMatrix(matrix);
    expect(parsed.records).toHaveLength(3);
    expect(parsed.records[0].amountCents).toBe(8277);
    expect(parsed.records[0].promoNote).toBe('立减¥0.03');
    expect(parsed.records[0].counterparty).toBe('小象超市-订单编号1690001');
    expect(parsed.records[1].direction).toBe('refund');
    expect(parsed.records[1].linkedParentFingerprint).toBe('mt_order:1690001');
    expect(parsed.records[2].isCreditRepayment).toBe(true);
    expect(parsed.records[2].direction).toBe('transfer');
    expect(parsed.records[2].bankKey).toBe('CMB:0001');
  });

  it('supports registering custom statement adapters at the ParserRegistry seam without touching core', async () => {
    const mockBankAdapter: TableStatementAdapter = {
      source: 'generic',
      name: '示例银行CSV',
      requiredHeaders: ['记账日', '借贷标识', '发生额', '摘要'],
      matches(matrix) {
        return String(matrix[0]?.[0] ?? '').trim() === '记账日';
      },
      parseMatrix(matrix) {
        const [, row] = matrix;
        const cents = Math.abs(parseCents(String(row[2] ?? '0')));
        return {
          source: 'generic',
          records: [
            {
              fingerprint: `demo:${row[0]}:${cents}`,
              source: 'generic',
              datetime: `${row[0]} 12:00:00`,
              dateOnly: String(row[0]),
              direction: 'expense',
              amountCents: cents,
              signedCents: -cents,
              accountName: '示例银行卡',
              counterparty: String(row[3] ?? '消费'),
              description: '',
              rawSummary: row.join('|'),
            },
          ],
          skippedCount: 0,
          warnings: [],
        };
      },
    };

    const customRegistry = createParserRegistry({ tableAdapters: [mockBankAdapter] });
    const csv = '记账日,借贷标识,发生额,摘要\n2026-10-01,支出,42.50,高铁票\n';
    const buf = new TextEncoder().encode(csv).buffer;

    const parsed = await parseBillFile(buf, 'bank.csv', customRegistry);
    expect(parsed.records).toHaveLength(1);
    expect(parsed.records[0].amountCents).toBe(4250);
    expect(parsed.records[0].counterparty).toBe('高铁票');
  });
});

describe('3-tier reconciliation, analytics & LedgerStore workflows', () => {
  it('merges JD->WeChat->CMB 3-tier, deduplicates repayments, and computes analytics', () => {
    const sources: SourceRecord[] = [
      {
        fingerprint: 'jd:J1',
        source: 'jd',
        batchId: 'b_jd',
        datetime: '2026-09-12 08:28:56',
        dateOnly: '2026-09-12',
        direction: 'expense',
        amountCents: 14450,
        signedCents: -14450,
        accountName: '微信支付',
        walletChannel: 'wechat',
        counterparty: '美的蒸烤空气炸锅',
        description: '家用烘焙',
        platformCategory: '数码电器',
        rawSummary: '',
      },
      {
        fingerprint: 'wechat:W_JD',
        source: 'wechat',
        batchId: 'b_wx',
        datetime: '2026-09-12 08:28:56',
        dateOnly: '2026-09-12',
        direction: 'expense',
        amountCents: 14450,
        signedCents: -14450,
        accountName: '招商银行(0001)',
        bankKey: 'CMB:0001',
        counterparty: '京东商城平台商户',
        description: '京东订单',
        rawSummary: '',
      },
      {
        fingerprint: 'cmb:C_JD',
        source: 'cmb',
        batchId: 'b_cmb',
        datetime: '2026-09-12 12:00:01',
        dateOnly: '2026-09-12',
        direction: 'expense',
        amountCents: 14450,
        signedCents: -14450,
        balanceCents: 500000,
        accountName: '招商银行(0001)',
        bankKey: 'CMB:0001',
        counterparty: '财付通',
        description: '快捷支付',
        rawSummary: '',
      },
      {
        fingerprint: 'meituan:REP1',
        source: 'meituan',
        batchId: 'b_mt',
        datetime: '2026-09-05 11:32:31',
        dateOnly: '2026-09-05',
        direction: 'transfer',
        amountCents: 126395,
        signedCents: 0,
        accountName: '招商银行(0001)',
        bankKey: 'CMB:0001',
        isCreditRepayment: true,
        counterparty: '【美团月付】主动还款2026年9月账单',
        description: '',
        rawSummary: '',
      },
      {
        fingerprint: 'cmb:C_MT_REP',
        source: 'cmb',
        batchId: 'b_cmb',
        datetime: '2026-09-05 12:00:02',
        dateOnly: '2026-09-05',
        direction: 'expense',
        amountCents: 126395,
        signedCents: -126395,
        balanceCents: 400000,
        accountName: '招商银行(0001)',
        bankKey: 'CMB:0001',
        counterparty: '（特约）美团',
        description: '银联无卡自助消费',
        rawSummary: '',
      },
      {
        fingerprint: 'wechat:W_DISC',
        source: 'wechat',
        batchId: 'b_wx',
        datetime: '2026-09-15 12:00:00',
        dateOnly: '2026-09-15',
        direction: 'expense',
        amountCents: 2000,
        signedCents: -2000,
        accountName: '招商银行(0001)',
        bankKey: 'CMB:0001',
        counterparty: '示例超市',
        description: '零食',
        rawSummary: '',
      },
      {
        fingerprint: 'cmb:C_DISC',
        source: 'cmb',
        batchId: 'b_cmb',
        datetime: '2026-09-15 12:00:03',
        dateOnly: '2026-09-15',
        direction: 'expense',
        amountCents: 1960,
        signedCents: -1960,
        balanceCents: 498040,
        accountName: '招商银行(0001)',
        bankKey: 'CMB:0001',
        counterparty: '示例超市收款',
        description: '银联快捷支付',
        rawSummary: '',
      },
      {
        fingerprint: 'wechat:W_DINNER',
        source: 'wechat',
        batchId: 'b_wx',
        datetime: '2026-09-16 19:00:00',
        dateOnly: '2026-09-16',
        direction: 'expense',
        amountCents: 30000,
        signedCents: -30000,
        accountName: '微信零钱',
        counterparty: '聚餐火锅店',
        description: '晚餐',
        rawSummary: '',
      },
      {
        fingerprint: 'wechat:W_AA',
        source: 'wechat',
        batchId: 'b_wx',
        datetime: '2026-09-16 20:00:00',
        dateOnly: '2026-09-16',
        direction: 'income',
        amountCents: 20000,
        signedCents: 20000,
        accountName: '微信零钱',
        counterparty: '群收款',
        description: '聚餐AA',
        rawSummary: '',
      },
    ];

    const overrides: TxOverride[] = [
      { id: 'wechat:W_AA', manualOffsetTargetId: 'wechat:W_DINNER' },
    ];

    const res = reconcileLedger(sources, [], overrides);
    const jdMerged = res.transactions.find((t) => t.id === 'wechat:W_JD')!;
    expect(jdMerged.sources).toEqual(['wechat', 'jd', 'cmb']);
    expect(jdMerged.mergeKind).toBe('3tier');
    expect(jdMerged.merchant).toBe('美的蒸烤空气炸锅');
    expect(jdMerged.categoryId).toBe('digital');

    expect(res.transactions.some((t) => t.id === 'cmb:C_MT_REP')).toBe(false);
    const repTx = res.transactions.find((t) => t.id === 'meituan:REP1')!;
    expect(repTx.direction).toBe('transfer');
    expect(repTx.sources).toEqual(['meituan', 'cmb']);

    const dinnerTx = res.transactions.find((t) => t.id === 'wechat:W_DINNER')!;
    expect(dinnerTx.refundedAmountCents).toBe(20000);
    expect(res.suspectPairs).toHaveLength(1);
    expect(res.suspectPairs[0].diffCents).toBe(40);

    // Pure analytics verification
    const summary = computePeriodSummary(res.transactions, { month: '2026-09' });
    // 14450 (JD) + 2000 (W_DISC) + 1960 (C_DISC) + 10000 (net dinner after 20000 AA) = 28410
    expect(summary.netExpense).toBe(28410);
    const balances = computeLatestBankBalances(sources);
    expect(balances[0].balanceCents).toBe(498040);
  });

  it('exercises full LedgerStore lifecycle: import, categorization, unmerge, backup restore & export', async () => {
    expect(
      classifyTransaction(
        { direction: 'expense', merchant: '美团骑行单车卡', description: '骑行月卡' },
        []
      ).categoryId
    ).toBe('transport');
    expect(
      classifyTransaction(
        { direction: 'expense', merchant: '钟山风景区门票', description: '美团门票' },
        []
      ).categoryId
    ).toBe('entertainment');
    expect(
      classifyTransaction(
        { direction: 'expense', merchant: '小象超市-订单123', description: '' },
        []
      ).categoryId
    ).toBe('grocery');
    expect(
      classifyTransaction(
        { direction: 'expense', merchant: '（特约）美团', description: '无卡消费' },
        []
      ).categoryId
    ).toBe('food');

    const db = makeFreshDb('test_ledger_store');
    const store = createLedgerStore(db);

    const dualCsv =
      '日期,商户,说明,支出金额,收入金额,账户\n' +
      '2026-10-01 09:00:00,神秘摊位1,早饭,12.50,,现金\n' +
      '2026-10-01 09:05:00,神秘摊位2,午餐,20.00,,现金\n' +
      '2026-10-02 10:00:00,退押金,, ,50.00,现金\n';
    const buf = new TextEncoder().encode(dualCsv).buffer;

    const outcome = await store.importFile(buf, 'dual.csv');
    expect(outcome.kind).toBe('needs_mapping');
    if (outcome.kind !== 'needs_mapping') return;

    const preview = previewGenericTable(buf, 'dual.csv');
    const parsedDual = parseGenericTable(buf, 'dual.csv', preview.suggestedMapping);
    expect(parsedDual.records).toHaveLength(3);
    expect(parsedDual.records[2].direction).toBe('income');

    const batch = await store.importMappedTable(buf, 'dual.csv', outcome.preview.suggestedMapping);
    expect(batch.addedCount).toBe(3);

    let snap = await store.getSnapshot();
    const tx1 = snap.transactions.find((t) => t.merchant === '神秘摊位1')!;
    const tx2 = snap.transactions.find((t) => t.merchant === '神秘摊位2')!;
    expect(tx1.categoryOrigin).toBe('fallback');

    // Editing note/isFixedLarge keeps fallback origin unlocked
    await store.updateTransaction(tx1.id, {
      categoryId: tx1.categoryId,
      categoryChanged: false,
      note: '早餐打卡',
      isFixedLarge: true,
    });
    expect((await db.transactions.get(tx1.id))?.categoryOrigin).toBe('fallback');

    await store.batchCategorize('神秘摊位1', 'food', 'expense');
    expect((await db.transactions.get(tx1.id))?.categoryId).toBe('food');

    await store.updateTransaction(tx1.id, {
      categoryId: 'shopping',
      categoryChanged: true,
    });
    expect((await db.transactions.get(tx1.id))?.categoryOrigin).toBe('manual');

    await store.updateTransaction(tx1.id, {
      categoryId: 'shopping',
      resetManualCategory: true,
    });
    expect((await db.transactions.get(tx1.id))?.categoryId).toBe('food');

    // Merge & Unmerge
    await store.mergeTransactions(tx1.id, tx2.id);
    expect((await store.getSnapshot()).transactions).toHaveLength(2);
    await store.unmergeTransaction(tx1.id);
    expect((await store.getSnapshot()).transactions).toHaveLength(3);

    // Export workbook produces valid Uint8Array round-trippable by XLSX
    snap = await store.getSnapshot();
    const wbBytes = buildExportWorkbook(snap.transactions);
    expect(wbBytes).toBeInstanceOf(Uint8Array);
    expect(wbBytes.subarray(0, 2)).toHaveLength(2);
    expect(XLSX.read(wbBytes, { type: 'array' }).SheetNames).toContain('简账明细');

    // Suspect pair dismissal + budget merge-backup preservation
    await store.dismissSuspect('a::b', tx1.id);
    expect((await db.txOverrides.get(tx1.id))?.dismissedSuspectKeys).toContain('a::b');

    await store.saveBudget({ monthlyBudgetCents: 300000, categoryBudgets: {} });
    await expect(store.restoreBackup('{bad json', 'merge')).rejects.toThrow(
      '备份文件不是有效的 JSON 格式'
    );
    const jsonSnap = await store.exportBackupJson();
    await store.saveBudget({ monthlyBudgetCents: 450000, categoryBudgets: {} });
    await store.restoreBackup(jsonSnap, 'merge');
    expect((await store.getSnapshot()).budgetSettings.monthlyBudgetCents).toBe(450000);

    // Manual entry + delete + undo batch + clear all
    await store.addManualEntry({
      datetime: '2026-10-03 12:00:00',
      direction: 'expense',
      amountCents: 1000,
      accountName: '现金',
      merchant: '测试手动条目',
      description: '',
      categoryId: 'food',
    });
    const manualTx = (await store.getSnapshot()).transactions.find(
      (t) => t.merchant === '测试手动条目'
    )!;
    await store.deleteManualEntry(manualTx.id);
    expect(await db.transactions.get(manualTx.id)).toBeUndefined();

    await store.undoBatch(batch.id);
    expect((await store.getSnapshot()).transactions).toHaveLength(0);

    await store.clearAll();
    expect(await db.sourceRecords.count()).toBe(0);
  });
});
