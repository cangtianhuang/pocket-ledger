import { useMemo, useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { CATEGORIES, getCategoryName } from '../core/categories';
import { buildExportWorkbook, saveAndShareFile } from '../core/fileExport';
import { ledgerStore } from '../core/ledgerStore';
import { formatDateTime } from '../core/money';
import type { CategoryRule, Transaction } from '../core/types';

export function SettingsView({
  rules,
  transactions,
  sourceCount,
  onDataChanged,
}: {
  rules: CategoryRule[];
  transactions: Transaction[];
  sourceCount: number;
  onDataChanged: () => Promise<void>;
}) {
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const [keyword, setKeyword] = useState('');
  const [categoryId, setCategoryId] = useState('food');
  const [matchType, setMatchType] = useState<'contains' | 'regex' | 'exact'>('contains');
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [ruleSearch, setRuleSearch] = useState('');
  const [confirmClearStep, setConfirmClearStep] = useState<0 | 1 | 2>(0);
  const [busyMsg, setBusyMsg] = useState('');
  const [ruleError, setRuleError] = useState('');

  const filteredRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    if (!q) return rules;
    return rules.filter(
      (r) =>
        r.keyword.toLowerCase().includes(q) ||
        getCategoryName(r.categoryId).toLowerCase().includes(q)
    );
  }, [rules, ruleSearch]);

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const kw = keyword.trim();
    if (!kw) return;

    if (matchType === 'regex') {
      try {
        new RegExp(kw, 'i');
      } catch {
        setRuleError('正则表达式语法无效，请检查括号或转义符');
        return;
      }
    }
    setRuleError('');

    const rule: CategoryRule = {
      id: `rule_${Date.now()}`,
      keyword: kw,
      matchType,
      categoryId,
      direction:
        CATEGORIES.find((c) => c.id === categoryId)?.direction === 'income'
          ? 'income'
          : 'expense',
      priority: 100,
      enabled: true,
      createdAt: formatDateTime(new Date()),
    };
    await ledgerStore.saveRule(rule);
    setKeyword('');
    setBusyMsg('规则已保存并重新归类现有账单');
    await onDataChanged();
  };

  const handleRerun = async () => {
    const res = await ledgerStore.rerunReconcile();
    setBusyMsg(
      `已重跑对账与规则：共 ${res.total} 笔展示流水（合并 ${res.mergedPairsCount} 对，退款冲销 ${res.refundLinkedCount} 笔）`
    );
    await onDataChanged();
  };

  const handleExportJson = async () => {
    const json = await ledgerStore.exportBackupJson();
    const stamp = formatDateTime(new Date()).slice(0, 10);
    await saveAndShareFile(`简账备份_${stamp}.json`, json, 'application/json');
    await ledgerStore.markBackupCompleted();
    setBusyMsg('已生成全量 JSON 备份文件并重置备份提醒');
    await onDataChanged();
  };

  const handleExportExcel = async () => {
    const bytes = buildExportWorkbook(transactions);
    const stamp = formatDateTime(new Date()).slice(0, 10);
    await saveAndShareFile(
      `简账明细_${stamp}.xlsx`,
      bytes,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    setBusyMsg('已生成 Excel 对账明细表');
  };

  const handleRestoreFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const res = await ledgerStore.restoreBackup(text, restoreMode);
      setBusyMsg(
        `已${restoreMode === 'merge' ? '合并' : '覆盖'}恢复 ${res.records} 条原始记录与 ${res.rules} 条规则`
      );
      await onDataChanged();
    } catch (e) {
      setBusyMsg(e instanceof Error ? e.message : String(e));
    } finally {
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  };

  const handleClearAll = async () => {
    await ledgerStore.clearAll();
    setConfirmClearStep(0);
    setBusyMsg('已清空本机全部账单、规则与导入历史');
    await onDataChanged();
  };

  return (
    <div className="pb-24 animate-fade-in">
      <div className="bg-white border-b border-slate-200/80 px-4 pt-3 pb-4 safe-pt">
        <h1 className="text-lg font-bold text-slate-900">规则管理与本地备份</h1>
        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
          本机存储 {sourceCount} 条原始凭证 · {transactions.length} 笔统一流水
        </p>
      </div>

      <div className="p-4 space-y-4">
        {busyMsg && (
          <div className="bg-teal-50 border border-teal-200 text-teal-900 text-xs rounded-2xl px-3.5 py-2.5 animate-fade-in">
            {busyMsg}
          </div>
        )}

        {/* Backup & Export Card */}
        <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-3 shadow-2xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <ShieldCheck size={17} className="text-teal-700" />
            数据备份与 Excel 导出
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            所有数据 100% 保留在手机本地。建议换机前导出一份 `.json` 全量备份保存到网盘或微信文件传输助手。
          </p>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleExportJson}
              className="py-2.5 px-3 rounded-xl bg-teal-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
            >
              <Download size={15} />
              导出全量备份 (.json)
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="py-2.5 px-3 rounded-xl bg-slate-100 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
            >
              <FileSpreadsheet size={15} />
              导出明细 (.xlsx)
            </button>
          </div>

          <div className="pt-1 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>备份恢复方式</span>
              <div className="inline-flex bg-slate-100 p-0.5 rounded-lg">
                <button
                  type="button"
                  onClick={() => setRestoreMode('merge')}
                  className={`px-2 py-0.5 rounded-md font-medium ${
                    restoreMode === 'merge' ? 'bg-white text-teal-800 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  合并恢复
                </button>
                <button
                  type="button"
                  onClick={() => setRestoreMode('replace')}
                  className={`px-2 py-0.5 rounded-md font-medium ${
                    restoreMode === 'replace' ? 'bg-white text-rose-700 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  覆盖恢复
                </button>
              </div>
            </div>

            <input
              ref={restoreInputRef}
              type="file"
              className="hidden"
              onChange={(e) => handleRestoreFile(e.target.files?.[0])}
            />
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => restoreInputRef.current?.click()}
                className="py-2.5 px-3 rounded-xl border border-slate-200 text-slate-700 text-xs font-medium flex items-center justify-center gap-1.5"
              >
                <Upload size={14} />
                从备份恢复 (.json)
              </button>
              <button
                type="button"
                onClick={handleRerun}
                className="py-2.5 px-3 rounded-xl border border-slate-200 text-slate-700 text-xs font-medium flex items-center justify-center gap-1.5"
              >
                <RefreshCw size={14} />
                重跑对账与规则
              </button>
            </div>
          </div>
        </div>

        {/* Add Rule Form */}
        <form
          onSubmit={handleAddRule}
          className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-3 shadow-2xs"
        >
          <div className="text-sm font-semibold text-slate-800">新增自动归类规则</div>
          <div className="space-y-2">
            <input
              type="text"
              value={keyword}
              onChange={(e) => {
                setKeyword(e.target.value);
                setRuleError('');
              }}
              placeholder="商户/摘要关键词（如：老乡鸡、地铁）"
              className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:border-teal-600"
            />
            {ruleError && <div className="text-xs text-rose-600">{ruleError}</div>}
            <div className="grid grid-cols-2 gap-2">
              <select
                value={matchType}
                onChange={(e) => {
                  setMatchType(e.target.value as typeof matchType);
                  setRuleError('');
                }}
                className="text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2"
              >
                <option value="contains">包含关键词</option>
                <option value="exact">精确匹配</option>
                <option value="regex">正则表达式</option>
              </select>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center justify-center gap-1"
            >
              <Plus size={14} />
              添加规则并立即生效
            </button>
          </div>
        </form>

        {/* Custom Rules List */}
        <div className="bg-white rounded-2xl border border-slate-200/75 overflow-hidden shadow-2xs">
          <div className="px-4 py-3 border-b border-slate-100 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-800">
                自定义归类规则（{rules.length}）
              </span>
            </div>
            {rules.length > 3 && (
              <div className="relative">
                <Search
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={ruleSearch}
                  onChange={(e) => setRuleSearch(e.target.value)}
                  placeholder="搜索已有规则关键词或分类..."
                  className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-1.5"
                />
              </div>
            )}
          </div>

          {filteredRules.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              {rules.length === 0
                ? '暂无自定义规则。在账单详情修改分类时勾选「记住规则」，或在此手动添加。'
                : '没有匹配的规则'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredRules.map((r) => (
                <div key={r.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div
                      className={`text-xs font-semibold truncate ${
                        r.enabled ? 'text-slate-800' : 'text-slate-400 line-through'
                      }`}
                    >
                      「{r.keyword}」 → {getCategoryName(r.categoryId)}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {r.matchType === 'contains'
                        ? '包含匹配'
                        : r.matchType === 'regex'
                          ? '正则匹配'
                          : '精确匹配'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        await ledgerStore.saveRule({ ...r, enabled: !r.enabled });
                        await onDataChanged();
                      }}
                      className={`text-[11px] px-2 py-1 rounded-lg font-medium ${
                        r.enabled
                          ? 'bg-teal-50 text-teal-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {r.enabled ? '启用中' : '已停用'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await ledgerStore.deleteRule(r.id);
                        await onDataChanged();
                      }}
                      className="p-1.5 rounded-lg text-rose-600 bg-rose-50"
                      aria-label="删除规则"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Danger Zone */}
        <div className="bg-white rounded-2xl border border-rose-200/70 p-4 space-y-2.5 shadow-2xs">
          <div className="text-xs font-semibold text-rose-800">危险操作</div>
          {confirmClearStep === 0 ? (
            <button
              type="button"
              onClick={() => setConfirmClearStep(1)}
              className="w-full py-2.5 rounded-xl border border-rose-200 text-rose-600 text-xs font-medium"
            >
              清空本机全部账单与规则数据
            </button>
          ) : (
            <div className="space-y-2">
              <div className="text-xs text-rose-700">
                确定要清空所有导入账单、手动记录和规则吗？此操作不可撤销（请先确认已备份）。
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-semibold"
                >
                  确认全部清空
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearStep(0)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-600 text-xs"
                >
                  取消
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
