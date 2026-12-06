export type BillSource =
  | 'wechat'
  | 'alipay'
  | 'jd'
  | 'meituan'
  | 'cmb'
  | 'generic'
  | 'manual';

export type Direction = 'expense' | 'income' | 'refund' | 'transfer';
export type CategoryOrigin =
  | 'manual'
  | 'user_rule'
  | 'builtin_rule'
  | 'platform'
  | 'fallback';

export interface CategoryDef {
  id: string;
  name: string;
  direction: 'expense' | 'income' | 'both';
  color: string;
  icon: string;
  isCustom?: boolean;
}

export type ThemeMode = 'system' | 'light' | 'dark';

export interface SecuritySettings {
  lockEnabled: boolean;
  pinHash?: string;
  pinSalt?: string;
  useSystemAuth: boolean;
  hideInRecents: boolean;
}

/**
 * Immutable raw record parsed from an imported statement file (or manual entry).
 */
export interface SourceRecord {
  fingerprint: string;
  source: BillSource;
  batchId: string;
  datetime: string;
  dateOnly: string;
  direction: Direction;
  amountCents: number;
  signedCents: number;
  balanceCents?: number;
  accountName: string;
  bankKey?: string;
  walletChannel?: 'wechat' | 'alipay' | 'any_online';
  isCreditRepayment?: boolean;
  counterparty: string;
  description: string;
  platformCategory?: string;
  txType?: string;
  status?: string;
  txId?: string;
  merchantOrderId?: string;
  linkedParentFingerprint?: string;
  promoNote?: string;
  isFamilyCard?: boolean;
  rawSummary: string;
}

export interface TxOverride {
  id: string;
  manualCategoryId?: string;
  note?: string;
  isFixedLarge?: boolean;
  amortizeMonths?: number;
  userTags?: string[];
  reimbursable?: boolean;
  manualOffsetTargetId?: string;
  manualMergeTargetId?: string;
  dismissedSuspectKeys?: string[];
}

export interface SuspectPair {
  id: string;
  walletTxId: string;
  walletMerchant: string;
  walletDateOnly: string;
  walletAmountCents: number;
  cmbFingerprint: string;
  cmbMerchant: string;
  cmbDateOnly: string;
  cmbAmountCents: number;
  diffCents: number;
  bankAccountName: string;
}

/**
 * Unified ledger transaction displayed to the user after cross-channel merging
 * and refund/AA linkage.
 */
export interface Transaction {
  id: string;
  primaryFingerprint: string;
  sourceFingerprints: string[];
  sources: BillSource[];
  batchIds: string[];
  datetime: string;
  dateOnly: string;
  direction: Direction;
  amountCents: number;
  refundedAmountCents: number;
  linkedRefundIds: string[];
  linkedExpenseId?: string;
  manualOffsetTargetId?: string;
  accountName: string;
  bankKey?: string;
  merchant: string;
  description: string;
  secondaryChannelInfo?: string;
  categoryId: string;
  categoryOrigin: CategoryOrigin;
  manualCategoryId?: string;
  note: string;
  tags: string[];
  userTags: string[];
  isFixedLarge?: boolean;
  amortizeMonths?: number;
  reimbursable?: boolean;
  mergeKind?: 'single' | '1to1' | 'n_to_1' | '3tier' | 'manual';
}

export interface CategoryRule {
  id: string;
  keyword: string;
  matchType: 'contains' | 'regex' | 'exact';
  categoryId: string;
  direction?: 'expense' | 'income';
  minAmountCents?: number;
  maxAmountCents?: number;
  accountKeyword?: string;
  autoTags?: string[];
  priority: number;
  enabled: boolean;
  createdAt: string;
}

export interface ImportBatch {
  id: string;
  fileName: string;
  source: BillSource;
  importedAt: string;
  totalRows: number;
  addedCount: number;
  duplicateCount: number;
  skippedZeroOrInvalid: number;
  mergedPairsCount: number;
  refundLinkedCount: number;
}

export interface AppMetaEntry {
  key: string;
  value: string;
}

export interface BudgetSettings {
  monthlyBudgetCents: number;
  categoryBudgets: Record<string, number>;
}

export interface ParseResult {
  source: BillSource;
  accountName?: string;
  accountHolder?: string;
  records: Omit<SourceRecord, 'batchId'>[];
  skippedCount: number;
  warnings: string[];
}

export interface GenericColumnMapping {
  datetimeCol: number;
  amountCol: number;
  outflowCol?: number;
  inflowCol?: number;
  directionCol?: number;
  counterpartyCol?: number;
  descriptionCol?: number;
  accountCol?: number;
  categoryCol?: number;
  headerRowIndex: number;
  expenseKeyword?: string;
  incomeKeyword?: string;
}

export interface TablePreview {
  fileName: string;
  rows: string[][];
  suggestedMapping: GenericColumnMapping;
}
