import { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  FileSpreadsheet,
  Lock,
  Moon,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_COLOR_PALETTE,
  CATEGORY_ICON_NAMES,
  getCategoryName,
  recommendCategoryVisual,
} from '../core/categories';
import { buildExportWorkbook, saveAndShareFile } from '../core/fileExport';
import { ledgerStore } from '../core/ledgerStore';
import { formatDateTime, parseCents } from '../core/money';
import { hashPin, isEncryptedBackup } from '../core/security';
import type {
  CategoryDef,
  CategoryRule,
  SecuritySettings,
  ThemeMode,
  Transaction,
} from '../core/types';
import { CategoryBadge } from './CategoryBadge';

export function SettingsView({
  rules,
  transactions,
  sourceCount,
  customCategories = [],
  allCategories = CATEGORIES,
  themeMode = 'system',
  securitySettings,
  onDataChanged,
}: {
  rules: CategoryRule[];
  transactions: Transaction[];
  sourceCount: number;
  customCategories?: CategoryDef[];
  allCategories?: CategoryDef[];
  themeMode?: ThemeMode;
  securitySettings: SecuritySettings;
  onDataChanged: () => Promise<void>;
}) {
  const restoreInputRef = useRef<HTMLInputElement>(null);

  // Rule states
  const [keyword, setKeyword] = useState('');
  const [categoryId, setCategoryId] = useState('food');
  const [matchType, setMatchType] = useState<'contains' | 'regex' | 'exact'>('contains');
  const [showAdvRule, setShowAdvRule] = useState(false);
  const [minYuan, setMinYuan] = useState('');
  const [maxYuan, setMaxYuan] = useState('');
  const [accountKw, setAccountKw] = useState('');
  const [autoTagStr, setAutoTagStr] = useState('');
  const [ruleSearch, setRuleSearch] = useState('');
  const [ruleError, setRuleError] = useState('');

  // Custom Category states (#5 with auto-recommended icon)
  const [newCatName, setNewCatName] = useState('');
  const [newCatDir, setNewCatDir] = useState<'expense' | 'income'>('expense');
  const [manualIconOverride, setManualIconOverride] = useState<string | null>(null);
  const [manualColorOverride, setManualColorOverride] = useState<string | null>(null);
  const [showIconGrid, setShowIconGrid] = useState(false);

  // Backup & encryption states (#8)
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [exportPwd, setExportPwd] = useState('');
  const [pendingRestoreText, setPendingRestoreText] = useState<string | null>(null);
  const [restorePwdInput, setRestorePwdInput] = useState('');
  const [restorePwdErr, setRestorePwdErr] = useState('');

  // Lock screen PIN setup (#8)
  const [showPinSetup, setShowPinSetup] = useState(false);
  const [pinDraft, setPinDraft] = useState('');

  const [confirmClearStep, setConfirmClearStep] = useState<0 | 1>(0);
  const [busyMsg, setBusyMsg] = useState('');

  const autoRecommended = useMemo(
    () => recommendCategoryVisual(newCatName, newCatDir),
    [newCatName, newCatDir]
  );
  const activeCatIcon = manualIconOverride ?? autoRecommended.icon;
  const activeCatColor = manualColorOverride ?? autoRecommended.color;

  const filteredRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    if (!q) return rules;
    return rules.filter(
      (r) =>
        r.keyword.toLowerCase().includes(q) ||
        getCategoryName(r.categoryId, allCategories).toLowerCase().includes(q)
    );
  }, [rules, ruleSearch, allCategories]);

  const handleAddCustomCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newCatName.trim();
    if (!cleanName) return;
    const cat: CategoryDef = {
      id: `cat_${Date.now()}`,
      name: cleanName,
      direction: newCatDir,
      icon: activeCatIcon,
      color: activeCatColor,
      isCustom: true,
    };
    await ledgerStore.saveCustomCategory(cat);
    setNewCatName('');
    setManualIconOverride(null);
    setManualColorOverride(null);
    setShowIconGrid(false);
    setBusyMsg(`已新增自定义分类「${cleanName}」`);
    await onDataChanged();
  };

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

    const minCents = minYuan.trim() ? Math.abs(parseCents(minYuan)) : undefined;
    const maxCents = maxYuan.trim() ? Math.abs(parseCents(maxYuan)) : undefined;
    const autoTags = autoTagStr
      .split(/[,，\s]+/)
      .map((s) => s.trim().replace(/^#/, ''))
      .filter(Boolean);

    const rule: CategoryRule = {
      id: `rule_${Date.now()}`,
      keyword: kw,
      matchType,
      categoryId,
      direction:
        allCategories.find((c) => c.id === categoryId)?.direction === 'income'
          ? 'income'
          : 'expense',
      minAmountCents: minCents && minCents > 0 ? minCents : undefined,
      maxAmountCents: maxCents && maxCents > 0 ? maxCents : undefined,
      accountKeyword: accountKw.trim() || undefined,
      autoTags: autoTags.length > 0 ? autoTags : undefined,
      priority: 100,
      enabled: true,
      createdAt: formatDateTime(new Date()),
    };
    await ledgerStore.saveRule(rule);
    setKeyword('');
    setMinYuan('');
    setMaxYuan('');
    setAccountKw('');
    setAutoTagStr('');
    setBusyMsg('多条件归类规则已保存并重新应用');
    await onDataChanged();
  };

  const handleRerun = async () => {
    const res = await ledgerStore.rerunReconcile();
    setBusyMsg(
      `已重跑对账与规则：共 ${res.total} 笔展示流水（合并 ${res.mergedPairsCount} 对，退款冲销 ${res.refundLinkedCount} 笔）`
    );
    await onDataChanged();
  };

  const handleExportBackup = async () => {
    const pwd = exportPwd.trim();
    const content = await ledgerStore.exportBackupJson(pwd || undefined);
    const stamp = formatDateTime(new Date()).slice(0, 10);
    const fileName = pwd ? `简账加密备份_${stamp}.plbak` : `简账备份_${stamp}.json`;
    await saveAndShareFile(fileName, content, 'application/json');
    await ledgerStore.markBackupCompleted();
    setBusyMsg(
      pwd
        ? `已生成 AES-256 加密备份 (${fileName}) 并重置提醒`
        : `已生成全量 JSON 备份 (${fileName}) 并重置提醒`
    );
    await onDataChanged();
  };

  const handleExportExcel = async () => {
    const bytes = buildExportWorkbook(transactions, allCategories);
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
      if (isEncryptedBackup(text)) {
        setPendingRestoreText(text);
        setRestorePwdInput('');
        setRestorePwdErr('');
        return;
      }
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

  const handleConfirmDecryptRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingRestoreText) return;
    try {
      const res = await ledgerStore.restoreBackup(
        pendingRestoreText,
        restoreMode,
        restorePwdInput
      );
      setPendingRestoreText(null);
      setRestorePwdInput('');
      setRestorePwdErr('');
      setBusyMsg(
        `已解密并${restoreMode === 'merge' ? '合并' : '覆盖'}恢复 ${res.records} 条原始记录与 ${res.rules} 条规则`
      );
      await onDataChanged();
    } catch (err) {
      setRestorePwdErr(err instanceof Error ? err.message : String(err));
    }
  };

  const handleEnableLockWithPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = pinDraft.trim();
    if (!/^\d{4,6}$/.test(cleanPin)) {
      setBusyMsg('请输入 4 到 6 位数字 PIN 码');
      return;
    }
    const { pinHash, pinSalt } = await hashPin(cleanPin);
    await ledgerStore.saveSecuritySettings({
      ...securitySettings,
      lockEnabled: true,
      pinHash,
      pinSalt,
    });
    setPinDraft('');
    setShowPinSetup(false);
    setBusyMsg('已开启本地应用隐私锁');
    await onDataChanged();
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
        <h1 className="text-lg font-bold text-slate-900">分类规则、外观与安全备份</h1>
        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
          本机存储 {sourceCount} 条原始凭证 · {transactions.length} 笔统一流水
        </p>
      </div>

      <div className="p-4 space-y-4">
        {busyMsg && (
          <div className="bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-teal-900 dark:text-teal-200 text-xs rounded-2xl px-3.5 py-2.5 animate-fade-in">
            {busyMsg}
          </div>
        )}

        {/* Theme & Privacy Lock (#8) */}
        <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-3 shadow-2xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              {themeMode === 'dark' ? (
                <Moon size={16} className="text-teal-500" />
              ) : (
                <Sun size={16} className="text-amber-500" />
              )}
              外观主题与隐私锁
            </div>
            <div className="inline-flex bg-slate-100 p-0.5 rounded-xl text-[11px] font-medium">
              {[
                { id: 'system', label: '随系统' },
                { id: 'light', label: '浅色' },
                { id: 'dark', label: '深色' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={async () => {
                    await ledgerStore.saveThemeMode(t.id as ThemeMode);
                    await onDataChanged();
                  }}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    themeMode === t.id
                      ? 'bg-white text-teal-800 font-semibold shadow-2xs'
                      : 'text-slate-500'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock size={14} className="text-teal-700 dark:text-teal-400" />
                <div>
                  <div className="font-medium text-slate-800">启动验证 / 应用隐私锁</div>
                  <div className="text-[11px] text-slate-400">
                    打开账本前验证 4~6 位 PIN 码或手机锁屏生物识别
                  </div>
                </div>
              </div>
              {securitySettings.lockEnabled ? (
                <button
                  type="button"
                  onClick={async () => {
                    await ledgerStore.saveSecuritySettings({
                      ...securitySettings,
                      lockEnabled: false,
                    });
                    setBusyMsg('已关闭应用隐私锁');
                    await onDataChanged();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-teal-700 text-white font-medium"
                >
                  已开启 · 关闭
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowPinSetup((v) => !v)}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium"
                >
                  设置开启
                </button>
              )}
            </div>

            {showPinSetup && !securitySettings.lockEnabled && (
              <form onSubmit={handleEnableLockWithPin} className="flex items-center gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={pinDraft}
                  onChange={(e) => setPinDraft(e.target.value)}
                  placeholder="设置 4~6 位数字解锁 PIN 码"
                  className="flex-1 text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded-xl bg-teal-700 text-white font-semibold"
                >
                  确认开启
                </button>
              </form>
            )}

            <div className="flex items-center justify-between pt-1">
              <span className="text-slate-600">防偷窥（Android 后台切换遮罩与禁截屏）</span>
              <input
                type="checkbox"
                checked={securitySettings.hideInRecents}
                onChange={async (e) => {
                  await ledgerStore.saveSecuritySettings({
                    ...securitySettings,
                    hideInRecents: e.target.checked,
                  });
                  await onDataChanged();
                }}
                className="rounded text-teal-700 focus:ring-teal-600"
              />
            </div>
          </div>
        </div>

        {/* Encrypted Backup & Export Card (#8) */}
        <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-3 shadow-2xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <ShieldCheck size={17} className="text-teal-700 dark:text-teal-400" />
            AES-256 加密备份与 Excel 导出
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            填写备份口令即可导出零网络依赖的 <strong>AES-256-GCM 加密备份 (.plbak)</strong>；留空则导出明文 `.json` 备份。
          </p>

          <input
            type="password"
            value={exportPwd}
            onChange={(e) => setExportPwd(e.target.value)}
            placeholder="可选：输入备份加密口令（推荐在存至网盘前填写）"
            className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
          />

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleExportBackup}
              className="py-2.5 px-3 rounded-xl bg-teal-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
            >
              <Download size={15} />
              {exportPwd.trim() ? '加密备份 (.plbak)' : '全量备份 (.json)'}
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
                恢复备份 (.json/.plbak)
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

        {/* Custom Categories (#5 with Auto-Icon Recommendation) */}
        <div className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-3 shadow-2xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
              <Sparkles size={16} className="text-amber-500" />
              自定义分类（自动匹配图标）
            </div>
            <span className="text-[11px] text-slate-400">已新增 {customCategories.length} 个</span>
          </div>

          <form onSubmit={handleAddCustomCategory} className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowIconGrid((v) => !v)}
                title="点击微调图标与颜色"
                className="shrink-0"
              >
                <CategoryBadge icon={activeCatIcon} color={activeCatColor} size="lg" />
              </button>

              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="输入分类名（如：咖啡奶茶、养猫、健身）"
                    className="flex-1 min-w-0 text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
                  />
                  <select
                    value={newCatDir}
                    onChange={(e) => setNewCatDir(e.target.value as 'expense' | 'income')}
                    className="text-xs bg-slate-50 border border-slate-200 rounded-xl px-2 py-2"
                  >
                    <option value="expense">支出</option>
                    <option value="income">收入</option>
                  </select>
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400 px-0.5">
                  <span>
                    {newCatName.trim()
                      ? manualIconOverride
                        ? '已手动调整图标'
                        : '已根据名称自动匹配推荐图标'
                      : '输入名称即可自动推荐图标'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowIconGrid((v) => !v)}
                    className="text-teal-700 dark:text-teal-400 font-medium"
                  >
                    {showIconGrid ? '收起图标库' : '换图标/换色'}
                  </button>
                </div>
              </div>
            </div>

            {showIconGrid && (
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-2.5 space-y-2.5 animate-fade-in">
                <div className="grid grid-cols-9 gap-1.5">
                  {CATEGORY_ICON_NAMES.map((ic) => (
                    <button
                      key={ic}
                      type="button"
                      onClick={() => setManualIconOverride(ic)}
                      className={`p-1 rounded-xl flex items-center justify-center ${
                        activeCatIcon === ic ? 'ring-2 ring-teal-600 bg-white' : ''
                      }`}
                    >
                      <CategoryBadge icon={ic} color={activeCatColor} size="sm" />
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-slate-200/70">
                  {CATEGORY_COLOR_PALETTE.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setManualColorOverride(hex)}
                      className={`w-5 h-5 rounded-full transition ${
                        activeCatColor === hex ? 'ring-2 ring-offset-2 ring-slate-900' : ''
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                  {(manualIconOverride || manualColorOverride) && (
                    <button
                      type="button"
                      onClick={() => {
                        setManualIconOverride(null);
                        setManualColorOverride(null);
                      }}
                      className="text-[10px] text-teal-700 ml-auto"
                    >
                      恢复自动推荐
                    </button>
                  )}
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={!newCatName.trim()}
              className="w-full py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold disabled:opacity-40"
            >
              添加到账本分类
            </button>
          </form>

          {customCategories.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-100">
              {customCategories.map((c) => (
                <div
                  key={c.id}
                  className="inline-flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-full bg-slate-50 border border-slate-200 text-xs"
                >
                  <CategoryBadge icon={c.icon} color={c.color} size="sm" />
                  <span className="text-slate-700 font-medium">{c.name}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await ledgerStore.deleteCustomCategory(c.id);
                      await onDataChanged();
                    }}
                    className="text-slate-400 hover:text-rose-600"
                    aria-label="删除自定义分类"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Multi-Condition Add Rule Form (#5) */}
        <form
          onSubmit={handleAddRule}
          className="bg-white rounded-2xl border border-slate-200/75 p-4 space-y-3 shadow-2xs"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-800">新增自动归类规则</span>
            <button
              type="button"
              onClick={() => setShowAdvRule((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] text-teal-700 dark:text-teal-400 font-medium"
            >
              高级条件
              <ChevronDown
                size={13}
                className={`transition-transform ${showAdvRule ? 'rotate-180' : ''}`}
              />
            </button>
          </div>
          <div className="space-y-2">
            <input
              type="text"
              value={keyword}
              onChange={(e) => {
                setKeyword(e.target.value);
                setRuleError('');
              }}
              placeholder="商户/摘要关键词（如：便利蜂、地铁）"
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
                {allCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {showAdvRule && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-xs animate-fade-in">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.01"
                    value={minYuan}
                    onChange={(e) => setMinYuan(e.target.value)}
                    placeholder="最小金额（元，可选）"
                    className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                  />
                  <input
                    type="number"
                    step="0.01"
                    value={maxYuan}
                    onChange={(e) => setMaxYuan(e.target.value)}
                    placeholder="最大金额（元，可选）"
                    className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                  />
                </div>
                <input
                  type="text"
                  value={accountKw}
                  onChange={(e) => setAccountKw(e.target.value)}
                  placeholder="限定账户关键词（如：招商银行，留空不限）"
                  className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                />
                <input
                  type="text"
                  value={autoTagStr}
                  onChange={(e) => setAutoTagStr(e.target.value)}
                  placeholder="命中后自动打 #标签（如：早餐 或 出差，逗号分隔）"
                  className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                />
              </div>
            )}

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
            <div className="text-sm font-semibold text-slate-800">
              已保存归类规则（{rules.length}）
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
              {filteredRules.map((r) => {
                const conds: string[] = [];
                if (r.minAmountCents) conds.push(`≥¥${(r.minAmountCents / 100).toFixed(0)}`);
                if (r.maxAmountCents) conds.push(`≤¥${(r.maxAmountCents / 100).toFixed(0)}`);
                if (r.accountKeyword) conds.push(`账户含${r.accountKeyword}`);
                if (r.autoTags?.length) conds.push(r.autoTags.map((t) => `#${t}`).join(' '));

                return (
                  <div key={r.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div
                        className={`text-xs font-semibold truncate ${
                          r.enabled ? 'text-slate-800' : 'text-slate-400 line-through'
                        }`}
                      >
                        「{r.keyword}」 → {getCategoryName(r.categoryId, allCategories)}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                        {r.matchType === 'contains'
                          ? '包含匹配'
                          : r.matchType === 'regex'
                            ? '正则匹配'
                            : '精确匹配'}
                        {conds.length > 0 ? ` · ${conds.join(' · ')}` : ''}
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
                );
              })}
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

      {/* Password modal for encrypted backup restore in SettingsView */}
      {pendingRestoreText && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] px-4">
          <form
            onSubmit={handleConfirmDecryptRestore}
            className="w-full max-w-sm bg-white rounded-3xl p-5 space-y-4 shadow-2xl animate-fade-in"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Lock size={16} className="text-teal-700" />
                解密并恢复备份
              </div>
              <button
                type="button"
                onClick={() => setPendingRestoreText(null)}
                className="p-1 text-slate-400"
              >
                <X size={18} />
              </button>
            </div>
            <input
              type="password"
              value={restorePwdInput}
              onChange={(e) => {
                setRestorePwdInput(e.target.value);
                setRestorePwdErr('');
              }}
              placeholder="输入加密口令"
              className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5"
              autoFocus
            />
            {restorePwdErr && (
              <div className="text-xs text-rose-600">{restorePwdErr}</div>
            )}
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-teal-700 text-white text-sm font-semibold"
            >
              确认解密恢复
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
