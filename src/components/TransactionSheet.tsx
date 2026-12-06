import { useMemo, useState } from 'react';
import {
  CalendarRange,
  Check,
  ChevronDown,
  GitMerge,
  Hash,
  Link2,
  Pin,
  Plus,
  Receipt,
  RotateCcw,
  Sparkles,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { CATEGORIES, getCategoryName } from '../core/categories';
import { diffDays, formatCents } from '../core/money';
import type { CategoryDef, Transaction } from '../core/types';
import { CategoryBadge } from './CategoryBadge';
import { getSourceMeta } from './uiHelpers';

export function TransactionSheet({
  tx,
  allTransactions,
  allCategories = CATEGORIES,
  existingUserTags = [],
  onClose,
  onSave,
  onManualMerge,
  onUnmerge,
  onDeleteManual,
}: {
  tx: Transaction;
  allTransactions: Transaction[];
  allCategories?: CategoryDef[];
  existingUserTags?: string[];
  onClose: () => void;
  onSave: (updates: {
    categoryId: string;
    categoryChanged?: boolean;
    resetManualCategory?: boolean;
    note: string;
    isFixedLarge?: boolean;
    amortizeMonths?: number | null;
    userTags?: string[];
    reimbursable?: boolean;
    manualOffsetTargetId?: string | null;
    rememberRule: boolean;
    ruleKeyword: string;
  }) => Promise<void>;
  onManualMerge: (keepTxId: string, absorbTxId: string) => Promise<void>;
  onUnmerge: (txId: string) => Promise<void>;
  onDeleteManual: (txId: string) => Promise<void>;
}) {
  const [categoryId, setCategoryId] = useState(tx.categoryId);
  const [note, setNote] = useState(tx.note);
  const [isFixedLarge, setIsFixedLarge] = useState(Boolean(tx.isFixedLarge));
  const [amortizeMonths, setAmortizeMonths] = useState<number>(tx.amortizeMonths ?? 0);
  const [userTags, setUserTags] = useState<string[]>(tx.userTags ?? []);
  const [newTagInput, setNewTagInput] = useState('');
  const [reimbursable, setReimbursable] = useState(Boolean(tx.reimbursable));
  const [manualOffsetTargetId, setManualOffsetTargetId] = useState<string>(
    tx.manualOffsetTargetId ?? ''
  );
  const [showMergePicker, setShowMergePicker] = useState(false);
  const [showProvenance, setShowProvenance] = useState(false);
  const [candSearch, setCandSearch] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [rememberRule, setRememberRule] = useState(true);
  const [ruleKeyword, setRuleKeyword] = useState(tx.merchant);
  const [saving, setSaving] = useState(false);

  const dirFilter = tx.direction === 'income' ? 'income' : 'expense';
  const selectableCats = allCategories.filter(
    (c) => c.direction === dirFilter || c.direction === 'both'
  );

  const suggestedTags = useMemo(() => {
    const base = new Set(['出差', '旅行', '搬家', '人情', ...existingUserTags, ...userTags]);
    return Array.from(base);
  }, [existingUserTags, userTags]);

  const offsetCandidates = useMemo(() => {
    if (tx.direction !== 'income' && tx.direction !== 'refund') return [];
    const q = candSearch.trim().toLowerCase();
    return allTransactions
      .filter((t) => {
        if (t.direction !== 'expense') return false;
        const d = diffDays(t.dateOnly, tx.dateOnly);
        if (d < -3 || d > 45) return false;
        if (q) {
          const hay = `${t.merchant} ${t.description} ${t.dateOnly}`.toLowerCase();
          return hay.includes(q);
        }
        return true;
      })
      .slice(0, 30);
  }, [allTransactions, tx, candSearch]);

  const mergeCandidates = useMemo(() => {
    if (tx.direction !== 'expense') return [];
    const q = candSearch.trim().toLowerCase();
    return allTransactions
      .filter((t) => {
        if (t.id === tx.id || t.direction !== 'expense') return false;
        if (Math.abs(diffDays(t.dateOnly, tx.dateOnly)) > 2) return false;
        if (q) {
          const hay = `${t.merchant} ${t.accountName} ${t.description}`.toLowerCase();
          return hay.includes(q);
        }
        return true;
      })
      .slice(0, 20);
  }, [allTransactions, tx, candSearch]);

  const categoryChanged = categoryId !== tx.categoryId;
  const netCents = Math.max(0, tx.amountCents - tx.refundedAmountCents);
  const isManualOnly = tx.sources.length === 1 && tx.sources[0] === 'manual';

  const toggleTag = (raw: string) => {
    const tag = raw.trim().replace(/^#/, '');
    if (!tag) return;
    setUserTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleAddTag = () => {
    const clean = newTagInput.trim().replace(/^#/, '');
    if (!clean) return;
    if (!userTags.includes(clean)) {
      setUserTags((prev) => [...prev, clean]);
    }
    setNewTagInput('');
  };

  const handleConfirm = async () => {
    setSaving(true);
    try {
      const offsetChanged =
        (manualOffsetTargetId || '') !== (tx.manualOffsetTargetId || '');
      await onSave({
        categoryId,
        categoryChanged,
        note,
        isFixedLarge: tx.direction === 'expense' ? isFixedLarge : undefined,
        amortizeMonths:
          tx.direction === 'expense'
            ? amortizeMonths >= 2
              ? amortizeMonths
              : null
            : undefined,
        userTags,
        reimbursable: tx.direction === 'expense' ? reimbursable : undefined,
        manualOffsetTargetId: offsetChanged
          ? manualOffsetTargetId || null
          : undefined,
        rememberRule: categoryChanged && rememberRule,
        ruleKeyword,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/50 backdrop-blur-[1px] md:p-4">
      <div className="w-full max-w-lg bg-white rounded-t-3xl md:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col safe-pb animate-sheet-up">
        <div className="md:hidden w-10 h-1 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto mt-2.5" />

        <div className="flex items-center justify-between px-5 pt-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-3 min-w-0">
            <CategoryBadge
              categoryId={categoryId}
              customCategories={allCategories}
              size="lg"
            />
            <div className="min-w-0">
              <div className="font-semibold text-slate-900 truncate">{tx.merchant}</div>
              <div className="text-xs text-slate-400 mt-0.5 tabular-nums">{tx.datetime}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-slate-400 hover:bg-slate-100"
            aria-label="关闭"
          >
            <X size={20} />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-4">
          {/* Amount & Collapsible Provenance Card */}
          <div className="bg-slate-50/90 rounded-2xl border border-slate-200/70 p-4 space-y-2.5">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-slate-500">
                {tx.direction === 'expense'
                  ? '交易金额'
                  : tx.direction === 'income'
                    ? '收入金额'
                    : tx.direction === 'refund'
                      ? '退款金额'
                      : '内部流转'}
              </span>
              <span
                className={`text-2xl font-bold tabular-nums ${
                  tx.direction === 'income' || tx.direction === 'refund'
                    ? 'text-emerald-600'
                    : tx.direction === 'transfer'
                      ? 'text-slate-500'
                      : 'text-slate-900'
                }`}
              >
                {tx.direction === 'income' || tx.direction === 'refund'
                  ? '+'
                  : tx.direction === 'expense'
                    ? '-'
                    : ''}
                {formatCents(tx.amountCents)}
              </span>
            </div>

            {tx.refundedAmountCents > 0 && (
              <div className="flex items-center justify-between text-xs text-emerald-700 bg-emerald-50 border border-emerald-200/60 rounded-xl px-3 py-2">
                <span>已关联退款/AA冲销 {formatCents(tx.refundedAmountCents)}</span>
                <span className="font-semibold tabular-nums">净支出 {formatCents(netCents)}</span>
              </div>
            )}

            <div className="pt-2 border-t border-slate-200/70 text-xs text-slate-600 space-y-1.5">
              <div className="flex justify-between gap-3">
                <span className="text-slate-400 shrink-0">账户</span>
                <span className="font-medium text-right">{tx.accountName}</span>
              </div>
              {tx.description && (
                <div className="flex justify-between gap-3">
                  <span className="text-slate-400 shrink-0">商品/摘要</span>
                  <span className="text-right break-all">{tx.description}</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowProvenance((v) => !v)}
                className="w-full pt-1 flex items-center justify-between text-[11px] text-teal-700 dark:text-teal-400 font-medium"
              >
                <span className="inline-flex items-center gap-1">
                  <Link2 size={12} />
                  来源明细（
                  {tx.sources.map((s) => getSourceMeta(s).name).join(' + ')}）
                </span>
                <ChevronDown
                  size={14}
                  className={`transition-transform ${showProvenance ? 'rotate-180' : ''}`}
                />
              </button>

              {showProvenance && (
                <div className="bg-white rounded-xl border border-slate-200/80 p-2.5 text-[11px] space-y-1 text-slate-600">
                  {tx.secondaryChannelInfo && (
                    <div>合并链：{tx.secondaryChannelInfo}</div>
                  )}
                  <div>
                    合并模式：
                    {tx.mergeKind === '3tier'
                      ? '多渠道自动合并'
                      : tx.mergeKind === 'n_to_1'
                        ? '多笔合并支付'
                        : tx.mergeKind === '1to1'
                          ? '跨渠道一一对应'
                          : tx.mergeKind === 'manual'
                            ? '用户手动合并'
                            : '单一账单'}
                  </div>
                  {tx.tags.length > 0 && <div>平台标签：{tx.tags.join(' · ')}</div>}
                  <div className="text-slate-400 break-all">
                    主键：{tx.primaryFingerprint}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Expense Amortization & Reimbursable & Fixed-Large */}
          {tx.direction === 'expense' && (
            <div className="space-y-2.5">
              {/* Amortization Card (#1) */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                    <CalendarRange size={14} className="text-teal-700 dark:text-teal-400" />
                    按月分摊
                  </span>
                  {amortizeMonths >= 2 && (
                    <span className="text-[11px] text-teal-700 dark:text-teal-400 font-semibold tabular-nums">
                      折合 {formatCents(Math.round(netCents / amortizeMonths))}/月
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { label: '不分摊', val: 0 },
                    { label: '3期', val: 3 },
                    { label: '6期', val: 6 },
                    { label: '12期', val: 12 },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => setAmortizeMonths(opt.val)}
                      className={`text-xs px-2.5 py-1 rounded-lg border font-medium transition ${
                        amortizeMonths === opt.val
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={2}
                    max={60}
                    value={amortizeMonths >= 2 ? amortizeMonths : ''}
                    onChange={(e) => setAmortizeMonths(Math.max(0, Number(e.target.value) || 0))}
                    placeholder="自定义月数"
                    className="w-24 text-xs bg-white border border-slate-200 rounded-lg px-2 py-1 tabular-nums"
                  />
                </div>
              </div>

              {/* Toggles Row */}
              <div className="grid grid-cols-1 gap-2">
                <label className="flex items-center justify-between bg-slate-50 border border-slate-200/80 rounded-2xl px-3.5 py-2.5 cursor-pointer">
                  <div className="flex items-center gap-2 text-xs">
                    <Receipt size={14} className="text-amber-600" />
                    <div>
                      <div className="font-medium text-slate-800">标记为「待报销垫付」</div>
                      <div className="text-[11px] text-slate-400">
                        在统计页专项看板跟踪回款与净垫付余额
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={reimbursable}
                    onChange={(e) => setReimbursable(e.target.checked)}
                    className="rounded text-teal-700 focus:ring-teal-600"
                  />
                </label>

                <label className="flex items-center justify-between bg-slate-50 border border-slate-200/80 rounded-2xl px-3.5 py-2.5 cursor-pointer">
                  <div className="flex items-center gap-2 text-xs">
                    <Pin size={14} className="text-indigo-600" />
                    <div>
                      <div className="font-medium text-slate-800">标记为「固定/大额支出」</div>
                      <div className="text-[11px] text-slate-400">
                        统计页可一键隔离看日常消费
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={isFixedLarge}
                    onChange={(e) => setIsFixedLarge(e.target.checked)}
                    className="rounded text-teal-700 focus:ring-teal-600"
                  />
                </label>
              </div>

              {tx.mergeKind === 'manual' && (
                <button
                  type="button"
                  onClick={async () => {
                    await onUnmerge(tx.id);
                    onClose();
                  }}
                  className="w-full py-2.5 px-3 rounded-2xl border border-amber-200 bg-amber-50/70 text-amber-900 text-xs font-medium flex items-center justify-center gap-1.5"
                >
                  <Unlink size={14} />
                  解除手动合并（还原为独立记录）
                </button>
              )}

              {mergeCandidates.length > 0 && (
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3">
                  <button
                    type="button"
                    onClick={() => setShowMergePicker((v) => !v)}
                    className="w-full flex items-center justify-between text-xs font-medium text-slate-700"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <GitMerge size={14} className="text-teal-700 dark:text-teal-400" />
                      手动合并重复账单（±2天内 {mergeCandidates.length} 笔）
                    </span>
                    <span className="text-teal-700 dark:text-teal-400">
                      {showMergePicker ? '收起' : '展开'}
                    </span>
                  </button>
                  {showMergePicker && (
                    <div className="mt-2.5 space-y-2">
                      {mergeCandidates.length > 5 && (
                        <input
                          type="text"
                          value={candSearch}
                          onChange={(e) => setCandSearch(e.target.value)}
                          placeholder="过滤候选商户或账户..."
                          className="w-full text-xs bg-white border border-slate-200 rounded-xl px-2.5 py-1.5"
                        />
                      )}
                      <div className="space-y-1.5 max-h-40 overflow-y-auto">
                        {mergeCandidates.map((cand) => (
                          <button
                            key={cand.id}
                            type="button"
                            onClick={async () => {
                              await onManualMerge(tx.id, cand.id);
                              onClose();
                            }}
                            className="w-full text-left bg-white border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs active:bg-teal-50"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-slate-800 truncate">
                                {cand.merchant}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {cand.dateOnly} · {cand.accountName} ({cand.sources.join('+')})
                              </div>
                            </div>
                            <span className="font-semibold tabular-nums text-slate-900 shrink-0">
                              {formatCents(cand.amountCents)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Project #Tags (#2) */}
          {tx.direction !== 'transfer' && (
            <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <Hash size={13} className="text-teal-700 dark:text-teal-400" />
                专项场景标签（#旅行 / #装修 / #出差）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {suggestedTags.map((tag) => {
                  const active = userTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`text-[11px] px-2.5 py-1 rounded-full border transition ${
                        active
                          ? 'bg-teal-700 text-white border-teal-700 font-medium'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      #{tag}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                  placeholder="输入新标签名（如：南京旅行）"
                  className="flex-1 text-xs bg-white border border-slate-200 rounded-xl px-2.5 py-1.5"
                />
                <button
                  type="button"
                  onClick={handleAddTag}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-medium"
                >
                  <Plus size={12} />
                  添加
                </button>
              </div>
            </div>
          )}

          {/* AA / Reimbursement Offset Link for Income / Refund */}
          {(tx.direction === 'income' || tx.direction === 'refund') &&
            offsetCandidates.length > 0 && (
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3 space-y-2">
                <div className="text-xs font-medium text-emerald-950">
                  关联冲抵某笔支出（AA 群收款 / 报销 / 退款）
                </div>
                <select
                  value={manualOffsetTargetId}
                  onChange={(e) => setManualOffsetTargetId(e.target.value)}
                  className="w-full text-xs bg-white border border-emerald-300 rounded-xl px-2.5 py-2 text-slate-800"
                >
                  <option value="">不关联（作为常规收入统计）</option>
                  {offsetCandidates.map((exp) => (
                    <option key={exp.id} value={exp.id}>
                      {exp.dateOnly} · {exp.merchant} ({formatCents(exp.amountCents)})
                    </option>
                  ))}
                </select>
              </div>
            )}

          {/* Category Picker */}
          {tx.direction !== 'transfer' && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-600">
                  分类（当前：{getCategoryName(categoryId, allCategories)}）
                </span>
                <div className="flex items-center gap-2">
                  {tx.manualCategoryId && (
                    <button
                      type="button"
                      onClick={async () => {
                        await onSave({
                          categoryId: tx.categoryId,
                          resetManualCategory: true,
                          note,
                          isFixedLarge: tx.direction === 'expense' ? isFixedLarge : undefined,
                          amortizeMonths:
                            tx.direction === 'expense'
                              ? amortizeMonths >= 2
                                ? amortizeMonths
                                : null
                              : undefined,
                          userTags,
                          reimbursable: tx.direction === 'expense' ? reimbursable : undefined,
                          rememberRule: false,
                          ruleKeyword,
                        });
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-teal-700 font-medium"
                    >
                      <RotateCcw size={11} />
                      恢复自动归类
                    </button>
                  )}
                  <span className="text-[11px] text-slate-400">
                    {tx.categoryOrigin === 'manual'
                      ? '手动指定'
                      : tx.categoryOrigin === 'user_rule'
                        ? '自定义规则'
                        : tx.categoryOrigin === 'builtin_rule'
                          ? '内置规则'
                          : '平台/默认'}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {selectableCats.map((cat) => {
                  const selected = cat.id === categoryId;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryId(cat.id)}
                      className={`flex flex-col items-center gap-1 py-2 px-1 rounded-xl border text-xs transition ${
                        selected
                          ? 'border-teal-600 bg-teal-50/70 text-teal-800 font-semibold'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      <CategoryBadge
                        categoryId={cat.id}
                        customCategories={allCategories}
                        size="sm"
                      />
                      <span className="truncate max-w-full">{cat.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Remember rule option when category changes */}
          {categoryChanged && tx.direction !== 'transfer' && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 space-y-2">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberRule}
                  onChange={(e) => setRememberRule(e.target.checked)}
                  className="mt-0.5 rounded text-teal-700 focus:ring-teal-600"
                />
                <div className="text-xs text-amber-950">
                  <div className="font-medium flex items-center gap-1">
                    <Sparkles size={13} className="text-amber-600" />
                    记住规则：今后匹配商户自动归入「
                    {getCategoryName(categoryId, allCategories)}」
                  </div>
                  <div className="text-amber-700 mt-0.5">
                    同时立即更新历史同类未手动指定分类的账单
                  </div>
                </div>
              </label>
              {rememberRule && (
                <div className="pl-6">
                  <input
                    type="text"
                    value={ruleKeyword}
                    onChange={(e) => setRuleKeyword(e.target.value)}
                    placeholder="匹配关键词（可缩短以覆盖更多门店）"
                    className="w-full text-xs bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-slate-800 focus:outline-none focus:border-teal-600"
                  />
                </div>
              )}
            </div>
          )}

          {/* Note */}
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">备注</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="补充说明（例如：和朋友AA、出差报销）"
              className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none focus:border-teal-600 focus:bg-white"
            />
          </div>

          {isManualOnly && (
            <div className="pt-1">
              {confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteManual(tx.id);
                      onClose();
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-semibold"
                  >
                    确认永久删除此笔手动记账
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-600 text-xs"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="w-full py-2.5 rounded-xl border border-rose-200 bg-rose-50/70 text-rose-600 text-xs font-medium flex items-center justify-center gap-1.5"
                >
                  <Trash2 size={14} />
                  删除此笔手动记账
                </button>
              )}
            </div>
          )}
        </div>

        <div className="px-5 pt-2 pb-3 border-t border-slate-100">
          <button
            type="button"
            disabled={saving}
            onClick={handleConfirm}
            className="w-full py-3 rounded-2xl bg-teal-700 text-white font-semibold text-sm flex items-center justify-center gap-1.5 active:scale-[0.99] transition disabled:opacity-60"
          >
            <Check size={17} />
            {saving ? '保存中...' : '保存修改'}
          </button>
        </div>
      </div>
    </div>
  );
}
