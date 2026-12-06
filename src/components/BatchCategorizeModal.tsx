import { useMemo, useState } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import { groupFallbackMerchants, type FallbackMerchantGroup } from '../core/analytics';
import { CATEGORIES } from '../core/categories';
import { formatCents } from '../core/money';
import type { CategoryDef, Transaction } from '../core/types';
import { CategoryBadge } from './CategoryBadge';

export function BatchCategorizeModal({
  transactions,
  allCategories = CATEGORIES,
  onClose,
  onApplyMerchant,
}: {
  transactions: Transaction[];
  allCategories?: CategoryDef[];
  onClose: () => void;
  onApplyMerchant: (
    merchant: string,
    categoryId: string,
    direction: 'expense' | 'income'
  ) => Promise<void>;
}) {
  const [busyMerchant, setBusyMerchant] = useState<string | null>(null);
  const [selectedMerchant, setSelectedMerchant] = useState<string | null>(null);

  const groups = useMemo<FallbackMerchantGroup[]>(
    () => groupFallbackMerchants(transactions),
    [transactions]
  );

  const activeGroup =
    groups.find((g) => `${g.direction}::${g.merchant}` === selectedMerchant) ??
    groups[0] ??
    null;

  const handlePickCategory = async (group: FallbackMerchantGroup, categoryId: string) => {
    setBusyMerchant(group.merchant);
    try {
      await onApplyMerchant(group.merchant, categoryId, group.direction);
      setSelectedMerchant(null);
    } finally {
      setBusyMerchant(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/45 backdrop-blur-[1px] md:p-4">
      <div className="w-full max-w-lg bg-white rounded-t-3xl md:rounded-3xl shadow-2xl max-h-[88vh] flex flex-col safe-pb animate-sheet-up">
        <div className="md:hidden w-10 h-1 bg-slate-200 rounded-full mx-auto mt-2.5" />
        <div className="flex items-center justify-between px-5 pt-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Sparkles size={18} className="text-amber-600" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                批量归类商户（{groups.length} 组）
              </h3>
              <p className="text-[11px] text-slate-400">
                选择分类后将同步更新同商户历史记录并保存为规则
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-slate-400 hover:bg-slate-100"
            aria-label="关闭"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto px-4 py-3 space-y-3">
          {groups.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <div className="w-11 h-11 rounded-full bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center">
                <Check size={22} />
              </div>
              <div className="text-sm font-medium text-slate-700">暂无待归类商户</div>
            </div>
          ) : (
            groups.map((grp) => {
              const key = `${grp.direction}::${grp.merchant}`;
              const expanded =
                activeGroup &&
                `${activeGroup.direction}::${activeGroup.merchant}` === key;
              const cats = allCategories.filter(
                (c) => c.direction === grp.direction || c.direction === 'both'
              );

              return (
                <div
                  key={key}
                  className={`rounded-2xl border transition ${
                    expanded ? 'border-teal-600 bg-teal-50/20' : 'border-slate-200 bg-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedMerchant(key)}
                    className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {grp.merchant}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {grp.direction === 'income' ? '收入' : '支出'} · 共 {grp.count} 笔
                      </div>
                    </div>
                    <div className="text-sm font-bold tabular-nums text-slate-900 shrink-0">
                      {formatCents(grp.totalCents)}
                    </div>
                  </button>

                  {expanded && (
                    <div className="px-3 pb-3 pt-2 border-t border-slate-100 grid grid-cols-4 gap-1.5">
                      {cats.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          disabled={busyMerchant === grp.merchant}
                          onClick={() => handlePickCategory(grp, cat.id)}
                          className="flex flex-col items-center gap-1 py-2 px-1 rounded-xl border border-slate-200 bg-white text-[11px] text-slate-700 active:scale-95 transition"
                        >
                          <CategoryBadge categoryId={cat.id} customCategories={allCategories} size="sm" />
                          <span className="truncate max-w-full">{cat.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
