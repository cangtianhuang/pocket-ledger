import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  History,
  Lock,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ledgerStore } from '../core/ledgerStore';
import { formatCents } from '../core/money';
import type {
  GenericColumnMapping,
  ImportBatch,
  SuspectPair,
  TablePreview,
} from '../core/types';
import { getSourceMeta } from './uiHelpers';

export interface PendingMapping {
  fileName: string;
  buffer: ArrayBuffer;
  preview: TablePreview;
}

export interface PendingEncryptedBackup {
  fileName: string;
  encryptedText: string;
}

const NEW_SOURCE_ISSUE_URL = (() => {
  const params = new URLSearchParams({
    title: '[账单适配] 希望支持 <平台/银行名称> 账单导入',
    body: [
      '### 1. 平台 / 银行名称',
      '例如：拼多多 / 工商银行 / 交通银行 / 抖音商城',
      '',
      '### 2. 账单文件格式',
      '- `.csv` / `.xlsx` / `.pdf`',
      '',
      '### 3. 脱敏表头或字段示例',
      '⚠️ **注意隐私安全：请切勿上传包含真实姓名、卡号、交易对手或个人金额的原始账单文件！**',
      '仅需粘贴第 1~2 行表头列名及一行造假的示例数据，例如：',
      '```csv',
      '交易时间,交易类型,对方名称,金额,状态',
      '2026-12-01 12:00:00,支出,示例商户,-28.50,成功',
      '```',
    ].join('\n'),
  });
  return `https://github.com/cangtianhuang/pocket-ledger/issues/new?${params.toString()}`;
})();

export function ImportView({
  batches,
  suspectPairs,
  externalNotice,
  externalPendingMapping,
  externalPendingBackup,
  onClearExternalPendingMapping,
  onClearExternalPendingBackup,
  onDataChanged,
  onMergeSuspect,
  onDismissSuspect,
}: {
  batches: ImportBatch[];
  suspectPairs: SuspectPair[];
  externalNotice: { fileName: string; ok: boolean; message: string } | null;
  externalPendingMapping?: PendingMapping | null;
  externalPendingBackup?: PendingEncryptedBackup | null;
  onClearExternalPendingMapping?: () => void;
  onClearExternalPendingBackup?: () => void;
  onDataChanged: () => Promise<void>;
  onMergeSuspect: (pair: SuspectPair) => Promise<void>;
  onDismissSuspect: (pair: SuspectPair) => Promise<void>;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [confirmUndoId, setConfirmUndoId] = useState<string | null>(null);
  const [statusLog, setStatusLog] = useState<
    { fileName: string; ok: boolean; message: string }[]
  >([]);
  const [pendingMapping, setPendingMapping] = useState<PendingMapping | null>(null);
  const [mappingForm, setMappingForm] = useState<GenericColumnMapping | null>(null);
  const [pendingBackup, setPendingBackup] = useState<PendingEncryptedBackup | null>(null);
  const [backupPwd, setBackupPwd] = useState('');
  const [backupPwdError, setBackupPwdError] = useState('');

  useEffect(() => {
    if (externalPendingMapping) {
      setPendingMapping(externalPendingMapping);
      setMappingForm(externalPendingMapping.preview.suggestedMapping);
    }
  }, [externalPendingMapping]);

  useEffect(() => {
    if (externalPendingBackup) {
      setPendingBackup(externalPendingBackup);
      setBackupPwd('');
      setBackupPwdError('');
    }
  }, [externalPendingBackup]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setImporting(true);
    const logs: { fileName: string; ok: boolean; message: string }[] = [];

    try {
      const files = Array.from(fileList);
      for (const file of files) {
        try {
          const buffer = await file.arrayBuffer();
          const outcome = await ledgerStore.importFile(buffer, file.name);
          if (outcome.kind === 'restored') {
            logs.push({
              fileName: file.name,
              ok: true,
              message: `从备份合并恢复 ${outcome.records} 条记录与 ${outcome.rules} 条规则`,
            });
          } else if (outcome.kind === 'needs_password') {
            setPendingBackup({
              fileName: outcome.fileName,
              encryptedText: outcome.encryptedText,
            });
            setBackupPwd('');
            setBackupPwdError('');
            logs.push({
              fileName: file.name,
              ok: true,
              message: '检测到加密备份文件，请在弹窗输入口令完成解密恢复',
            });
          } else if (outcome.kind === 'imported') {
            const batch = outcome.batch;
            logs.push({
              fileName: file.name,
              ok: true,
              message: `新增 ${batch.addedCount} 笔，自动去重 ${batch.duplicateCount} 笔${
                batch.skippedZeroOrInvalid > 0
                  ? `，跳过 ${batch.skippedZeroOrInvalid} 笔无效/0元记录`
                  : ''
              }（累计合并 ${batch.mergedPairsCount} 对，冲销 ${batch.refundLinkedCount} 笔）`,
            });
          } else {
            setPendingMapping({
              fileName: outcome.fileName,
              buffer: outcome.buffer,
              preview: outcome.preview,
            });
            setMappingForm(outcome.preview.suggestedMapping);
            logs.push({
              fileName: file.name,
              ok: true,
              message: '已打开通用表格列映射向导，请在弹窗确认列名后导入',
            });
          }
        } catch (e) {
          logs.push({
            fileName: file.name,
            ok: false,
            message: e instanceof Error ? e.message : String(e),
          });
        }
      }
      setStatusLog(logs);
      await onDataChanged();
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleUnlockBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingBackup) return;
    setImporting(true);
    try {
      const res = await ledgerStore.restoreBackup(
        pendingBackup.encryptedText,
        'merge',
        backupPwd
      );
      setStatusLog((prev) => [
        ...prev,
        {
          fileName: pendingBackup.fileName,
          ok: true,
          message: `已解密并合并恢复 ${res.records} 条记录与 ${res.rules} 条规则`,
        },
      ]);
      setPendingBackup(null);
      setBackupPwd('');
      setBackupPwdError('');
      onClearExternalPendingBackup?.();
      await onDataChanged();
    } catch (err) {
      setBackupPwdError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmGenericImport = async () => {
    if (!pendingMapping || !mappingForm) return;
    setImporting(true);
    try {
      const batch = await ledgerStore.importMappedTable(
        pendingMapping.buffer,
        pendingMapping.fileName,
        mappingForm
      );
      setStatusLog((prev) => [
        ...prev,
        {
          fileName: pendingMapping.fileName,
          ok: true,
          message: `通用表格导入成功：新增 ${batch.addedCount} 笔，去重 ${batch.duplicateCount} 笔`,
        },
      ]);
      setPendingMapping(null);
      setMappingForm(null);
      onClearExternalPendingMapping?.();
      await onDataChanged();
    } catch (e) {
      setStatusLog((prev) => [
        ...prev,
        {
          fileName: pendingMapping.fileName,
          ok: false,
          message: e instanceof Error ? e.message : String(e),
        },
      ]);
    } finally {
      setImporting(false);
    }
  };

  const handleUndo = async (batchId: string) => {
    await ledgerStore.undoBatch(batchId);
    setConfirmUndoId(null);
    await onDataChanged();
  };

  const displayLogs = externalNotice ? [externalNotice, ...statusLog] : statusLog;

  return (
    <div className="pb-24 md:pb-8 animate-fade-in">
      <div className="bg-white border-b border-slate-200/80 px-4 md:px-5 pt-3 pb-4 safe-pt md:pt-4 md:rounded-2xl md:border">
        <h1 className="text-lg font-bold text-slate-900">导入账单</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          支持多平台账单同时导入，重复交易将自动合并。
        </p>
      </div>

      <div className="p-4 space-y-4">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            void handleFilesSelected(e.dataTransfer.files);
          }}
          className={`bg-white rounded-3xl border p-5 text-center space-y-3.5 shadow-2xs transition ${
            isDragging ? 'border-teal-600 ring-2 ring-teal-500/20 bg-teal-50/30' : 'border-slate-200/80'
          }`}
        >
          <div className="w-13 h-13 rounded-2xl bg-gradient-to-br from-teal-50 to-emerald-50 border border-teal-200/60 text-teal-700 mx-auto flex items-center justify-center">
            <Upload size={24} />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900">
              拖拽文件至此，或点击选择
            </div>
            <div className="text-xs text-slate-400 mt-1">
              支持 .xlsx / .csv / .pdf 账单，以及 .json / .plbak 备份
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => handleFilesSelected(e.target.files)}
          />
          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-teal-700 to-emerald-700 text-white font-semibold text-sm shadow-sm shadow-teal-900/15 active:scale-[0.99] transition disabled:opacity-60"
          >
            {importing ? '正在解析…' : '选择账单或备份文件'}
          </button>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
          {[
            { source: 'wechat' as const, icon: FileSpreadsheet, title: '微信', desc: '.xlsx' },
            { source: 'alipay' as const, icon: FileText, title: '支付宝', desc: '.csv' },
            { source: 'jd' as const, icon: FileText, title: '京东', desc: '.csv' },
            { source: 'meituan' as const, icon: FileText, title: '美团', desc: '.csv' },
            { source: 'cmb' as const, icon: FileText, title: '招行', desc: '.pdf' },
          ].map((item) => {
            const Icon = item.icon;
            const meta = getSourceMeta(item.source);
            return (
              <div
                key={item.title}
                className="bg-white rounded-2xl border border-slate-200/75 py-2.5 px-1 flex flex-col items-center gap-1 shadow-2xs"
              >
                <span className={`p-1.5 rounded-xl border ${meta.chipCls}`}>
                  <Icon size={14} />
                </span>
                <div className="text-[11px] font-semibold text-slate-800">{item.title}</div>
                <div className="text-[10px] text-slate-400">{item.desc}</div>
              </div>
            );
          })}

          <a
            href={NEW_SOURCE_ISSUE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-white rounded-2xl border border-dashed border-slate-300 hover:border-teal-600 py-2.5 px-1 flex flex-col items-center justify-center gap-1 shadow-2xs group transition"
            title="申请支持新的银行或平台账单"
          >
            <span className="p-1.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-500 group-hover:text-teal-700 group-hover:border-teal-300 transition">
              <Plus size={14} />
            </span>
            <div className="text-[11px] font-semibold text-slate-700 group-hover:text-teal-800">
              适配新平台
            </div>
            <div className="text-[10px] text-slate-400">提交需求 ↗</div>
          </a>
        </div>

        {suspectPairs.length > 0 && (
          <div className="bg-orange-50/90 border border-orange-200/90 rounded-2xl p-3.5 space-y-2.5 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-orange-900">
              <AlertTriangle size={15} className="text-orange-600" />
              待确认立减差额（{suspectPairs.length} 笔）
            </div>
            {suspectPairs.map((p) => (
              <div
                key={p.id}
                className="bg-white rounded-xl border border-orange-200/70 p-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-800 truncate">
                    {p.walletMerchant} ({formatCents(p.walletAmountCents)}) ↔ {p.cmbMerchant} (
                    {formatCents(p.cmbAmountCents)})
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {p.walletDateOnly} · 差额 {formatCents(p.diffCents)}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onMergeSuspect(p)}
                    className="px-2.5 py-1 rounded-lg bg-teal-700 text-white font-medium"
                  >
                    合并
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismissSuspect(p)}
                    className="px-2 py-1 rounded-lg bg-slate-100 text-slate-600"
                  >
                    忽略
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {displayLogs.length > 0 && (
          <div className="space-y-2">
            {displayLogs.map((item, idx) => (
              <div
                key={`${item.fileName}_${idx}`}
                className={`rounded-2xl p-3.5 border text-xs flex items-start gap-2.5 ${
                  item.ok
                    ? 'bg-emerald-50/75 border-emerald-200 text-emerald-950'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                {item.ok ? (
                  <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle size={16} className="text-red-600 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="font-semibold truncate">{item.fileName}</div>
                  <div className="mt-0.5 leading-relaxed">{item.message}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200/75 overflow-hidden shadow-2xs">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
              <History size={16} className="text-teal-700 dark:text-teal-400" />
              已导入批次（{batches.length}）
            </div>
          </div>

          {batches.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">暂无导入记录</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {batches.map((b) => {
                const meta = getSourceMeta(b.source);
                const confirming = confirmUndoId === b.id;
                return (
                  <div key={b.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${meta.chipCls}`}>
                          {meta.name}
                        </span>
                        <span className="text-xs font-medium text-slate-800 truncate">
                          {b.fileName}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
                        {b.importedAt} · 新增 {b.addedCount} / 去重 {b.duplicateCount}
                      </div>
                    </div>
                    {confirming ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleUndo(b.id)}
                          className="text-xs text-white bg-rose-600 px-2.5 py-1.5 rounded-lg font-medium"
                        >
                          确认撤销
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmUndoId(null)}
                          className="text-xs text-slate-600 bg-slate-100 px-2 py-1.5 rounded-lg"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmUndoId(b.id)}
                        className="shrink-0 inline-flex items-center gap-1 text-xs text-rose-600 bg-rose-50 px-2.5 py-1.5 rounded-xl active:bg-rose-100"
                      >
                        <Trash2 size={13} />
                        撤销
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Encrypted Backup Password Modal */}
      {pendingBackup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] px-4">
          <form
            onSubmit={handleUnlockBackup}
            className="w-full max-w-sm bg-white rounded-3xl p-5 space-y-4 shadow-2xl animate-fade-in"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Lock size={16} className="text-teal-700" />
                输入加密备份口令
              </div>
              <button
                type="button"
                onClick={() => {
                  setPendingBackup(null);
                  onClearExternalPendingBackup?.();
                }}
                className="p-1 text-slate-400"
              >
                <X size={18} />
              </button>
            </div>
            <div className="text-xs text-slate-500 truncate">
              文件：{pendingBackup.fileName}
            </div>
            <input
              type="password"
              value={backupPwd}
              onChange={(e) => {
                setBackupPwd(e.target.value);
                setBackupPwdError('');
              }}
              placeholder="输入导出时设置的加密口令"
              className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5"
              autoFocus
            />
            {backupPwdError && (
              <div className="text-xs text-rose-600">{backupPwdError}</div>
            )}
            <button
              type="submit"
              disabled={importing}
              className="w-full py-2.5 rounded-xl bg-teal-700 text-white text-sm font-semibold disabled:opacity-60"
            >
              {importing ? '解密中...' : '解密并合并恢复'}
            </button>
          </form>
        </div>
      )}

      {/* Generic CSV/Excel Mapper Modal */}
      {pendingMapping && mappingForm && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/50 backdrop-blur-[1px] md:p-4">
          <div className="w-full max-w-lg bg-white rounded-t-3xl md:rounded-3xl max-h-[88vh] flex flex-col safe-pb animate-sheet-up">
            <div className="md:hidden w-10 h-1 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto mt-2.5" />
            <div className="flex items-center justify-between px-5 pt-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">通用表格列映射向导</h3>
                <p className="text-xs text-slate-400 truncate max-w-[260px]">
                  {pendingMapping.fileName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPendingMapping(null);
                  setMappingForm(null);
                  onClearExternalPendingMapping?.();
                }}
                className="p-2 rounded-full text-slate-400 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            <div className="overflow-y-auto px-5 py-4 space-y-3 text-xs">
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse">
                  <tbody>
                    {pendingMapping.preview.rows.slice(0, 5).map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className={
                          rIdx === mappingForm.headerRowIndex
                            ? 'bg-teal-50 font-semibold'
                            : 'bg-white'
                        }
                      >
                        <td className="px-2 py-1 border-b border-slate-100 text-slate-400">
                          {rIdx + 1}
                        </td>
                        {row.slice(0, 8).map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="px-2 py-1 border-b border-slate-100 whitespace-nowrap max-w-[120px] truncate"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {(() => {
                const headerCols =
                  pendingMapping.preview.rows[mappingForm.headerRowIndex] ?? [];
                const colOpts = headerCols.map((h, i) => ({
                  idx: i,
                  label: `第${i + 1}列: ${h || '(空)'}`,
                }));
                const renderColSelect = (
                  label: string,
                  value: number | undefined,
                  onChange: (v: number | undefined) => void,
                  required = false
                ) => (
                  <div>
                    <label className="block text-slate-600 mb-1">{label}</label>
                    <select
                      value={value ?? -1}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        onChange(v < 0 ? undefined : v);
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2"
                    >
                      {!required && <option value={-1}>（不使用）</option>}
                      {colOpts.map((o) => (
                        <option key={o.idx} value={o.idx}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                );

                return (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-600 mb-1">表头行号</label>
                      <select
                        value={mappingForm.headerRowIndex}
                        onChange={(e) =>
                          setMappingForm({
                            ...mappingForm,
                            headerRowIndex: Number(e.target.value),
                          })
                        }
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2"
                      >
                        {pendingMapping.preview.rows.slice(0, 15).map((_, idx) => (
                          <option key={idx} value={idx}>
                            第 {idx + 1} 行
                          </option>
                        ))}
                      </select>
                    </div>
                    {renderColSelect(
                      '时间列 *',
                      mappingForm.datetimeCol,
                      (v) => setMappingForm({ ...mappingForm, datetimeCol: v ?? 0 }),
                      true
                    )}
                    {renderColSelect(
                      '单列金额',
                      mappingForm.amountCol,
                      (v) => setMappingForm({ ...mappingForm, amountCol: v ?? 1 }),
                      true
                    )}
                    {renderColSelect('收支方向列', mappingForm.directionCol, (v) =>
                      setMappingForm({ ...mappingForm, directionCol: v })
                    )}
                    {renderColSelect('独立支出列（可选）', mappingForm.outflowCol, (v) =>
                      setMappingForm({ ...mappingForm, outflowCol: v })
                    )}
                    {renderColSelect('独立收入列（可选）', mappingForm.inflowCol, (v) =>
                      setMappingForm({ ...mappingForm, inflowCol: v })
                    )}
                    {renderColSelect('商户/对方列', mappingForm.counterpartyCol, (v) =>
                      setMappingForm({ ...mappingForm, counterpartyCol: v })
                    )}
                    {renderColSelect('说明/摘要列', mappingForm.descriptionCol, (v) =>
                      setMappingForm({ ...mappingForm, descriptionCol: v })
                    )}
                    {renderColSelect('账户列', mappingForm.accountCol, (v) =>
                      setMappingForm({ ...mappingForm, accountCol: v })
                    )}
                    {renderColSelect('分类列', mappingForm.categoryCol, (v) =>
                      setMappingForm({ ...mappingForm, categoryCol: v })
                    )}
                  </div>
                );
              })()}
            </div>

            <div className="px-5 pt-2 pb-3 border-t border-slate-100">
              <button
                type="button"
                onClick={handleConfirmGenericImport}
                className="w-full py-3 rounded-2xl bg-teal-700 text-white font-semibold text-sm"
              >
                按此映射导入
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
