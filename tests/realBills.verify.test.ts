import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { PocketLedgerDB } from '../src/core/db';
import { createLedgerStore } from '../src/core/ledgerStore';
import { parseBillFile } from '../src/core/parsers';

/**
 * Optional local smoke test against real statement files exported from Chinese platforms.
 * Skipped automatically in CI and open-source environments unless `POCKET_LEDGER_BILLS_DIR` is set.
 */
const billsDir = process.env.POCKET_LEDGER_BILLS_DIR ?? '';

function findMatches(pattern: RegExp): string[] {
  if (!billsDir || !fs.existsSync(billsDir)) return [];
  return fs
    .readdirSync(billsDir)
    .filter((f) => pattern.test(f))
    .sort();
}

const wxFiles = findMatches(/^微信支付账单流水文件.*\.xlsx$/);
const apFiles = findMatches(/^支付宝交易明细.*\.csv$/);
const cmbFiles = findMatches(/^招商银行交易流水.*\.pdf$/);
const jdFiles = findMatches(/^京东交易流水.*\.csv$/);
const mtFiles = findMatches(/^美团账单.*\.csv$/);

const allRealFilesExist =
  wxFiles.length > 0 &&
  apFiles.length > 0 &&
  cmbFiles.length > 0 &&
  jdFiles.length > 0 &&
  mtFiles.length > 0;

function readToArrayBuffer(fileName: string): ArrayBuffer {
  const buf = fs.readFileSync(path.join(billsDir, fileName));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

describe.skipIf(!allRealFilesExist)('Read-only verification against real exported statements', () => {
  it('parses WeChat XLSX completely without timezone shift', async () => {
    const file = wxFiles[0];
    const parsed = await parseBillFile(readToArrayBuffer(file), file);
    expect(parsed.source).toBe('wechat');
    expect(parsed.records.length).toBeGreaterThan(0);
    for (const r of parsed.records) {
      expect(r.datetime).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    }
  });

  it('parses Alipay CSV cleanly without GB18030 mojibake', async () => {
    const file = apFiles[0];
    const parsed = await parseBillFile(readToArrayBuffer(file), file);
    expect(parsed.source).toBe('alipay');
    expect(parsed.records.length).toBeGreaterThan(0);
    for (const r of parsed.records) {
      expect(r.counterparty).not.toContain('\uFFFD');
    }
  });

  it('parses JD and Meituan CSVs cleanly with credit repayments & refunds detected', async () => {
    const jdParsed = await parseBillFile(readToArrayBuffer(jdFiles[0]), jdFiles[0]);
    expect(jdParsed.source).toBe('jd');
    expect(jdParsed.records.length).toBeGreaterThan(0);
    expect(jdParsed.records.every((r) => r.amountCents > 0)).toBe(true);
    expect(new Set(jdParsed.records.map((r) => r.fingerprint)).size).toBe(jdParsed.records.length);

    let mtTotal = 0;
    let mtRepayments = 0;
    for (const mtFile of mtFiles) {
      const mtParsed = await parseBillFile(readToArrayBuffer(mtFile), mtFile);
      expect(mtParsed.source).toBe('meituan');
      mtTotal += mtParsed.records.length;
      mtRepayments += mtParsed.records.filter((r) => r.isCreditRepayment).length;
      expect(new Set(mtParsed.records.map((r) => r.fingerprint)).size).toBe(mtParsed.records.length);
    }
    expect(mtTotal).toBeGreaterThan(0);
    expect(mtRepayments).toBeGreaterThan(0);
  });

  it('parses all pages of CMB PDF with 100% running balance continuity', async () => {
    const file = cmbFiles[0];
    const parsed = await parseBillFile(readToArrayBuffer(file), file);
    expect(parsed.source).toBe('cmb');
    expect(parsed.records.length).toBeGreaterThan(10);

    for (let i = 1; i < parsed.records.length; i++) {
      const prev = parsed.records[i - 1];
      const curr = parsed.records[i];
      expect(prev.balanceCents! + curr.signedCents).toBe(curr.balanceCents);
    }

    const ccbTransfers = parsed.records.filter((r) => r.description.includes('朝朝宝'));
    expect(ccbTransfers.every((r) => r.direction === 'transfer')).toBe(true);
  });

  it('reconciles all statements across 3 tiers with zero duplicates on re-import', async () => {
    const db = new PocketLedgerDB(`real_verify_${Date.now()}`);
    const store = createLedgerStore(db);
    const files = [wxFiles[0], apFiles[0], cmbFiles[0], jdFiles[0], ...mtFiles];

    let lastBatch;
    for (const f of files) {
      const res = await store.importFile(readToArrayBuffer(f), f);
      expect(res.kind).toBe('imported');
      if (res.kind === 'imported') {
        expect(res.batch.addedCount).toBeGreaterThan(0);
        lastBatch = res.batch;
      }
    }

    expect(lastBatch!.mergedPairsCount).toBeGreaterThan(200);
    expect(lastBatch!.refundLinkedCount).toBeGreaterThan(15);

    const { transactions: txs } = await store.getSnapshot();
    const unmergedJdWechat = txs.filter(
      (t) =>
        t.sources.includes('jd') &&
        t.sources.length === 1 &&
        t.accountName === '微信支付' &&
        t.direction === 'expense'
    );
    expect(unmergedJdWechat.length).toBe(0);

    const cmbDates = txs
      .filter((t) => t.sources.includes('cmb'))
      .map((t) => t.dateOnly)
      .sort();
    const cmbMaxDate = cmbDates[cmbDates.length - 1];
    const mtRepaymentInCmbRange = txs.filter(
      (t) =>
        t.sources.includes('meituan') &&
        t.direction === 'transfer' &&
        t.dateOnly <= cmbMaxDate
    );
    expect(mtRepaymentInCmbRange.length).toBeGreaterThan(0);
    expect(mtRepaymentInCmbRange.every((t) => t.sources.includes('cmb'))).toBe(true);

    for (const f of files) {
      const re = await store.importFile(readToArrayBuffer(f), f);
      expect(re.kind).toBe('imported');
      if (re.kind === 'imported') {
        expect(re.batch.addedCount).toBe(0);
      }
    }
  });
});
