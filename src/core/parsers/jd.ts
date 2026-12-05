import { normalizeDateTimeString, parseCents } from '../money';
import type { Direction, ParseResult, SourceRecord } from '../types';
import { extractBankAccount } from './accountHelpers';
import type { TableStatementAdapter } from './registry';
import { createColumnIndex, findHeaderRowIndex } from './tabular';

const REQUIRED_HEADERS = [
  '交易时间',
  '商户名称',
  '交易说明',
  '金额',
  '收/付款方式',
  '交易状态',
  '收/支',
  '交易订单号',
] as const;

export function isJdMatrix(rows: unknown[][]): boolean {
  return findHeaderRowIndex(rows, REQUIRED_HEADERS, 40) >= 0;
}

export function parseJdMatrix(matrix: unknown[][]): ParseResult {
  const headerIdx = findHeaderRowIndex(matrix, REQUIRED_HEADERS, 40);
  if (headerIdx < 0) {
    throw new Error('未识别到京东交易流水表头');
  }

  const col = createColumnIndex(matrix[headerIdx]);

  const iTime = col('交易时间');
  const iMerchant = col('商户名称');
  const iDesc = col('交易说明');
  const iAmount = col('金额');
  const iMethod = col('收/付款方式');
  const iStatus = col('交易状态');
  const iDir = col('收/支');
  const iCategory = col('交易分类');
  const iTxId = col('交易订单号');
  const iMerchantOrder = col('商家订单号');

  const records: Omit<SourceRecord, 'batchId'>[] = [];
  let skippedCount = 0;

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || row.length < 7) continue;

    const rawTime = row[iTime];
    const parsedTime = normalizeDateTimeString(
      typeof rawTime === 'number' ? rawTime : String(rawTime ?? '').trim()
    );
    if (!parsedTime) continue;

    const counterpartyRaw = String(row[iMerchant] ?? '').trim();
    const descRaw = String(row[iDesc] ?? '').trim();
    const amountRaw = String(row[iAmount] ?? '').trim();
    const methodRaw = String(row[iMethod] ?? '').trim();
    const statusRaw = String(row[iStatus] ?? '').trim();
    const dirRaw = String(row[iDir] ?? '').trim();
    const platformCategory = iCategory >= 0 ? String(row[iCategory] ?? '').trim() : '';
    const txId = String(row[iTxId] ?? '').trim();
    const merchantOrderId =
      iMerchantOrder >= 0 ? String(row[iMerchantOrder] ?? '').trim() : '';

    // Handle amounts like "764.34(已退款563.57)" or "100.55(已全额退款)"
    const parenSplit = amountRaw.split(/[（(]/);
    const amountCents = Math.abs(parseCents(parenSplit[0]));
    const amountAnnotation =
      parenSplit.length > 1 ? parenSplit.slice(1).join('(').replace(/[)）]$/, '').trim() : '';

    if (amountCents === 0) {
      skippedCount++;
      continue;
    }

    const combinedStatus = amountAnnotation
      ? `${statusRaw} (${amountAnnotation})`
      : statusRaw;

    let accountName = methodRaw || '京东账户';
    let bankKey: string | undefined;
    let walletChannel: SourceRecord['walletChannel'];

    if (methodRaw === '微信支付') {
      accountName = '微信支付';
      walletChannel = 'wechat';
    } else if (methodRaw === '支付宝') {
      accountName = '支付宝';
      walletChannel = 'alipay';
    } else if (methodRaw === '在线支付') {
      accountName = '在线支付';
      walletChannel = 'any_online';
    } else if (methodRaw === '京东白条') {
      accountName = '京东白条';
    } else {
      const parsedAcc = extractBankAccount(methodRaw, 'alipay');
      accountName = parsedAcc.accountName;
      bankKey = parsedAcc.bankKey;
    }

    let direction: Direction;
    let signedCents = amountCents;
    let isCreditRepayment = false;

    if (
      statusRaw === '还款成功' ||
      (counterpartyRaw.includes('白条') && descRaw.includes('还款'))
    ) {
      direction = 'transfer';
      signedCents = 0;
      isCreditRepayment = true;
    } else if (statusRaw === '退款成功' || descRaw.startsWith('退款-')) {
      direction = 'refund';
      signedCents = amountCents;
    } else if (
      dirRaw === '支出' ||
      (dirRaw === '不计收支' && amountAnnotation.includes('已全额退款'))
    ) {
      direction = 'expense';
      signedCents = -amountCents;
    } else if (dirRaw === '收入') {
      direction = 'income';
      signedCents = amountCents;
    } else {
      direction = 'transfer';
      signedCents = 0;
    }

    // JD reuses the same 16-digit txId for split shipments and full refunds,
    // so combine txId + merchantOrderId + datetime + direction + amountCents.
    const fingerprint = txId
      ? `jd:${txId}:${merchantOrderId || 'none'}:${parsedTime.datetime}:${direction}:${amountCents}`
      : `jd_fallback:${parsedTime.datetime}:${direction}:${amountCents}:${r}`;

    const cleanMerchant =
      counterpartyRaw && counterpartyRaw !== '京东平台商户'
        ? counterpartyRaw
        : descRaw || '京东消费';

    records.push({
      fingerprint,
      source: 'jd',
      datetime: parsedTime.datetime,
      dateOnly: parsedTime.dateOnly,
      direction,
      amountCents,
      signedCents,
      accountName,
      bankKey,
      walletChannel,
      isCreditRepayment,
      counterparty: cleanMerchant,
      description: descRaw === cleanMerchant ? '' : descRaw,
      platformCategory,
      txType: counterpartyRaw,
      status: combinedStatus,
      txId,
      merchantOrderId: merchantOrderId || undefined,
      linkedParentFingerprint: direction === 'refund' && txId ? `jd_tx:${txId}` : undefined,
      rawSummary: `${counterpartyRaw} | ${descRaw} | ${amountRaw} | ${methodRaw} | ${combinedStatus}`,
    });
  }

  return {
    source: 'jd',
    records,
    skippedCount,
    warnings: [],
  };
}

export const jdAdapter: TableStatementAdapter = {
  source: 'jd',
  name: '京东',
  requiredHeaders: REQUIRED_HEADERS,
  matches: isJdMatrix,
  parseMatrix: parseJdMatrix,
};
