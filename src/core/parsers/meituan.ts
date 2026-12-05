import { formatCents, normalizeDateTimeString, parseCents } from '../money';
import type { Direction, ParseResult, SourceRecord } from '../types';
import { extractBankAccount } from './accountHelpers';
import type { TableStatementAdapter } from './registry';
import { createColumnIndex, findHeaderRowIndex } from './tabular';

const REQUIRED_HEADERS = [
  '交易创建时间',
  '交易成功时间',
  '交易类型',
  '订单标题',
  '收/支',
  '支付方式',
  '订单金额',
  '实付金额',
  '交易单号',
] as const;

export function isMeituanMatrix(rows: unknown[][]): boolean {
  return findHeaderRowIndex(rows, REQUIRED_HEADERS, 35) >= 0;
}

function extractMeituanOrderRef(title: string, merchantOrderId: string): string | undefined {
  const mTitle = title.match(/订单编号(\d+)/);
  if (mTitle) return `mt_order:${mTitle[1]}`;
  if (merchantOrderId.includes('-')) {
    const prefix = merchantOrderId.split('-')[0].trim();
    if (prefix.length >= 6) return `mt_order:${prefix}`;
  }
  return undefined;
}

export function parseMeituanMatrix(matrix: unknown[][]): ParseResult {
  const headerIdx = findHeaderRowIndex(matrix, REQUIRED_HEADERS, 35);
  if (headerIdx < 0) {
    throw new Error('未识别到美团账单表头');
  }

  const col = createColumnIndex(matrix[headerIdx]);

  const iCreateTime = col('交易创建时间');
  const iSuccessTime = col('交易成功时间');
  const iType = col('交易类型');
  const iTitle = col('订单标题');
  const iDir = col('收/支');
  const iMethod = col('支付方式');
  const iOrderAmt = col('订单金额');
  const iPaidAmt = col('实付金额');
  const iTxId = col('交易单号');
  const iMerchantOrder = col('商家单号');
  const iNote = col('备注');

  const records: Omit<SourceRecord, 'batchId'>[] = [];
  let skippedCount = 0;

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || row.length < 8) continue;

    const rawSuccess = String(row[iSuccessTime] ?? '').trim();
    const rawCreate = String(row[iCreateTime] ?? '').trim();
    const parsedTime = normalizeDateTimeString(
      rawSuccess && rawSuccess !== '/' ? rawSuccess : rawCreate
    );
    if (!parsedTime) continue;

    const txType = String(row[iType] ?? '').trim();
    const rawTitle = String(row[iTitle] ?? '').trim();
    const rawDir = String(row[iDir] ?? '').trim();
    const rawMethod = String(row[iMethod] ?? '').trim();
    const orderCents = Math.abs(parseCents(row[iOrderAmt] as string | number));
    const paidCentsRaw = Math.abs(parseCents(row[iPaidAmt] as string | number));
    const amountCents = paidCentsRaw > 0 ? paidCentsRaw : orderCents;
    const txId = String(row[iTxId] ?? '').trim();
    const merchantOrderId =
      iMerchantOrder >= 0 ? String(row[iMerchantOrder] ?? '').trim() : '';
    const note = iNote >= 0 ? String(row[iNote] ?? '').trim() : '';

    if (amountCents === 0) {
      skippedCount++;
      continue;
    }

    let promoNote: string | undefined;
    if (orderCents > amountCents) {
      promoNote = `立减${formatCents(orderCents - amountCents)}`;
    }

    let accountName = rawMethod || '美团账户';
    let bankKey: string | undefined;
    let walletChannel: SourceRecord['walletChannel'];

    if (rawMethod === '美团月付') {
      accountName = '美团月付';
    } else if (rawMethod === '微信支付') {
      accountName = '微信支付';
      walletChannel = 'wechat';
    } else if (rawMethod === '支付宝') {
      accountName = '支付宝';
      walletChannel = 'alipay';
    } else {
      const parsedAcc = extractBankAccount(rawMethod, 'alipay');
      accountName = parsedAcc.accountName;
      bankKey = parsedAcc.bankKey;
    }

    let direction: Direction;
    let signedCents = amountCents;
    let isCreditRepayment = false;

    if (txType === '还款' || rawTitle.includes('美团月付】') && rawTitle.includes('还款')) {
      direction = 'transfer';
      signedCents = 0;
      isCreditRepayment = true;
    } else if (txType === '退款' || (rawDir === '收入' && rawTitle.includes('退款'))) {
      direction = 'refund';
      signedCents = amountCents;
    } else if (rawDir === '支出') {
      direction = 'expense';
      signedCents = -amountCents;
    } else if (rawDir === '收入') {
      direction = 'income';
      signedCents = amountCents;
    } else {
      direction = 'transfer';
      signedCents = 0;
    }

    const cleanTitle = rawTitle.replace(/\s*订单详情$/, '').trim() || '美团订单';
    const orderRef = extractMeituanOrderRef(cleanTitle, merchantOrderId);
    const fingerprint = txId
      ? `meituan:${txId}:${direction}`
      : `meituan_fallback:${parsedTime.datetime}:${direction}:${amountCents}:${r}`;

    records.push({
      fingerprint,
      source: 'meituan',
      datetime: parsedTime.datetime,
      dateOnly: parsedTime.dateOnly,
      direction,
      amountCents,
      signedCents,
      accountName,
      bankKey,
      walletChannel,
      isCreditRepayment,
      counterparty: cleanTitle,
      description: note && note !== '/' ? note : '',
      txType,
      status: txType,
      txId,
      merchantOrderId: orderRef ?? (merchantOrderId && merchantOrderId !== '/' ? merchantOrderId : undefined),
      linkedParentFingerprint: direction === 'refund' ? orderRef : undefined,
      promoNote,
      rawSummary: `${txType} | ${cleanTitle} | ${rawMethod} | 实付=${amountCents}`,
    });
  }

  return {
    source: 'meituan',
    records,
    skippedCount,
    warnings: [],
  };
}

export const meituanAdapter: TableStatementAdapter = {
  source: 'meituan',
  name: '美团',
  requiredHeaders: REQUIRED_HEADERS,
  matches: isMeituanMatrix,
  parseMatrix: parseMeituanMatrix,
};
