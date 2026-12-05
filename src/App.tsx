import { useCallback, useEffect, useMemo, useState } from 'react';
import { BatchCategorizeModal } from './components/BatchCategorizeModal';
import { BottomNav, type AppTab } from './components/BottomNav';
import { ImportView, type PendingMapping } from './components/ImportView';
import { LedgerView } from './components/LedgerView';
import { ManualEntryModal } from './components/ManualEntryModal';
import { SettingsView } from './components/SettingsView';
import { StatsView } from './components/StatsView';
import { TransactionSheet } from './components/TransactionSheet';
import { groupFallbackMerchants } from './core/analytics';
import { saveAndShareFile } from './core/fileExport';
import { ledgerStore, type LedgerSnapshot } from './core/ledgerStore';
import { formatDateTime } from './core/money';
import type { SuspectPair, Transaction } from './core/types';

interface NativeBridge {
  consumePendingFile?: () => string | null;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

const EMPTY_SNAPSHOT: LedgerSnapshot = {
  transactions: [],
  sourceRecords: [],
  rules: [],
  batches: [],
  suspectPairs: [],
  budgetSettings: { monthlyBudgetCents: 0, categoryBudgets: {} },
  availableMonths: [],
  existingAccounts: [],
  shouldRemindBackup: false,
};

export function App() {
  const [tab, setTab] = useState<AppTab>('ledger');
  const [snapshot, setSnapshot] = useState<LedgerSnapshot>(EMPTY_SNAPSHOT);
  const [backupReminderDismissed, setBackupReminderDismissed] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [showBatchCategorize, setShowBatchCategorize] = useState(false);
  const [externalPendingMapping, setExternalPendingMapping] =
    useState<PendingMapping | null>(null);
  const [externalNotice, setExternalNotice] = useState<{
    fileName: string;
    ok: boolean;
    message: string;
  } | null>(null);

  const reload = useCallback(async () => {
    setSnapshot(await ledgerStore.getSnapshot());
  }, []);

  const checkPendingExternalFile = useCallback(async () => {
    const bridge = (window as { PocketLedgerNative?: NativeBridge }).PocketLedgerNative;
    const rawJson = bridge?.consumePendingFile?.();
    if (!rawJson) return;

    let fileName = '外部分享文件';
    try {
      const payload = JSON.parse(rawJson) as {
        fileName?: string;
        base64?: string;
        error?: string;
      };
      if (payload.fileName) fileName = payload.fileName;
      if (payload.error) {
        setExternalNotice({ fileName, ok: false, message: payload.error });
        setTab('import');
        return;
      }
      if (!payload.base64) return;

      const outcome = await ledgerStore.importFile(
        base64ToArrayBuffer(payload.base64),
        fileName
      );
      if (outcome.kind === 'restored') {
        setExternalNotice({
          fileName,
          ok: true,
          message: `已从分享备份恢复 ${outcome.records} 条记录与 ${outcome.rules} 条规则`,
        });
      } else if (outcome.kind === 'imported') {
        setExternalNotice({
          fileName,
          ok: true,
          message: `外部打开导入成功：新增 ${outcome.batch.addedCount} 笔，自动去重 ${outcome.batch.duplicateCount} 笔`,
        });
      } else {
        setExternalPendingMapping({
          fileName: outcome.fileName,
          buffer: outcome.buffer,
          preview: outcome.preview,
        });
        setExternalNotice({
          fileName,
          ok: true,
          message: '已打开通用表格列映射向导，请确认列名后导入',
        });
      }
      setTab('import');
      await reload();
    } catch (e) {
      setExternalNotice({
        fileName,
        ok: false,
        message: e instanceof Error ? e.message : String(e),
      });
      setTab('import');
    }
  }, [reload]);

  useEffect(() => {
    void reload().then(() => checkPendingExternalFile());
    const handler = () => {
      void checkPendingExternalFile();
    };
    window.addEventListener('pocketledger-external-file', handler);
    return () => window.removeEventListener('pocketledger-external-file', handler);
  }, [reload, checkPendingExternalFile]);

  const hasFallbackMerchants = useMemo(
    () => groupFallbackMerchants(snapshot.transactions).length > 0,
    [snapshot.transactions]
  );

  useEffect(() => {
    if (
      selectedMonth !== 'ALL' &&
      !snapshot.availableMonths.includes(selectedMonth)
    ) {
      setSelectedMonth(snapshot.availableMonths[0] ?? 'ALL');
    }
  }, [snapshot.availableMonths, selectedMonth]);

  const handleMergeSuspect = async (pair: SuspectPair) => {
    await ledgerStore.mergeTransactions(pair.walletTxId, pair.cmbFingerprint);
    await reload();
  };

  const handleDismissSuspect = async (pair: SuspectPair) => {
    await ledgerStore.dismissSuspect(pair.id, pair.walletTxId);
    await reload();
  };

  return (
    <div className="min-h-screen bg-[#f5f7fa] text-slate-900 max-w-lg mx-auto relative">
      {tab === 'ledger' && (
        <LedgerView
          transactions={snapshot.transactions}
          selectedMonth={selectedMonth}
          availableMonths={snapshot.availableMonths}
          suspectPairs={snapshot.suspectPairs}
          showBackupReminder={snapshot.shouldRemindBackup && !backupReminderDismissed}
          onSelectMonth={setSelectedMonth}
          onSelectTx={setEditingTx}
          onOpenManual={() => setShowManual(true)}
          onOpenImport={() => setTab('import')}
          onOpenBatchCategorize={() => setShowBatchCategorize(true)}
          onMergeSuspect={handleMergeSuspect}
          onDismissSuspect={handleDismissSuspect}
          onQuickBackup={async () => {
            const json = await ledgerStore.exportBackupJson();
            const stamp = formatDateTime(new Date()).slice(0, 10);
            await saveAndShareFile(`简账备份_${stamp}.json`, json, 'application/json');
            await ledgerStore.markBackupCompleted();
            await reload();
          }}
          onDismissBackupReminder={() => setBackupReminderDismissed(true)}
        />
      )}

      {tab === 'import' && (
        <ImportView
          batches={snapshot.batches}
          suspectPairs={snapshot.suspectPairs}
          externalNotice={externalNotice}
          externalPendingMapping={externalPendingMapping}
          onClearExternalPendingMapping={() => setExternalPendingMapping(null)}
          onDataChanged={reload}
          onMergeSuspect={handleMergeSuspect}
          onDismissSuspect={handleDismissSuspect}
        />
      )}

      {tab === 'stats' && (
        <StatsView
          transactions={snapshot.transactions}
          sourceRecords={snapshot.sourceRecords}
          budgetSettings={snapshot.budgetSettings}
          selectedMonth={selectedMonth}
          availableMonths={snapshot.availableMonths}
          onSelectMonth={setSelectedMonth}
          onSelectTx={setEditingTx}
          onSaveBudgetSettings={async (next) => {
            await ledgerStore.saveBudget(next);
            await reload();
          }}
        />
      )}

      {tab === 'settings' && (
        <SettingsView
          rules={snapshot.rules}
          transactions={snapshot.transactions}
          sourceCount={snapshot.sourceRecords.length}
          onDataChanged={reload}
        />
      )}

      <BottomNav
        activeTab={tab}
        onChange={setTab}
        onQuickAdd={() => setShowManual(true)}
        hasImportAlert={snapshot.suspectPairs.length > 0}
        hasLedgerAlert={hasFallbackMerchants}
      />

      {editingTx && (
        <TransactionSheet
          tx={editingTx}
          allTransactions={snapshot.transactions}
          onClose={() => setEditingTx(null)}
          onSave={async (updates) => {
            await ledgerStore.updateTransaction(editingTx.id, updates);
            await reload();
          }}
          onManualMerge={async (keepId, absorbId) => {
            await ledgerStore.mergeTransactions(keepId, absorbId);
            await reload();
          }}
          onUnmerge={async (txId) => {
            await ledgerStore.unmergeTransaction(txId);
            await reload();
          }}
          onDeleteManual={async (txId) => {
            await ledgerStore.deleteManualEntry(txId);
            await reload();
          }}
        />
      )}

      {showManual && (
        <ManualEntryModal
          existingAccounts={snapshot.existingAccounts}
          onClose={() => setShowManual(false)}
          onSubmit={async (input) => {
            await ledgerStore.addManualEntry(input);
            await reload();
          }}
        />
      )}

      {showBatchCategorize && (
        <BatchCategorizeModal
          transactions={snapshot.transactions}
          onClose={() => setShowBatchCategorize(false)}
          onApplyMerchant={async (merchant, categoryId, direction) => {
            await ledgerStore.batchCategorize(merchant, categoryId, direction);
            await reload();
          }}
        />
      )}
    </div>
  );
}

export default App;
