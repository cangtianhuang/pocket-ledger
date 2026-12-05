import { parseCents } from '../money';
import type { Direction, ParseResult, SourceRecord } from '../types';
import { extractPdfPages, type PdfTextItem } from './pdfLoader';
import type { PdfStatementAdapter } from './registry';

interface CmbRowCluster {
  yAnchor: number;
  dateItems: PdfTextItem[];
  currencyItems: PdfTextItem[];
  amountItems: PdfTextItem[];
  balanceItems: PdfTextItem[];
  summaryItems: PdfTextItem[];
  counterpartyItems: PdfTextItem[];
}

function joinCellItems(items: PdfTextItem[]): string {
  if (items.length === 0) return '';
  // Sort top-to-bottom (larger y first), then left-to-right (smaller x first)
  const sorted = [...items].sort((a, b) => {
    if (Math.abs(a.y - b.y) > 2) return b.y - a.y;
    return a.x - b.x;
  });

  // Group into lines by y proximity, join tokens on same line intelligently,
  // then join wrapped lines without inserting spurious spaces inside Chinese words.
  const lines: PdfTextItem[][] = [];
  for (const item of sorted) {
    const lastLine = lines[lines.length - 1];
    if (!lastLine || Math.abs(lastLine[0].y - item.y) > 2.5) {
      lines.push([item]);
    } else {
      lastLine.push(item);
    }
  }

  const lineStrings = lines.map((line) => {
    line.sort((a, b) => a.x - b.x);
    let out = '';
    for (let i = 0; i < line.length; i++) {
      const token = line[i].str.trim();
      if (!token) continue;
      if (out) {
        const prev = line[i - 1];
        const gap = line[i].x - (prev.x + prev.width);
        const endsAscii = /[A-Za-z0-9]$/.test(out);
        const startsAscii = /^[A-Za-z0-9]/.test(token);
        if (gap > 2.5 && endsAscii && startsAscii) {
          out += ' ';
        }
      }
      out += token;
    }
    return out;
  });

  let joined = '';
  for (const ls of lineStrings) {
    if (!ls) continue;
    if (!joined) {
      joined = ls;
    } else if (/[A-Za-z0-9]$/.test(joined) && /^[A-Za-z0-9]/.test(ls)) {
      joined += ' ' + ls;
    } else {
      joined += ls;
    }
  }
  return joined.trim();
}

function extractCmbMetadata(page1Items: PdfTextItem[]): {
  accountHolder?: string;
  cardLast4: string;
} {
  // Group page 1 items into visual lines to read header fields reliably
  const sorted = [...page1Items].sort((a, b) => b.y - a.y || a.x - b.x);
  const fullText = sorted.map((it) => it.str).join(' ');

  let cardLast4 = '0000';
  const cardMatch = fullText.match(/账号[：:]\s*[0-9*]+\s*(\d{4})/);
  if (cardMatch) {
    cardLast4 = cardMatch[1];
  } else {
    const maskedMatch = fullText.match(/\d{4}\*+(\d{4})/);
    if (maskedMatch) cardLast4 = maskedMatch[1];
  }

  let accountHolder: string | undefined;
  const holderMatch = fullText.match(/户\s*名[：:]\s*([^\s]+)/);
  if (holderMatch) {
    accountHolder = holderMatch[1].trim();
  }

  return { accountHolder, cardLast4 };
}

function findTableBounds(items: PdfTextItem[]): { topY: number; bottomY: number } {
  // Header ends near "Date" / "Currency" / "Transaction Amount" / "Balance"
  const headerMarkers = items.filter((it) =>
    /^(Date|Currency|Balance|Counter\s*Party|记账日期)$/i.test(it.str.trim())
  );
  const topY = headerMarkers.length > 0 ? Math.min(...headerMarkers.map((it) => it.y)) - 4 : 790;

  // Footer starts at page number ("1/16") or "温馨提示"
  const footerMarkers = items.filter((it) => {
    const s = it.str.trim();
    return /^\d+\/\d+$/.test(s) || s.includes('温馨提示') || s.includes('交易流水验真');
  });
  const bottomY = footerMarkers.length > 0 ? Math.max(...footerMarkers.map((it) => it.y)) + 4 : 30;

  return { topY, bottomY };
}

export function isCmbPdfPages(pages: PdfTextItem[][]): boolean {
  if (pages.length === 0) return false;
  const page1FullText = pages[0].map((it) => it.str).join(' ');
  return page1FullText.includes('招商银行') || page1FullText.includes('China Merchants Bank');
}

export function parseCmbPdfPages(pages: PdfTextItem[][]): ParseResult {
  if (pages.length === 0) {
    throw new Error('PDF 文件内容为空');
  }

  if (!isCmbPdfPages(pages)) {
    throw new Error('未识别到招商银行交易流水表头');
  }

  const { accountHolder, cardLast4 } = extractCmbMetadata(pages[0]);
  const bankKey = `CMB:${cardLast4}`;
  const accountName = `招商银行(${cardLast4})`;

  const records: Omit<SourceRecord, 'batchId'>[] = [];
  const occurrenceCounter = new Map<string, number>();

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const items = pages[pIdx];
    const { topY, bottomY } = findTableBounds(items);

    const bodyItems = items.filter((it) => it.y < topY && it.y > bottomY);

    // Date anchors on left column (x < 95)
    const anchors = bodyItems
      .filter((it) => it.x < 95 && /^\d{4}-\d{2}-\d{2}$/.test(it.str.trim()))
      .sort((a, b) => b.y - a.y);

    if (anchors.length === 0) continue;

    const clusters: CmbRowCluster[] = anchors.map((a) => ({
      yAnchor: a.y,
      dateItems: [],
      currencyItems: [],
      amountItems: [],
      balanceItems: [],
      summaryItems: [],
      counterpartyItems: [],
    }));

    for (const item of bodyItems) {
      let bestIdx = -1;
      let bestDist = Infinity;
      for (let k = 0; k < clusters.length; k++) {
        const dist = Math.abs(item.y - clusters[k].yAnchor);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = k;
        }
      }
      if (bestIdx < 0 || bestDist > 15) continue;

      const c = clusters[bestIdx];
      if (item.x < 95) c.dateItems.push(item);
      else if (item.x < 150) c.currencyItems.push(item);
      else if (item.x < 230) c.amountItems.push(item);
      else if (item.x < 303) c.balanceItems.push(item);
      else if (item.x < 415) c.summaryItems.push(item);
      else c.counterpartyItems.push(item);
    }

    for (const c of clusters) {
      const dateOnly = joinCellItems(c.dateItems);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) continue;

      const currency = joinCellItems(c.currencyItems) || 'CNY';
      const amountRaw = joinCellItems(c.amountItems);
      const balanceRaw = joinCellItems(c.balanceItems);
      const txSummary = joinCellItems(c.summaryItems);
      const counterparty = joinCellItems(c.counterpartyItems);

      const signedCents = parseCents(amountRaw);
      const balanceCents = parseCents(balanceRaw);
      const amountCents = Math.abs(signedCents);

      let direction: Direction;
      if (
        /朝朝宝|朝朝盈|理财|电子汇差/.test(txSummary) ||
        (accountHolder && counterparty === accountHolder)
      ) {
        direction = 'transfer';
      } else if (signedCents > 0) {
        if (/退款|退货|冲正|快捷支付|银联快捷支付|无卡自助消费/.test(txSummary)) {
          direction = 'refund';
        } else {
          direction = 'income';
        }
      } else if (signedCents < 0) {
        direction = 'expense';
      } else {
        direction = 'transfer';
      }

      const baseFpKey = `cmb:${cardLast4}:${dateOnly}:${signedCents}:${balanceCents}:${txSummary}:${counterparty}`;
      const occ = (occurrenceCounter.get(baseFpKey) ?? 0) + 1;
      occurrenceCounter.set(baseFpKey, occ);
      const fingerprint = `${baseFpKey}:#${occ}`;

      records.push({
        fingerprint,
        source: 'cmb',
        datetime: `${dateOnly} 12:00:00`,
        dateOnly,
        direction,
        amountCents,
        signedCents,
        balanceCents,
        accountName,
        bankKey,
        counterparty: counterparty || txSummary || '招商银行交易',
        description: txSummary,
        txType: txSummary,
        status: currency,
        rawSummary: `${dateOnly} | ${signedCents} | bal=${balanceCents} | ${txSummary} | ${counterparty}`,
      });
    }
  }

  // Assign deterministic chronological intra-day timestamps (12:00:00 + seq seconds,
  // up to 43,200 rows/day without wrap) so balance tracking picks the latest row reliably
  // regardless of whether the PDF was exported ascending or descending.
  const firstDate = records[0]?.dateOnly ?? '';
  const lastDate = records[records.length - 1]?.dateOnly ?? '';
  const isDescending = firstDate > lastDate;
  const chronoRecords = isDescending ? [...records].reverse() : records;
  const perDateCounter = new Map<string, number>();

  for (const rec of chronoRecords) {
    const daySeq = perDateCounter.get(rec.dateOnly) ?? 0;
    perDateCounter.set(rec.dateOnly, daySeq + 1);
    const totalSec = Math.min(23 * 3600 + 59 * 60 + 59, 12 * 3600 + daySeq);
    const hh = String(Math.floor(totalSec / 3600)).padStart(2, '0');
    const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
    const ss = String(totalSec % 60).padStart(2, '0');
    rec.datetime = `${rec.dateOnly} ${hh}:${mm}:${ss}`;
  }

  return {
    source: 'cmb',
    accountName,
    accountHolder,
    records,
    skippedCount: 0,
    warnings: [],
  };
}

export async function parseCmbPdfBuffer(buffer: ArrayBuffer): Promise<ParseResult> {
  const pages = await extractPdfPages(buffer);
  return parseCmbPdfPages(pages);
}

export const cmbPdfAdapter: PdfStatementAdapter = {
  source: 'cmb',
  name: '招商银行',
  matches: isCmbPdfPages,
  parsePages: parseCmbPdfPages,
};
