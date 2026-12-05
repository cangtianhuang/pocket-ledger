import Dexie, { type Table } from 'dexie';
import type {
  AppMetaEntry,
  CategoryRule,
  ImportBatch,
  SourceRecord,
  Transaction,
  TxOverride,
} from './types';

export class PocketLedgerDB extends Dexie {
  sourceRecords!: Table<SourceRecord, string>;
  transactions!: Table<Transaction, string>;
  rules!: Table<CategoryRule, string>;
  batches!: Table<ImportBatch, string>;
  txOverrides!: Table<TxOverride, string>;
  appMeta!: Table<AppMetaEntry, string>;

  constructor(name = 'pocket-ledger-db') {
    super(name);
    this.version(1).stores({
      sourceRecords: 'fingerprint, source, batchId, dateOnly, bankKey, direction',
      transactions: 'id, dateOnly, datetime, direction, categoryId, accountName, *sources, *batchIds',
      rules: 'id, priority, categoryId, enabled',
      batches: 'id, importedAt, source',
    });
    this.version(2).stores({
      sourceRecords: 'fingerprint, source, batchId, dateOnly, bankKey, direction',
      transactions: 'id, dateOnly, datetime, direction, categoryId, accountName, *sources, *batchIds',
      rules: 'id, priority, categoryId, enabled',
      batches: 'id, importedAt, source',
      txOverrides: 'id',
      appMeta: 'key',
    });
  }
}

export const db = new PocketLedgerDB();
