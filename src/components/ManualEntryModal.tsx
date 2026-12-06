import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { CATEGORIES } from '../core/categories';
import { formatDateTime, parseCents } from '../core/money';
import type { CategoryDef, Direction } from '../core/types';
import { CategoryBadge } from './CategoryBadge';

export function ManualEntryModal({
  existingAccounts = [],
  allCategories = CATEGORIES,
  onClose,
  onSubmit,
}: {
  existingAccounts?: string[];
  allCategories?: CategoryDef[];
  onClose: () => void;
  onSubmit: (input: {
    datetime: string;
    direction: Direction;
    amountCents: number;
    accountName: string;
    merchant: string;
    description: string;
    categoryId: string;
    note?: string;
  }) => Promise<void>;
}) {
  const nowStr = formatDateTime(new Date()).slice(0, 16);
  const [direction, setDirection] = useState<'expense' | 'income'>('expense');
  const [amountStr, setAmountStr] = useState('');
  const [datetimeLocal, setDatetimeLocal] = useState(nowStr.replace(' ', 'T'));
  const [accountName, setAccountName] = useState('现金');
  const [merchant, setMerchant] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('food');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const cats = allCategories.filter((c) => c.direction === direction || c.direction === 'both');

  const accountChips = useMemo(() => {
    const base = ['现金', '微信零钱', '支付宝'];
    for (const acc of existingAccounts) {
      if (acc && !base.includes(acc) && base.length < 6) {
        base.push(acc);
      }
    }
    return base;
  }, [existingAccounts]);

  const applyDateOffset = (daysBack: number) => {
    const d = new Date(Date.now() - daysBack * 86400000);
    setDatetimeLocal(formatDateTime(d).slice(0, 16).replace(' ', 'T'));
  };

  const handleDirectionChange = (d: 'expense' | 'income') => {
    setDirection(d);
    setCategoryId(d === 'expense' ? 'food' : 'other_income');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cents = Math.abs(parseCents(amountStr));
    if (cents <= 0) {
      setError('请输入大于 0 的金额');
      return;
    }
    setSaving(true);
    try {
      const dt = datetimeLocal.replace('T', ' ') + ':00';
      await onSubmit({
        datetime: dt,
        direction,
        amountCents: cents,
        accountName: accountName.trim() || '现金',
        merchant: merchant.trim() || (direction === 'expense' ? '日常支出' : '日常收入'),
        description: description.trim(),
        categoryId,
        note: note.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/45 backdrop-blur-[1px] md:p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg bg-white rounded-t-3xl md:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col safe-pb animate-sheet-up"
      >
        <div className="md:hidden w-10 h-1 bg-slate-200 rounded-full mx-auto mt-2.5" />
        <div className="flex items-center justify-between px-5 pt-3 pb-3 border-b border-slate-100">
          <h3 className="font-semibold text-base text-slate-900">快速记一笔</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-slate-400 hover:bg-slate-100"
          >
            <X size={20} />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-4">
          <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-2xl">
            <button
              type="button"
              onClick={() => handleDirectionChange('expense')}
              className={`py-2 rounded-xl text-sm font-medium transition ${
                direction === 'expense' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              支出
            </button>
            <button
              type="button"
              onClick={() => handleDirectionChange('income')}
              className={`py-2 rounded-xl text-sm font-medium transition ${
                direction === 'income' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-500'
              }`}
            >
              收入
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">金额（元）</label>
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={amountStr}
              onChange={(e) => {
                setAmountStr(e.target.value);
                setError('');
              }}
              placeholder="0.00"
              className="w-full text-3xl font-bold tabular-nums bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 focus:outline-none focus:border-teal-600 focus:bg-white"
              autoFocus
            />
            {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">分类</label>
            <div className="grid grid-cols-4 gap-2">
              {cats.map((cat) => {
                const selected = cat.id === categoryId;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryId(cat.id)}
                    className={`flex flex-col items-center gap-1 py-2 px-1 rounded-xl border text-xs transition ${
                      selected
                        ? 'border-teal-600 bg-teal-50/70 text-teal-800 font-semibold'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    <CategoryBadge categoryId={cat.id} customCategories={allCategories} size="sm" />
                    <span className="truncate max-w-full">{cat.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-slate-600">付款账户</label>
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {accountChips.slice(0, 4).map((acc) => (
                  <button
                    key={acc}
                    type="button"
                    onClick={() => setAccountName(acc)}
                    className={`text-[10px] px-2 py-0.5 rounded-full border shrink-0 ${
                      accountName === acc
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-slate-50 text-slate-600 border-slate-200'
                    }`}
                  >
                    {acc}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="text"
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder="现金"
              className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">商户/对象</label>
              <input
                type="text"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                placeholder="如：楼下餐馆"
                className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-600">时间</label>
                <div className="flex items-center gap-1">
                  {[
                    { label: '今天', d: 0 },
                    { label: '昨天', d: 1 },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => applyDateOffset(p.d)}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="datetime-local"
                value={datetimeLocal}
                onChange={(e) => setDatetimeLocal(e.target.value)}
                className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2.5 focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">说明</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="可选"
                className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">备注</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="可选"
                className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>
        </div>

        <div className="px-5 pt-2 pb-3 border-t border-slate-100">
          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 rounded-2xl bg-teal-700 text-white font-semibold text-sm active:scale-[0.99] transition disabled:opacity-60"
          >
            {saving ? '保存中...' : '保存记账'}
          </button>
        </div>
      </form>
    </div>
  );
}
