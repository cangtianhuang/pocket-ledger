import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import * as XLSX from 'xlsx';
import { getCategoryName } from './categories';
import { formatCents } from './money';
import type { CategoryDef, Transaction } from './types';

export function buildExportWorkbook(
  transactions: Transaction[],
  customCategories: CategoryDef[] = []
): Uint8Array {
  const rows = transactions.map((tx) => ({
    日期时间: tx.datetime,
    收支类型:
      tx.direction === 'expense'
        ? '支出'
        : tx.direction === 'income'
          ? '收入'
          : tx.direction === 'refund'
            ? '退款'
            : '内部流转',
    分类: getCategoryName(tx.categoryId, customCategories),
    商户: tx.merchant,
    说明: tx.description,
    金额: formatCents(tx.amountCents, { symbol: false }),
    已冲销:
      tx.refundedAmountCents > 0
        ? formatCents(tx.refundedAmountCents, { symbol: false })
        : '0.00',
    固定大额: tx.isFixedLarge ? '是' : '否',
    分摊期数: tx.amortizeMonths ? `${tx.amortizeMonths}期` : '',
    专项标签: tx.userTags?.join(' ') ?? '',
    账户: tx.accountName,
    合并来源: tx.sources.join('+'),
    备注: tx.note,
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '简账明细');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer | Uint8Array;
  return out instanceof Uint8Array ? out : new Uint8Array(out);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function saveAndShareFile(
  fileName: string,
  content: string | Uint8Array,
  mimeType: string
): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    if (typeof content === 'string') {
      await Filesystem.writeFile({
        path: fileName,
        data: content,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
    } else {
      await Filesystem.writeFile({
        path: fileName,
        data: uint8ToBase64(content),
        directory: Directory.Cache,
      });
    }
    const uriRes = await Filesystem.getUri({
      directory: Directory.Cache,
      path: fileName,
    });
    await Share.share({
      title: fileName,
      url: uriRes.uri,
      dialogTitle: '保存或分享账本文件',
    });
    return;
  }

  const blob =
    typeof content === 'string'
      ? new Blob([content], { type: mimeType })
      : new Blob(
          [
            content.buffer.slice(
              content.byteOffset,
              content.byteOffset + content.byteLength
            ) as ArrayBuffer,
          ],
          { type: mimeType }
        );
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
