import { getSourceMeta, SOURCE_CATALOG } from '../core/sources';

export { getSourceMeta, SOURCE_CATALOG };

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function formatDayHeader(dateOnly: string): string {
  const parts = dateOnly.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateOnly;
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = WEEKDAYS[dt.getUTCDay()] ?? '';
  return `${String(m).padStart(2, '0')}月${String(d).padStart(2, '0')}日 ${wd}`;
}

export function formatMonthChip(month: string): string {
  if (month === 'ALL') return '全部';
  const parts = month.split('-');
  if (parts.length !== 2) return month;
  return `${parts[0].slice(2)}年${Number(parts[1])}月`;
}
