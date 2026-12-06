import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppLockGate } from './components/AppLockGate';
import { BatchCategorizeModal } from './components/BatchCategorizeModal';
import { BottomNav, type AppTab } from './components/BottomNav';
import {
  ImportView,
  type PendingEncryptedBackup,
  type PendingMapping,
} from './components/ImportView';
import { LedgerView } from './components/LedgerView';
import { ManualEntryModal } from './components/ManualEntryModal';
import { SettingsView } from './components/SettingsView';
import { StatsView } from './components/StatsView';
import { TransactionSheet } from './components/TransactionSheet';
import {
  computePeriodSummary,
  computeReimbursementSummary,
  computeTagSummaries,
  groupFallbackMerchants,
} from './core/analytics';
import { CATEGORIES } from './core/categories';
import { saveAndShareFile } from './core/fileExport';
import {
  DEFAULT_SECURITY_SETTINGS,
  ledgerStore,
  type LedgerSnapshot,
} from './core/ledgerStore';
import { formatDateTime } from './core/money';
import type { SuspectPair, Transaction } from './core/types';

interface NativeBridge {
  consumePendingFile?: () => string | null;
  consumePendingShortcut?: () => string | null;
  setPrivacyScreen?: (enabled: boolean) => void;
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
  customCategories: [],
  allCategories: CATEGORIES,
  allUserTags: [],
  themeMode: 'system',
  securitySettings: DEFAULT_SECURITY_SETTINGS,
  availableMonths: [],
  existingAccounts: [],
  shouldRemindBackup: false,
  storageMode: 'persistent',
};

export function App() {
  const [tab, setTab] = useState<AppTab>('ledger');
  const [snapshot, setSnapshot] = useState<LedgerSnapshot>(EMPTY_SNAPSHOT);
  const [unlockedSession, setUnlockedSession] = useState(false);
  const [backupReminderDismissed, setBackupReminderDismissed] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [showBatchCategorize, setShowBatchCategorize] = useState(false);
  const [ledgerTagJump, setLedgerTagJump] = useState<{ tag: string; seq: number } | null>(null);
  const [ledgerSuspectJump, setLedgerSuspectJump] = useState(0);
  const [statsSubTabJump, setStatsSubTabJump] = useState<{
    tab: 'overview' | 'projects' | 'recurring';
    seq: number;
  } | null>(null);
  const [isDarkResolved, setIsDarkResolved] = useState(false);
  const [externalPendingMapping, setExternalPendingMapping] =
    useState<PendingMapping | null>(null);
  const [externalPendingBackup, setExternalPendingBackup] =
    useState<PendingEncryptedBackup | null>(null);
  const [externalNotice, setExternalNotice] = useState<{
    fileName: string;
    ok: boolean;
    message: string;
  } | null>(null);

  const reload = useCallback(async () => {
    setSnapshot(await ledgerStore.getSnapshot());
  }, []);

  // Sync Dark Mode onto <html>
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark =
        snapshot.themeMode === 'dark' ||
        (snapshot.themeMode === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
      setIsDarkResolved(dark);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [snapshot.themeMode]);

  // Sync Android FLAG_SECURE privacy screen setting
  useEffect(() => {
    const bridge = (window as { PocketLedgerNative?: NativeBridge }).PocketLedgerNative;
    bridge?.setPrivacyScreen?.(snapshot.securitySettings.hideInRecents);
  }, [snapshot.securitySettings.hideInRecents]);

  const checkPendingShortcut = useCallback(() => {
    const bridge = (window as { PocketLedgerNative?: NativeBridge }).PocketLedgerNative;
    const action = bridge?.consumePendingShortcut?.();
    if (action === 'quick_add') {
      setTab('ledger');
      setShowManual(true);
    } else if (action === 'import') {
      setTab('import');
    }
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
      } else if (outcome.kind === 'needs_password') {
        setExternalPendingBackup({
          fileName: outcome.fileName,
          encryptedText: outcome.encryptedText,
        });
        setExternalNotice({
          fileName,
          ok: true,
          message: '检测到加密备份文件，请输入口令恢复',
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
    void reload().then(() => {
      checkPendingShortcut();
      void checkPendingExternalFile();
    });
    const fileHandler = () => {
      void checkPendingExternalFile();
    };
    const shortcutHandler = () => {
      checkPendingShortcut();
    };
    window.addEventListener('pocketledger-external-file', fileHandler);
    window.addEventListener('pocketledger-shortcut', shortcutHandler);
    return () => {
      window.removeEventListener('pocketledger-external-file', fileHandler);
      window.removeEventListener('pocketledger-shortcut', shortcutHandler);
    };
  }, [reload, checkPendingExternalFile, checkPendingShortcut]);

  const fallbackMerchantCount = useMemo(
    () => groupFallbackMerchants(snapshot.transactions).length,
    [snapshot.transactions]
  );
  const hasFallbackMerchants = fallbackMerchantCount > 0;

  const sidebarSummary = useMemo(
    () =>
      computePeriodSummary(snapshot.transactions, {
        month: selectedMonth,
        customCategories: snapshot.allCategories,
      }),
    [snapshot.transactions, selectedMonth, snapshot.allCategories]
  );

  const reimbursementSummary = useMemo(
    () => computeReimbursementSummary(snapshot.transactions),
    [snapshot.transactions]
  );

  const tagSummaries = useMemo(
    () => computeTagSummaries(snapshot.transactions),
    [snapshot.transactions]
  );

  const handleQuickBackup = useCallback(async () => {
    const json = await ledgerStore.exportBackupJson();
    const stamp = formatDateTime(new Date()).slice(0, 10);
    await saveAndShareFile(`简账备份_${stamp}.json`, json, 'application/json');
    await ledgerStore.markBackupCompleted();
    await reload();
  }, [reload]);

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

  if (snapshot.securitySettings.lockEnabled && !unlockedSession) {
    return (
      <AppLockGate
        securitySettings={snapshot.securitySettings}
        onUnlocked={() => setUnlockedSession(true)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f7fa] text-slate-900 md:flex">
      <BottomNav
        activeTab={tab}
        onChange={setTab}
        onQuickAdd={() => setShowManual(true)}
        hasImportAlert={snapshot.suspectPairs.length > 0}
        hasLedgerAlert={hasFallbackMerchants}
        selectedMonth={selectedMonth}
        availableMonths={snapshot.availableMonths}
        onSelectMonth={setSelectedMonth}
        periodNetExpenseCents={sidebarSummary.netExpense}
        periodIncomeCents={sidebarSummary.income}
        periodSurplusCents={sidebarSummary.surplus}
        monthlyBudgetCents={snapshot.budgetSettings.monthlyBudgetCents}
        totalTxCount={snapshot.transactions.length}
        suspectCount={snapshot.suspectPairs.length}
        fallbackMerchantCount={fallbackMerchantCount}
        pendingReimbursementCents={reimbursementSummary.pendingCents}
        topTags={tagSummaries}
        isDarkResolved={isDarkResolved}
        lockEnabled={snapshot.securitySettings.lockEnabled}
        onOpenSuspects={() => {
          setTab('ledger');
          setLedgerSuspectJump((n) => n + 1);
        }}
        onOpenBatchCategorize={() => setShowBatchCategorize(true)}
        onOpenReimbursements={() => {
          setTab('stats');
          setStatsSubTabJump((prev) => ({ tab: 'projects', seq: (prev?.seq ?? 0) + 1 }));
        }}
        onOpenBudget={() => {
          setTab('stats');
          setStatsSubTabJump((prev) => ({ tab: 'overview', seq: (prev?.seq ?? 0) + 1 }));
        }}
        onSelectTag={(tag) => {
          setTab('ledger');
          setLedgerTagJump((prev) => ({ tag, seq: (prev?.seq ?? 0) + 1 }));
        }}
        onToggleTheme={async () => {
          await ledgerStore.saveThemeMode(isDarkResolved ? 'light' : 'dark');
          await reload();
        }}
        onQuickBackup={handleQuickBackup}
        onLockNow={() => setUnlockedSession(false)}
      />

      <main className="flex-1 min-w-0 max-w-lg md:max-w-4xl w-full mx-auto relative md:px-6 md:py-5">
        {snapshot.storageMode === 'ephemeral_file' && (
          <div className="mx-4 mt-3 md:mx-0 md:mt-0 md:mb-3 rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-900">
            <span>当前为单文件临时模式，关闭页面前请导出备份。</span>
            <button
              type="button"
              onClick={handleQuickBackup}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-600 text-white font-medium"
            >
              导出备份
            </button>
          </div>
        )}
      {tab === 'ledger' && (
        <LedgerView
          transactions={snapshot.transactions}
          allCategories={snapshot.allCategories}
          allUserTags={snapshot.allUserTags}
          selectedMonth={selectedMonth}
          availableMonths={snapshot.availableMonths}
          suspectPairs={snapshot.suspectPairs}
          showBackupReminder={snapshot.shouldRemindBackup && !backupReminderDismissed}
          externalTagJump={ledgerTagJump}
          externalOpenSuspect={ledgerSuspectJump}
          onSelectMonth={setSelectedMonth}
          onSelectTx={setEditingTx}
          onOpenManual={() => setShowManual(true)}
          onOpenImport={() => setTab('import')}
          onOpenBatchCategorize={() => setShowBatchCategorize(true)}
          onBatchAddTag={async (txIds, tag) => {
            await ledgerStore.batchAddTag(txIds, tag);
            await reload();
          }}
          onMergeSuspect={handleMergeSuspect}
          onDismissSuspect={handleDismissSuspect}
          onQuickBackup={handleQuickBackup}
          onDismissBackupReminder={() => setBackupReminderDismissed(true)}
        />
      )}

      {tab === 'import' && (
        <ImportView
          batches={snapshot.batches}
          suspectPairs={snapshot.suspectPairs}
          externalNotice={externalNotice}
          externalPendingMapping={externalPendingMapping}
          externalPendingBackup={externalPendingBackup}
          onClearExternalPendingMapping={() => setExternalPendingMapping(null)}
          onClearExternalPendingBackup={() => setExternalPendingBackup(null)}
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
          allCategories={snapshot.allCategories}
          selectedMonth={selectedMonth}
          availableMonths={snapshot.availableMonths}
          externalSubTab={statsSubTabJump}
          onSelectMonth={setSelectedMonth}
          onSelectTx={setEditingTx}
          onSaveBudgetSettings={async (next) => {
            await ledgerStore.saveBudget(next);
            await reload();
          }}
          onMarkMerchantFixedLarge={async (merchant, isFixedLarge) => {
            await ledgerStore.markMerchantFixedLarge(merchant, isFixedLarge);
            await reload();
          }}
        />
      )}

      {tab === 'settings' && (
        <SettingsView
          rules={snapshot.rules}
          transactions={snapshot.transactions}
          sourceCount={snapshot.sourceRecords.length}
          customCategories={snapshot.customCategories}
          allCategories={snapshot.allCategories}
          themeMode={snapshot.themeMode}
          securitySettings={snapshot.securitySettings}
          onDataChanged={reload}
        />
      )}

      {editingTx && (
        <TransactionSheet
          tx={editingTx}
          allTransactions={snapshot.transactions}
          allCategories={snapshot.allCategories}
          existingUserTags={snapshot.allUserTags}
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
          allCategories={snapshot.allCategories}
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
          allCategories={snapshot.allCategories}
          onClose={() => setShowBatchCategorize(false)}
          onApplyMerchant={async (merchant, categoryId, direction) => {
            await ledgerStore.batchCategorize(merchant, categoryId, direction);
            await reload();
          }}
        />
      )}
      </main>
    </div>
  );
}

export default App;
