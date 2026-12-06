/**
 * Integer-cent monetary helpers to avoid floating-point drift across parsing,
 * cross-channel reconciliation, and refund netting.
 */

export function parseCents(raw: string | number | null | undefined): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return 0;
    return Math.round(raw * 100);
  }
  let cleaned = String(raw)
    .trim()
    .replace(/[¥￥,\s元]/g, '');
  if (!cleaned || cleaned === '/') return 0;

  let parenNegative = false;
  if (
    (cleaned.startsWith('(') && cleaned.endsWith(')')) ||
    (cleaned.startsWith('（') && cleaned.endsWith('）'))
  ) {
    parenNegative = true;
    cleaned = cleaned.slice(1, -1).trim();
  }

  const match = cleaned.match(/^([+-]?)(\d+)(?:\.(\d+))?$/);
  if (!match) {
    const num = Number(cleaned);
    if (!Number.isFinite(num)) return 0;
    const val = Math.round(num * 100);
    return parenNegative ? -Math.abs(val) : val;
  }
  const sign = parenNegative || match[1] === '-' ? -1 : 1;
  const whole = parseInt(match[2], 10);
  const fracRaw = (match[3] ?? '').padEnd(2, '0');
  const frac = parseInt(fracRaw.slice(0, 2), 10);
  const thirdDigit = fracRaw.length > 2 ? parseInt(fracRaw[2], 10) : 0;
  let cents = whole * 100 + frac;
  if (thirdDigit >= 5) cents += 1;
  return sign * cents;
}

export function formatCents(cents: number, opts?: { signed?: boolean; symbol?: boolean }): string {
  const abs = Math.abs(Math.round(cents));
  const yuan = Math.floor(abs / 100);
  const fen = abs % 100;
  const intStr = yuan.toLocaleString('en-US');
  const decStr = String(fen).padStart(2, '0');
  const prefix = opts?.signed ? (cents < 0 ? '-' : cents > 0 ? '+' : '') : cents < 0 ? '-' : '';
  const sym = opts?.symbol === false ? '' : '¥';
  return `${prefix}${sym}${intStr}.${decStr}`;
}

export function formatDateTime(ts: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${ts.getFullYear()}-${pad(ts.getMonth() + 1)}-${pad(ts.getDate())} ` +
    `${pad(ts.getHours())}:${pad(ts.getMinutes())}:${pad(ts.getSeconds())}`
  );
}

export function excelSerialToDateTimeString(serial: number): string {
  const totalSeconds = Math.round((serial - 25569) * 86400);
  const d = new Date(totalSeconds * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
  );
}

export function normalizeDateTimeString(raw: string | number): { datetime: string; dateOnly: string } | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 90000) {
    const dt = excelSerialToDateTimeString(raw);
    return { datetime: dt, dateOnly: dt.slice(0, 10) };
  }
  const s = String(raw).trim();
  if (!s) return null;

  // Numeric serial string
  if (/^\d{5}(?:\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (num > 20000 && num < 90000) {
      const dt = excelSerialToDateTimeString(num);
      return { datetime: dt, dateOnly: dt.slice(0, 10) };
    }
  }

  // YYYY-MM-DD HH:mm(:ss)? or YYYY/MM/DD ...
  const m = s.match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})[日T\s]*(?:(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (m) {
    const pad = (v: string | undefined, def = '00') => (v ?? def).padStart(2, '0');
    const dateOnly = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    const time = m[4] ? `${pad(m[4])}:${pad(m[5])}:${pad(m[6], '00')}` : '12:00:00';
    return { datetime: `${dateOnly} ${time}`, dateOnly };
  }

  // YYYYMMDD
  const compact = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) {
    const dateOnly = `${compact[1]}-${compact[2]}-${compact[3]}`;
    return { datetime: `${dateOnly} 12:00:00`, dateOnly };
  }

  return null;
}

export function addDays(dateOnly: string, deltaDays: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function diffDays(earlierDateOnly: string, laterDateOnly: string): number {
  const [y1, m1, d1] = earlierDateOnly.split('-').map(Number);
  const [y2, m2, d2] = laterDateOnly.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86400000);
}

export function addMonths(yearMonth: string, deltaMonths: number): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function diffMonths(earlierYearMonth: string, laterYearMonth: string): number {
  const [y1, m1] = earlierYearMonth.split('-').map(Number);
  const [y2, m2] = laterYearMonth.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}
