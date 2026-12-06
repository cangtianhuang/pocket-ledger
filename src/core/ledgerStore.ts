import { mergeAllCategories } from './categories';
import { classifyTransaction } from './categorizer';
import { createInMemoryDb, db, type PocketLedgerDB } from './db';
import { reconcileLedger, type ReconcileStats } from './merger';
import { formatDateTime } from './money';
import {
  DEFAULT_PARSER_REGISTRY,
  NeedsManualMappingError,
  parseBillFile,
  parseGenericTable,
  previewGenericTable,
  type ParserRegistry,
} from './parsers';
import {
  decryptBackupPayload,
  encryptBackupPayload,
  isEncryptedBackup,
} from './security';
import { isBankSource } from './sources';
import type {
  AppMetaEntry,
  BudgetSettings,
  CategoryDef,
  CategoryRule,
  Direction,
  GenericColumnMapping,
  ImportBatch,
  ParseResult,
  SecuritySettings,
  SourceRecord,
  SuspectPair,
  TablePreview,
  ThemeMode,
  Transaction,
  TxOverride,
} from './types';

export interface LedgerSnapshot {
  transactions: Transaction[];
  sourceRecords: SourceRecord[];
  rules: CategoryRule[];
  batches: ImportBatch[];
  suspectPairs: SuspectPair[];
  budgetSettings: BudgetSettings;
  customCategories: CategoryDef[];
  allCategories: CategoryDef[];
  allUserTags: string[];
  themeMode: ThemeMode;
  securitySettings: SecuritySettings;
  availableMonths: string[];
  existingAccounts: string[];
  shouldRemindBackup: boolean;
  storageMode: 'persistent' | 'ephemeral_file';
}

export type ImportFileOutcome =
  | { kind: 'imported'; batch: ImportBatch }
  | { kind: 'restored'; records: number; rules: number }
  | { kind: 'needs_password'; fileName: string; encryptedText: string }
  | {
      kind: 'needs_mapping';
      fileName: string;
      buffer: ArrayBuffer;
      preview: TablePreview;
    };

export interface LedgerBackupPayload {
  schemaVersion: 1 | 2;
  app: 'PocketLedger';
  exportedAt: string;
  sourceRecords: SourceRecord[];
  transactions: Transaction[];
  rules: CategoryRule[];
  batches: ImportBatch[];
  txOverrides?: TxOverride[];
  appMeta?: AppMetaEntry[];
}

export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  lockEnabled: false,
  useSystemAuth: true,
  hideInRecents: false,
};

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function parseJsonMeta<T>(entry: AppMetaEntry | undefined, fallback: T): T {
  if (!entry) return fallback;
  try {
    return JSON.parse(entry.value) as T;
  } catch {
    return fallback;
  }
}

function normalizeTagList(tags: string[] | undefined): string[] {
  if (!tags) return [];
  const seen = new Set<string>();
  for (const raw of tags) {
    const clean = raw.trim().replace(/^#/, '');
    if (clean) seen.add(clean);
  }
  return Array.from(seen);
}

/**
 * Cohesive persistence & domain seam over local IndexedDB (`PocketLedgerDB`).
 * Both React UI and automated tests cross this single deep interface.
 */
export function createLedgerStore(
  targetDb: PocketLedgerDB = db,
  parserRegistry: ParserRegistry = DEFAULT_PARSER_REGISTRY
) {
  let activeDb: PocketLedgerDB = targetDb;
  let storageMode: 'persistent' | 'ephemeral_file' = 'persistent';
  let dbReadyPromise: Promise<void> | null = null;

  async function ensureDb(): Promise<void> {
    if (!dbReadyPromise) {
      dbReadyPromise = (async () => {
        try {
          if (typeof targetDb.open === 'function') {
            await targetDb.open();
          }
        } catch {
          activeDb = createInMemoryDb();
          storageMode = 'ephemeral_file';
        }
      })();
    }
    await dbReadyPromise;
  }

  async function bumpChangesSinceBackup(delta = 1): Promise<void> {
    const prev = await activeDb.appMeta.get('changesSinceBackup');
    const next = (prev ? Number(prev.value) || 0 : 0) + delta;
    await activeDb.appMeta.put({ key: 'changesSinceBackup', value: String(next) });
  }

  async function applyReconcile(): Promise<ReconcileStats> {
    const [allSources, existingTxs, rules, overrides] = await Promise.all([
      activeDb.sourceRecords.toArray(),
      activeDb.transactions.toArray(),
      activeDb.rules.toArray(),
      activeDb.txOverrides.toArray(),
    ]);

    const overrideMap = new Map(overrides.map((o) => [o.id, o]));
    const migratedOverrides: TxOverride[] = [];
    for (const tx of existingTxs) {
      if ((tx.manualCategoryId || tx.note) && !overrideMap.has(tx.primaryFingerprint)) {
        const ov: TxOverride = {
          id: tx.primaryFingerprint,
          manualCategoryId: tx.manualCategoryId,
          note: tx.note || undefined,
        };
        overrideMap.set(ov.id, ov);
        migratedOverrides.push(ov);
      }
    }
    if (migratedOverrides.length > 0) {
      await activeDb.txOverrides.bulkPut(migratedOverrides);
    }

    const result = reconcileLedger(allSources, rules, Array.from(overrideMap.values()));

    await activeDb.transaction('rw', [activeDb.transactions, activeDb.appMeta], async () => {
      await activeDb.transactions.clear();
      if (result.transactions.length > 0) {
        await activeDb.transactions.bulkPut(result.transactions);
      }
      await activeDb.appMeta.put({
        key: 'suspectPairs',
        value: JSON.stringify(result.suspectPairs),
      });
    });

    return result;
  }

  async function commitParsedResult(
    parsed: ParseResult,
    fileName: string
  ): Promise<ImportBatch> {
    const batchId = makeId('batch');
    const importedAt = formatDateTime(new Date());

    const existingFingerprints = new Set(
      (await activeDb.sourceRecords.toCollection().primaryKeys()) as string[]
    );

    const toInsert: SourceRecord[] = [];
    let duplicateCount = 0;
    const seenInBatch = new Set<string>();

    for (const r of parsed.records) {
      if (existingFingerprints.has(r.fingerprint) || seenInBatch.has(r.fingerprint)) {
        duplicateCount++;
        continue;
      }
      seenInBatch.add(r.fingerprint);
      toInsert.push({ ...r, batchId });
    }

    if (toInsert.length > 0) {
      await activeDb.sourceRecords.bulkPut(toInsert);
      await bumpChangesSinceBackup(toInsert.length);
    }

    const reconciled = await applyReconcile();

    const batch: ImportBatch = {
      id: batchId,
      fileName,
      source: parsed.source,
      importedAt,
      totalRows: parsed.records.length,
      addedCount: toInsert.length,
      duplicateCount,
      skippedZeroOrInvalid: parsed.skippedCount,
      mergedPairsCount: reconciled.mergedPairsCount,
      refundLinkedCount: reconciled.refundLinkedCount,
    };

    await activeDb.batches.put(batch);
    return batch;
  }

  async function restoreBackup(
    rawText: string,
    mode: 'replace' | 'merge' = 'replace',
    password?: string
  ): Promise<{ records: number; rules: number }> {
    const jsonText = isEncryptedBackup(rawText)
      ? await decryptBackupPayload(rawText, password ?? '')
      : rawText;

    let rawParsed: unknown;
    try {
      rawParsed = JSON.parse(jsonText);
    } catch {
      throw new Error('备份文件不是有效的 JSON 格式');
    }
    const parsed = rawParsed as Partial<LedgerBackupPayload>;
    if (!parsed || parsed.app !== 'PocketLedger' || !Array.isArray(parsed.sourceRecords)) {
      throw new Error('无效的简账备份文件（缺少 PocketLedger 数据结构）');
    }

    const sourceRecords = parsed.sourceRecords.filter(
      (r): r is SourceRecord =>
        Boolean(r) &&
        typeof r.fingerprint === 'string' &&
        typeof r.dateOnly === 'string' &&
        Number.isFinite(r.amountCents)
    );
    const transactions = Array.isArray(parsed.transactions) ? parsed.transactions : [];
    const rules = Array.isArray(parsed.rules) ? parsed.rules : [];
    const batches = Array.isArray(parsed.batches) ? parsed.batches : [];
    const txOverrides = Array.isArray(parsed.txOverrides) ? parsed.txOverrides : [];
    const appMeta = Array.isArray(parsed.appMeta) ? parsed.appMeta : [];

    await activeDb.transaction(
      'rw',
      [
        activeDb.sourceRecords,
        activeDb.transactions,
        activeDb.rules,
        activeDb.batches,
        activeDb.txOverrides,
        activeDb.appMeta,
      ],
      async () => {
        if (mode === 'replace') {
          await Promise.all([
            activeDb.sourceRecords.clear(),
            activeDb.transactions.clear(),
            activeDb.rules.clear(),
            activeDb.batches.clear(),
            activeDb.txOverrides.clear(),
            activeDb.appMeta.clear(),
          ]);
          if (sourceRecords.length > 0) await activeDb.sourceRecords.bulkPut(sourceRecords);
          if (transactions.length > 0) await activeDb.transactions.bulkPut(transactions);
          if (rules.length > 0) await activeDb.rules.bulkPut(rules);
          if (batches.length > 0) await activeDb.batches.bulkPut(batches);
          if (txOverrides.length > 0) await activeDb.txOverrides.bulkPut(txOverrides);
          if (appMeta.length > 0) await activeDb.appMeta.bulkPut(appMeta);
          return;
        }

        if (sourceRecords.length > 0) await activeDb.sourceRecords.bulkPut(sourceRecords);
        if (transactions.length > 0) await activeDb.transactions.bulkPut(transactions);
        if (rules.length > 0) await activeDb.rules.bulkPut(rules);
        if (batches.length > 0) await activeDb.batches.bulkPut(batches);

        if (txOverrides.length > 0) {
          const existingOvs = await activeDb.txOverrides.toArray();
          const existingMap = new Map(existingOvs.map((o) => [o.id, o]));
          const mergedOvs: TxOverride[] = txOverrides.map((incoming) => {
            const prev = existingMap.get(incoming.id);
            if (!prev) return incoming;
            const dismissed = Array.from(
              new Set([
                ...(prev.dismissedSuspectKeys ?? []),
                ...(incoming.dismissedSuspectKeys ?? []),
              ])
            );
            const mergedTags = Array.from(
              new Set([...(prev.userTags ?? []), ...(incoming.userTags ?? [])])
            );
            return {
              id: incoming.id,
              manualCategoryId: prev.manualCategoryId ?? incoming.manualCategoryId,
              note: prev.note !== undefined ? prev.note : incoming.note,
              isFixedLarge: prev.isFixedLarge ?? incoming.isFixedLarge,
              amortizeMonths: prev.amortizeMonths ?? incoming.amortizeMonths,
              reimbursable: prev.reimbursable ?? incoming.reimbursable,
              userTags: mergedTags.length > 0 ? mergedTags : undefined,
              manualOffsetTargetId:
                prev.manualOffsetTargetId ?? incoming.manualOffsetTargetId,
              manualMergeTargetId:
                prev.manualMergeTargetId ?? incoming.manualMergeTargetId,
              dismissedSuspectKeys: dismissed.length > 0 ? dismissed : undefined,
            };
          });
          await activeDb.txOverrides.bulkPut(mergedOvs);
        }

        if (appMeta.length > 0) {
          const existingMeta = await activeDb.appMeta.toArray();
          const existingKeys = new Set(existingMeta.map((m) => m.key));
          const missingMeta = appMeta.filter((m) => !existingKeys.has(m.key));
          if (missingMeta.length > 0) {
            await activeDb.appMeta.bulkPut(missingMeta);
          }
        }
      }
    );

    await applyReconcile();
    return { records: sourceRecords.length, rules: rules.length };
  }

  const rawStore = {
    async getSnapshot(): Promise<LedgerSnapshot> {
      const [
        transactions,
        sourceRecords,
        rules,
        batches,
        suspectEntry,
        budgetEntry,
        customCatsEntry,
        themeEntry,
        securityEntry,
        lastBackupEntry,
        changesEntry,
      ] = await Promise.all([
        activeDb.transactions.toArray(),
        activeDb.sourceRecords.toArray(),
        activeDb.rules.toArray(),
        activeDb.batches.toArray(),
        activeDb.appMeta.get('suspectPairs'),
        activeDb.appMeta.get('budgetSettings'),
        activeDb.appMeta.get('customCategories'),
        activeDb.appMeta.get('themeMode'),
        activeDb.appMeta.get('securitySettings'),
        activeDb.appMeta.get('lastBackupAt'),
        activeDb.appMeta.get('changesSinceBackup'),
      ]);

      transactions.sort((a, b) => b.datetime.localeCompare(a.datetime));
      batches.sort((a, b) => b.importedAt.localeCompare(a.importedAt));

      const monthSet = new Set<string>();
      const accountSet = new Set<string>();
      const tagSet = new Set<string>();
      for (const tx of transactions) {
        monthSet.add(tx.dateOnly.slice(0, 7));
        if (tx.accountName) accountSet.add(tx.accountName);
        for (const t of tx.userTags ?? []) {
          if (t) tagSet.add(t);
        }
      }

      const customCategories = parseJsonMeta<CategoryDef[]>(customCatsEntry, []);
      const allCategories = mergeAllCategories(customCategories);
      const themeRaw = themeEntry?.value;
      const themeMode: ThemeMode =
        themeRaw === 'light' || themeRaw === 'dark' || themeRaw === 'system'
          ? themeRaw
          : 'system';

      const lastBackupAt = lastBackupEntry?.value ?? null;
      const changesSinceBackup = changesEntry ? Number(changesEntry.value) || 0 : 0;
      const daysSinceBackup = lastBackupAt
        ? (Date.now() - Date.parse(lastBackupAt)) / 86400000
        : 999;

      return {
        transactions,
        sourceRecords,
        rules,
        batches,
        suspectPairs: parseJsonMeta<SuspectPair[]>(suspectEntry, []),
        budgetSettings: parseJsonMeta<BudgetSettings>(budgetEntry, {
          monthlyBudgetCents: 0,
          categoryBudgets: {},
        }),
        customCategories,
        allCategories,
        allUserTags: Array.from(tagSet).sort(),
        themeMode,
        securitySettings: {
          ...DEFAULT_SECURITY_SETTINGS,
          ...parseJsonMeta<Partial<SecuritySettings>>(securityEntry, {}),
        },
        availableMonths: Array.from(monthSet).sort((a, b) => b.localeCompare(a)),
        existingAccounts: Array.from(accountSet),
        shouldRemindBackup:
          changesSinceBackup >= 20 || (sourceRecords.length > 0 && daysSinceBackup >= 30),
        storageMode,
      };
    },

    async importFile(
      buffer: ArrayBuffer,
      fileName: string,
      backupPassword?: string
    ): Promise<ImportFileOutcome> {
      const lower = fileName.toLowerCase();
      if (lower.endsWith('.json') || lower.endsWith('.plbak')) {
        const text = new TextDecoder('utf-8').decode(new Uint8Array(buffer));
        if (isEncryptedBackup(text) && !backupPassword) {
          return { kind: 'needs_password', fileName, encryptedText: text };
        }
        const res = await restoreBackup(text, 'merge', backupPassword);
        return { kind: 'restored', ...res };
      }

      try {
        const parsed = await parseBillFile(buffer, fileName, parserRegistry);
        const batch = await commitParsedResult(parsed, fileName);
        return { kind: 'imported', batch };
      } catch (err) {
        if (err instanceof NeedsManualMappingError) {
          return {
            kind: 'needs_mapping',
            fileName,
            buffer,
            preview: previewGenericTable(buffer, fileName),
          };
        }
        throw err;
      }
    },

    async importMappedTable(
      buffer: ArrayBuffer,
      fileName: string,
      mapping: GenericColumnMapping
    ): Promise<ImportBatch> {
      const parsed = parseGenericTable(buffer, fileName, mapping);
      return commitParsedResult(parsed, fileName);
    },

    async undoBatch(batchId: string): Promise<void> {
      await activeDb.transaction(
        'rw',
        [activeDb.sourceRecords, activeDb.batches, activeDb.txOverrides],
        async () => {
          await activeDb.sourceRecords.where('batchId').equals(batchId).delete();
          await activeDb.batches.delete(batchId);

          const remainingFps = new Set(
            (await activeDb.sourceRecords.toCollection().primaryKeys()) as string[]
          );
          const allOvs = await activeDb.txOverrides.toArray();
          const deleteIds: string[] = [];
          const updatedOvs: TxOverride[] = [];
          for (const ov of allOvs) {
            if (!remainingFps.has(ov.id)) {
              deleteIds.push(ov.id);
              continue;
            }
            let changed = false;
            const copy = { ...ov };
            if (copy.manualMergeTargetId && !remainingFps.has(copy.manualMergeTargetId)) {
              delete copy.manualMergeTargetId;
              changed = true;
            }
            if (copy.manualOffsetTargetId && !remainingFps.has(copy.manualOffsetTargetId)) {
              delete copy.manualOffsetTargetId;
              changed = true;
            }
            if (changed) updatedOvs.push(copy);
          }
          if (deleteIds.length > 0) await activeDb.txOverrides.bulkDelete(deleteIds);
          if (updatedOvs.length > 0) await activeDb.txOverrides.bulkPut(updatedOvs);
        }
      );
      await applyReconcile();
    },

    async rerunReconcile(): Promise<{
      total: number;
      mergedPairsCount: number;
      refundLinkedCount: number;
      suspectPairs: SuspectPair[];
    }> {
      const res = await applyReconcile();
      return {
        total: res.transactions.length,
        mergedPairsCount: res.mergedPairsCount,
        refundLinkedCount: res.refundLinkedCount,
        suspectPairs: res.suspectPairs,
      };
    },

    async updateTransaction(
      txId: string,
      updates: {
        categoryId: string;
        categoryChanged?: boolean;
        resetManualCategory?: boolean;
        note?: string;
        isFixedLarge?: boolean;
        amortizeMonths?: number | null;
        userTags?: string[];
        reimbursable?: boolean;
        manualOffsetTargetId?: string | null;
        rememberRule?: boolean;
        ruleKeyword?: string;
      }
    ): Promise<void> {
      const tx = await activeDb.transactions.get(txId);
      if (!tx) return;

      const existingOv = (await activeDb.txOverrides.get(tx.primaryFingerprint)) ?? {
        id: tx.primaryFingerprint,
      };
      const didChangeCat = updates.categoryChanged ?? updates.categoryId !== tx.categoryId;

      const nextManualCategoryId = updates.resetManualCategory
        ? undefined
        : didChangeCat
          ? updates.categoryId
          : existingOv.manualCategoryId;

      const nextAmortize =
        updates.amortizeMonths === null
          ? undefined
          : updates.amortizeMonths !== undefined
            ? updates.amortizeMonths >= 2
              ? Math.round(updates.amortizeMonths)
              : undefined
            : existingOv.amortizeMonths;

      const nextUserTags =
        updates.userTags !== undefined
          ? normalizeTagList(updates.userTags)
          : existingOv.userTags;

      const nextReimbursable =
        updates.reimbursable !== undefined
          ? updates.reimbursable
          : existingOv.reimbursable;

      const nextOv: TxOverride = {
        ...existingOv,
        manualCategoryId: nextManualCategoryId,
        note: updates.note !== undefined ? updates.note : existingOv.note,
        isFixedLarge:
          updates.isFixedLarge !== undefined
            ? updates.isFixedLarge
            : existingOv.isFixedLarge,
        amortizeMonths: nextAmortize,
        userTags: nextUserTags && nextUserTags.length > 0 ? nextUserTags : undefined,
        reimbursable: nextReimbursable || undefined,
        manualOffsetTargetId:
          updates.manualOffsetTargetId === null
            ? undefined
            : updates.manualOffsetTargetId !== undefined
              ? updates.manualOffsetTargetId
              : existingOv.manualOffsetTargetId,
      };
      await activeDb.txOverrides.put(nextOv);

      if (
        updates.rememberRule &&
        !updates.resetManualCategory &&
        (updates.ruleKeyword ?? tx.merchant).trim()
      ) {
        const keyword = (updates.ruleKeyword ?? tx.merchant).trim();
        const effectiveDir: 'expense' | 'income' =
          tx.direction === 'income' ? 'income' : 'expense';

        const existingRule = await activeDb.rules
          .filter((r) => r.keyword.toLowerCase() === keyword.toLowerCase())
          .first();

        if (existingRule) {
          await activeDb.rules.update(existingRule.id, {
            categoryId: updates.categoryId,
            direction: effectiveDir,
            enabled: true,
          });
        } else {
          await activeDb.rules.put({
            id: makeId('rule'),
            keyword,
            matchType: 'contains',
            categoryId: updates.categoryId,
            direction: effectiveDir,
            priority: 100,
            enabled: true,
            createdAt: formatDateTime(new Date()),
          });
        }
      }

      if (
        updates.manualOffsetTargetId !== undefined ||
        updates.resetManualCategory ||
        updates.rememberRule
      ) {
        await applyReconcile();
        return;
      }

      const finalUserTags = nextUserTags ?? tx.userTags ?? [];
      const finalReimbursable = Boolean(nextReimbursable || finalUserTags.includes('待报销'));

      if (nextManualCategoryId) {
        await activeDb.transactions.update(txId, {
          categoryId: nextManualCategoryId,
          manualCategoryId: nextManualCategoryId,
          categoryOrigin: 'manual',
          note: nextOv.note ?? '',
          isFixedLarge: Boolean(nextOv.isFixedLarge),
          amortizeMonths: nextAmortize,
          userTags: finalUserTags,
          reimbursable: finalReimbursable,
        });
      } else {
        const allRules = await activeDb.rules.toArray();
        const res = classifyTransaction(
          {
            direction: tx.direction,
            merchant: tx.merchant,
            description: tx.description,
            amountCents: tx.amountCents,
            accountName: tx.accountName,
          },
          allRules
        );
        await activeDb.transactions.update(txId, {
          categoryId: res.categoryId,
          manualCategoryId: undefined,
          categoryOrigin: res.categoryOrigin,
          note: nextOv.note ?? '',
          isFixedLarge: Boolean(nextOv.isFixedLarge),
          amortizeMonths: nextAmortize,
          userTags: Array.from(
            new Set([...finalUserTags, ...(res.matchedRuleAutoTags ?? [])])
          ),
          reimbursable: finalReimbursable,
        });
      }
    },

    async batchAddTag(txIds: string[], rawTag: string): Promise<void> {
      const tag = rawTag.trim().replace(/^#/, '');
      if (!tag || txIds.length === 0) return;

      const txs = await activeDb.transactions.bulkGet(txIds);
      const ovIds: string[] = [];
      for (const tx of txs) {
        if (tx) ovIds.push(tx.primaryFingerprint);
      }
      const existingOvs = await activeDb.txOverrides.bulkGet(ovIds);
      const toPut: TxOverride[] = [];

      for (let i = 0; i < ovIds.length; i++) {
        const fp = ovIds[i];
        const prev = existingOvs[i] ?? { id: fp };
        const merged = Array.from(new Set([...(prev.userTags ?? []), tag]));
        toPut.push({
          ...prev,
          userTags: merged,
          reimbursable: tag === '待报销' ? true : prev.reimbursable,
        });
      }
      if (toPut.length > 0) {
        await activeDb.txOverrides.bulkPut(toPut);
        await applyReconcile();
      }
    },

    async markMerchantFixedLarge(
      merchant: string,
      isFixedLarge: boolean
    ): Promise<void> {
      const txs = await activeDb.transactions.toArray();
      const targets = txs.filter(
        (t) => t.direction === 'expense' && t.merchant === merchant
      );
      if (targets.length === 0) return;
      const ovs = await activeDb.txOverrides.bulkGet(
        targets.map((t) => t.primaryFingerprint)
      );
      const toPut: TxOverride[] = targets.map((t, idx) => ({
        ...(ovs[idx] ?? { id: t.primaryFingerprint }),
        isFixedLarge,
      }));
      await activeDb.txOverrides.bulkPut(toPut);
      await applyReconcile();
    },

    async batchCategorize(
      merchant: string,
      categoryId: string,
      direction: 'expense' | 'income'
    ): Promise<void> {
      const kw = merchant.trim();
      if (!kw) return;

      const existingRule = await activeDb.rules
        .filter((r) => r.keyword.toLowerCase() === kw.toLowerCase())
        .first();

      if (existingRule) {
        await activeDb.rules.update(existingRule.id, {
          categoryId,
          direction,
          enabled: true,
        });
      } else {
        await activeDb.rules.put({
          id: makeId('rule'),
          keyword: kw,
          matchType: 'contains',
          categoryId,
          direction,
          priority: 100,
          enabled: true,
          createdAt: formatDateTime(new Date()),
        });
      }

      await applyReconcile();
    },

    async mergeTransactions(keepTxId: string, absorbTxId: string): Promise<void> {
      if (keepTxId === absorbTxId) return;
      const [keepTx, absorbTx] = await Promise.all([
        activeDb.transactions.get(keepTxId),
        activeDb.transactions.get(absorbTxId),
      ]);

      const keepIsStandaloneBank =
        Boolean(keepTx) &&
        keepTx!.sources.length === 1 &&
        isBankSource(keepTx!.sources[0]);
      const absorbIsStandaloneBank =
        Boolean(absorbTx) &&
        absorbTx!.sources.length === 1 &&
        isBankSource(absorbTx!.sources[0]);

      const finalKeepId =
        keepIsStandaloneBank && !absorbIsStandaloneBank ? absorbTxId : keepTxId;
      const finalAbsorbId =
        keepIsStandaloneBank && !absorbIsStandaloneBank ? keepTxId : absorbTxId;

      const existing = (await activeDb.txOverrides.get(finalAbsorbId)) ?? {
        id: finalAbsorbId,
      };
      await activeDb.txOverrides.put({ ...existing, manualMergeTargetId: finalKeepId });
      await applyReconcile();
    },

    async unmergeTransaction(txId: string): Promise<void> {
      const tx = await activeDb.transactions.get(txId);
      if (!tx) return;
      const fpSet = new Set([txId, ...tx.sourceFingerprints]);
      const allOvs = await activeDb.txOverrides.toArray();
      const modified: TxOverride[] = [];
      for (const ov of allOvs) {
        if (
          ov.manualMergeTargetId &&
          (fpSet.has(ov.manualMergeTargetId) || fpSet.has(ov.id))
        ) {
          const copy = { ...ov };
          delete copy.manualMergeTargetId;
          modified.push(copy);
        }
      }
      if (modified.length > 0) {
        await activeDb.txOverrides.bulkPut(modified);
        await applyReconcile();
      }
    },

    async dismissSuspect(pairId: string, walletTxId: string): Promise<void> {
      const existing = (await activeDb.txOverrides.get(walletTxId)) ?? {
        id: walletTxId,
      };
      const keys = new Set(existing.dismissedSuspectKeys ?? []);
      keys.add(pairId);
      await activeDb.txOverrides.put({
        ...existing,
        dismissedSuspectKeys: Array.from(keys),
      });
      await applyReconcile();
    },

    async addManualEntry(input: {
      datetime: string;
      direction: Direction;
      amountCents: number;
      accountName: string;
      merchant: string;
      description: string;
      categoryId: string;
      note?: string;
    }): Promise<void> {
      const fingerprint = makeId('manual');
      const dateOnly = input.datetime.slice(0, 10);
      const signedCents =
        input.direction === 'expense'
          ? -Math.abs(input.amountCents)
          : input.direction === 'transfer'
            ? 0
            : Math.abs(input.amountCents);

      const src: SourceRecord = {
        fingerprint,
        source: 'manual',
        batchId: 'manual_entries',
        datetime: input.datetime,
        dateOnly,
        direction: input.direction,
        amountCents: Math.abs(input.amountCents),
        signedCents,
        accountName: input.accountName || '现金',
        counterparty: input.merchant.trim() || '手动记账',
        description: input.description.trim(),
        rawSummary: `${input.merchant} | ${input.description}`,
      };

      await activeDb.sourceRecords.put(src);
      await activeDb.txOverrides.put({
        id: fingerprint,
        manualCategoryId: input.categoryId,
        note: input.note?.trim() ?? '',
      });
      await bumpChangesSinceBackup(1);
      await applyReconcile();
    },

    async deleteManualEntry(txId: string): Promise<void> {
      const src = await activeDb.sourceRecords.get(txId);
      if (!src || src.source !== 'manual') return;
      await activeDb.transaction(
        'rw',
        [activeDb.sourceRecords, activeDb.txOverrides],
        async () => {
          await activeDb.sourceRecords.delete(txId);
          await activeDb.txOverrides.delete(txId);
        }
      );
      await bumpChangesSinceBackup(1);
      await applyReconcile();
    },

    async saveCustomCategory(cat: CategoryDef): Promise<void> {
      const entry = await activeDb.appMeta.get('customCategories');
      const list = parseJsonMeta<CategoryDef[]>(entry, []);
      const idx = list.findIndex((c) => c.id === cat.id);
      const cleanCat: CategoryDef = { ...cat, isCustom: true };
      const next =
        idx >= 0 ? list.map((c, i) => (i === idx ? cleanCat : c)) : [...list, cleanCat];
      await activeDb.appMeta.put({
        key: 'customCategories',
        value: JSON.stringify(next),
      });
    },

    async deleteCustomCategory(categoryId: string): Promise<void> {
      const entry = await activeDb.appMeta.get('customCategories');
      const list = parseJsonMeta<CategoryDef[]>(entry, []);
      const next = list.filter((c) => c.id !== categoryId);
      await activeDb.appMeta.put({
        key: 'customCategories',
        value: JSON.stringify(next),
      });
      // Fallback any overrides/rules referencing deleted custom category
      const fallbackCat =
        list.find((c) => c.id === categoryId)?.direction === 'income'
          ? 'other_income'
          : 'other_expense';
      const [ovs, rules] = await Promise.all([
        activeDb.txOverrides.toArray(),
        activeDb.rules.toArray(),
      ]);
      const ovUpdates = ovs
        .filter((o) => o.manualCategoryId === categoryId)
        .map((o) => ({ ...o, manualCategoryId: fallbackCat }));
      const ruleUpdates = rules
        .filter((r) => r.categoryId === categoryId)
        .map((r) => ({ ...r, categoryId: fallbackCat }));
      if (ovUpdates.length > 0) await activeDb.txOverrides.bulkPut(ovUpdates);
      if (ruleUpdates.length > 0) await activeDb.rules.bulkPut(ruleUpdates);
      await applyReconcile();
    },

    async saveRule(rule: CategoryRule): Promise<void> {
      await activeDb.rules.put(rule);
      await applyReconcile();
    },

    async deleteRule(ruleId: string): Promise<void> {
      await activeDb.rules.delete(ruleId);
      await applyReconcile();
    },

    async saveBudget(settings: BudgetSettings): Promise<void> {
      await activeDb.appMeta.put({
        key: 'budgetSettings',
        value: JSON.stringify(settings),
      });
    },

    async saveThemeMode(mode: ThemeMode): Promise<void> {
      await activeDb.appMeta.put({ key: 'themeMode', value: mode });
      try {
        localStorage?.setItem('pl_theme', mode);
      } catch {
        // Ignore in non-DOM test runtimes
      }
    },

    async saveSecuritySettings(settings: SecuritySettings): Promise<void> {
      await activeDb.appMeta.put({
        key: 'securitySettings',
        value: JSON.stringify(settings),
      });
    },

    async exportBackupJson(password?: string): Promise<string> {
      const [sourceRecords, transactions, rules, batches, txOverrides, appMeta] =
        await Promise.all([
          activeDb.sourceRecords.toArray(),
          activeDb.transactions.toArray(),
          activeDb.rules.toArray(),
          activeDb.batches.toArray(),
          activeDb.txOverrides.toArray(),
          activeDb.appMeta.toArray(),
        ]);

      const payload: LedgerBackupPayload = {
        schemaVersion: 2,
        app: 'PocketLedger',
        exportedAt: new Date().toISOString(),
        sourceRecords,
        transactions,
        rules,
        batches,
        txOverrides,
        appMeta,
      };
      const plainJson = JSON.stringify(payload, null, 2);
      return password && password.trim()
        ? encryptBackupPayload(plainJson, password.trim())
        : plainJson;
    },

    restoreBackup,

    async markBackupCompleted(): Promise<void> {
      await activeDb.appMeta.bulkPut([
        { key: 'lastBackupAt', value: new Date().toISOString() },
        { key: 'changesSinceBackup', value: '0' },
      ]);
    },

    async clearAll(): Promise<void> {
      await activeDb.transaction(
        'rw',
        [
          activeDb.sourceRecords,
          activeDb.transactions,
          activeDb.rules,
          activeDb.batches,
          activeDb.txOverrides,
          activeDb.appMeta,
        ],
        async () => {
          await Promise.all([
            activeDb.sourceRecords.clear(),
            activeDb.transactions.clear(),
            activeDb.rules.clear(),
            activeDb.batches.clear(),
            activeDb.txOverrides.clear(),
            activeDb.appMeta.clear(),
          ]);
        }
      );
    },
  };

  return Object.fromEntries(
    Object.entries(rawStore).map(([key, fn]) => [
      key,
      async (...args: unknown[]) => {
        await ensureDb();
        return (fn as (...a: unknown[]) => unknown)(...args);
      },
    ])
  ) as typeof rawStore;
}

export type LedgerStore = ReturnType<typeof createLedgerStore>;
export const ledgerStore = createLedgerStore();
