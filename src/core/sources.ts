import type { BillSource } from './types';

export type SourceTier = 'commerce' | 'wallet' | 'bank' | 'generic' | 'manual';

export interface SourceDescriptor {
  readonly id: BillSource;
  readonly tier: SourceTier;
  readonly name: string;
  readonly shortLabel: string;
  readonly fileHint?: string;
  readonly chipCls: string;
  readonly platformHints?: readonly string[];
}

export const SOURCE_CATALOG: Record<BillSource, SourceDescriptor> = {
  wechat: {
    id: 'wechat',
    tier: 'wallet',
    name: '微信',
    shortLabel: '微',
    fileHint: '.xlsx',
    chipCls: 'bg-emerald-50 text-emerald-700 border-emerald-200/70',
  },
  alipay: {
    id: 'alipay',
    tier: 'wallet',
    name: '支付宝',
    shortLabel: '支',
    fileHint: '.csv',
    chipCls: 'bg-sky-50 text-sky-700 border-sky-200/70',
  },
  jd: {
    id: 'jd',
    tier: 'commerce',
    name: '京东',
    shortLabel: '京',
    fileHint: '.csv',
    chipCls: 'bg-rose-50 text-rose-700 border-rose-200/70',
    platformHints: ['京东'],
  },
  meituan: {
    id: 'meituan',
    tier: 'commerce',
    name: '美团',
    shortLabel: '美',
    fileHint: '.csv',
    chipCls: 'bg-amber-50 text-amber-700 border-amber-200/70',
    platformHints: ['美团', '三快'],
  },
  cmb: {
    id: 'cmb',
    tier: 'bank',
    name: '招行',
    shortLabel: '招',
    fileHint: '.pdf',
    chipCls: 'bg-red-50 text-red-700 border-red-200/70',
  },
  generic: {
    id: 'generic',
    tier: 'generic',
    name: '表格',
    shortLabel: '表',
    chipCls: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  manual: {
    id: 'manual',
    tier: 'manual',
    name: '手动',
    shortLabel: '手',
    chipCls: 'bg-teal-50 text-teal-700 border-teal-200/70',
  },
};

export const IMPORTABLE_SOURCES: readonly BillSource[] = [
  'wechat',
  'alipay',
  'jd',
  'meituan',
  'cmb',
];

export function getSourceMeta(source: BillSource): SourceDescriptor {
  return SOURCE_CATALOG[source] ?? SOURCE_CATALOG.generic;
}

export function isCommerceSource(source: BillSource): boolean {
  return getSourceMeta(source).tier === 'commerce';
}

export function isWalletSource(source: BillSource): boolean {
  return getSourceMeta(source).tier === 'wallet';
}

export function isBankSource(source: BillSource): boolean {
  return getSourceMeta(source).tier === 'bank';
}
