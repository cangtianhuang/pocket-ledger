import { normalizeDateTimeString, parseCents } from '../money';
import type { Direction, ParseResult, SourceRecord } from '../types';
import { extractBankAccount } from './accountHelpers';
import type { TableStatementAdapter } from './registry';
import { createColumnIndex, findHeaderRowIndex } from './tabular';

const REQUIRED_HEADERS = ['交易时间', '交易类型', '收/支', '金额(元)', '交易单号'] as const;

export function isWeChatMatrix(rows: unknown[][]): boolean {
  return findHeaderRowIndex(rows, REQUIRED_HEADERS, 35) >= 0;
}

export function parseWeChatMatrix(matrix: unknown[][]): ParseResult {
  const headerIdx = findHeaderRowIndex(matrix, REQUIRED_HEADERS, 35);
  if (headerIdx < 0) {
    throw new Error('未识别到微信支付账单表头（缺少交易时间/交易类型/金额(元)/交易单号等列）');
  }

  const col = createColumnIndex(matrix[headerIdx]);

  const iTime = col('交易时间');
  const iType = col('交易类型');
  const iCounterparty = col('交易对方');
  const iGoods = col('商品');
  const iDir = col('收/支');
  const iAmount = col('金额(元)');
  const iMethod = col('支付方式');
  const iStatus = col('当前状态');
  const iTxId = col('交易单号');
  const iMerchantOrder = col('商户单号');
  const iNote = col('备注');

  const records: Omit<SourceRecord, 'batchId'>[] = [];
  let skippedCount = 0;

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || row.length < 6) continue;
    const rawTime = row[iTime];
    const parsedTime = normalizeDateTimeString(
      typeof rawTime === 'number' ? rawTime : String(rawTime ?? '').trim()
    );
    if (!parsedTime) continue;

    const txType = String(row[iType] ?? '').trim();
    const counterparty = String(row[iCounterparty] ?? '').trim();
    const goods = String(row[iGoods] ?? '').trim();
    const rawDir = String(row[iDir] ?? '').trim();
    const amountCents = Math.abs(parseCents(row[iAmount] as string | number));
    const rawMethod = String(row[iMethod] ?? '').trim();
    const status = String(row[iStatus] ?? '').trim();
    const txId = String(row[iTxId] ?? '').trim();
    const merchantOrderId = iMerchantOrder >= 0 ? String(row[iMerchantOrder] ?? '').trim() : '';
    const note = iNote >= 0 ? String(row[iNote] ?? '').trim() : '';

    if (amountCents === 0) {
      skippedCount++;
      continue;
    }

    const { accountName: parsedAccount, bankKey } = extractBankAccount(rawMethod, 'wechat');
    let accountName = parsedAccount;
    if ((rawMethod === '/' || !rawMethod) && status.includes('零钱通')) {
      accountName = '微信零钱通';
    } else if ((rawMethod === '/' || !rawMethod) && status.includes('零钱')) {
      accountName = '微信零钱';
    }

    let direction: Direction;
    let signedCents = amountCents;
    let linkedParentFingerprint: string | undefined;

    const isNeutralType = /零钱提现|零钱充值|转入零钱通|零钱通转出|信用卡还款/.test(txType);
    if (rawDir === '/' || isNeutralType) {
      direction = 'transfer';
      signedCents = 0;
    } else if (
      rawDir === '收入' &&
      (txType.includes('退款') || status.includes('退款') || status === '对方已退还')
    ) {
      direction = 'refund';
      signedCents = amountCents;
      // Note: For WeChat red-packet refund rows, txId matches the original sent red-packet's merchantOrderId
      if (txType.includes('红包-退款') && txId) {
        linkedParentFingerprint = `wechat_merchant:${txId}`;
      }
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

    const fingerprint = txId
      ? `wechat:${txId}`
      : `wechat_fallback:${parsedTime.datetime}:${signedCents}:${counterparty}:${r}`;

    const cleanCounterparty = counterparty && counterparty !== '/' ? counterparty : txType;
    const cleanGoods = goods && goods !== '/' ? goods : note && note !== '/' ? note : '';

    records.push({
      fingerprint,
      source: 'wechat',
      datetime: parsedTime.datetime,
      dateOnly: parsedTime.dateOnly,
      direction,
      amountCents,
      signedCents,
      accountName,
      bankKey,
      counterparty: cleanCounterparty,
      description: cleanGoods,
      txType,
      status,
      txId,
      merchantOrderId: merchantOrderId && merchantOrderId !== '/' ? merchantOrderId : undefined,
      linkedParentFingerprint,
      rawSummary: `${txType} | ${counterparty} | ${goods} | ${rawMethod} | ${status}`,
    });
  }

  return {
    source: 'wechat',
    records,
    skippedCount,
    warnings: [],
  };
}

export const wechatAdapter: TableStatementAdapter = {
  source: 'wechat',
  name: '微信支付',
  requiredHeaders: REQUIRED_HEADERS,
  matches: isWeChatMatrix,
  parseMatrix: parseWeChatMatrix,
};
