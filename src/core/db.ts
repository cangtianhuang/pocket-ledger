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

function createMemoryTable<T extends object>(keyField: keyof T) {
  const map = new Map<string, T>();
  return {
    async get(key: string): Promise<T | undefined> {
      return map.get(key);
    },
    async put(item: T): Promise<string> {
      const k = String(item[keyField]);
      map.set(k, item);
      return k;
    },
    async update(key: string, patch: Partial<T>): Promise<number> {
      const prev = map.get(key);
      if (!prev) return 0;
      map.set(key, { ...prev, ...patch });
      return 1;
    },
    async delete(key: string): Promise<void> {
      map.delete(key);
    },
    async clear(): Promise<void> {
      map.clear();
    },
    async toArray(): Promise<T[]> {
      return Array.from(map.values());
    },
    async bulkGet(keys: string[]): Promise<(T | undefined)[]> {
      return keys.map((k) => map.get(k));
    },
    async bulkPut(items: T[]): Promise<string> {
      let lastKey = '';
      for (const item of items) {
        lastKey = String(item[keyField]);
        map.set(lastKey, item);
      }
      return lastKey;
    },
    async bulkDelete(keys: string[]): Promise<void> {
      for (const k of keys) map.delete(k);
    },
    toCollection() {
      return {
        primaryKeys: async (): Promise<string[]> => Array.from(map.keys()),
      };
    },
    where(field: keyof T) {
      return {
        equals(val: unknown) {
          return {
            delete: async (): Promise<number> => {
              let count = 0;
              for (const [k, v] of map.entries()) {
                if (v[field] === val) {
                  map.delete(k);
                  count++;
                }
              }
              return count;
            },
          };
        },
      };
    },
    filter(predicate: (item: T) => boolean) {
      return {
        first: async (): Promise<T | undefined> => {
          for (const v of map.values()) {
            if (predicate(v)) return v;
          }
          return undefined;
        },
      };
    },
  };
}

/**
 * In-memory fallback compatible with the Dexie table subset used by `ledgerStore`,
 * activated automatically when IndexedDB is unavailable (e.g. strict `file://` origins).
 */
export function createInMemoryDb(): PocketLedgerDB {
  const memDb = {
    sourceRecords: createMemoryTable<SourceRecord>('fingerprint'),
    transactions: createMemoryTable<Transaction>('id'),
    rules: createMemoryTable<CategoryRule>('id'),
    batches: createMemoryTable<ImportBatch>('id'),
    txOverrides: createMemoryTable<TxOverride>('id'),
    appMeta: createMemoryTable<AppMetaEntry>('key'),
    async open() {
      return memDb;
    },
    async transaction<T>(_mode: string, _tables: unknown, fn: () => Promise<T>): Promise<T> {
      return fn();
    },
  };
  return memDb as unknown as PocketLedgerDB;
}
