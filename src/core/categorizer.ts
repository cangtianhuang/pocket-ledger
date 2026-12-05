import {
  BUILTIN_KEYWORD_RULES,
  GENERIC_PLATFORM_FALLBACK_RULES,
  PLATFORM_CATEGORY_MAP,
} from './categories';
import type { CategoryOrigin, CategoryRule, Direction } from './types';

export interface ClassifyInput {
  direction: Direction;
  merchant: string;
  description: string;
  extraMatchText?: string;
  platformCategory?: string;
  manualCategoryId?: string;
}

export interface ClassifyResult {
  categoryId: string;
  categoryOrigin: CategoryOrigin;
}

function matchRule(rule: CategoryRule, haystack: string): boolean {
  if (!rule.enabled || !rule.keyword.trim()) return false;
  const target = haystack.toLowerCase();
  const kw = rule.keyword.trim();
  if (rule.matchType === 'exact') {
    return target === kw.toLowerCase();
  }
  if (rule.matchType === 'regex') {
    try {
      return new RegExp(kw, 'i').test(haystack);
    } catch {
      return false;
    }
  }
  return target.includes(kw.toLowerCase());
}

export function classifyTransaction(
  input: ClassifyInput,
  userRules: CategoryRule[]
): ClassifyResult {
  if (input.manualCategoryId) {
    return { categoryId: input.manualCategoryId, categoryOrigin: 'manual' };
  }

  if (input.direction === 'transfer') {
    return { categoryId: 'other_expense', categoryOrigin: 'fallback' };
  }

  const effectiveDir: 'expense' | 'income' =
    input.direction === 'income' ? 'income' : 'expense';

  const haystack = [
    input.merchant,
    input.description,
    input.extraMatchText ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  // 1. User-defined rules sorted by priority descending
  const sortedRules = [...userRules].sort((a, b) => b.priority - a.priority);
  for (const rule of sortedRules) {
    if (rule.direction && rule.direction !== effectiveDir) continue;
    if (matchRule(rule, haystack)) {
      return { categoryId: rule.categoryId, categoryOrigin: 'user_rule' };
    }
  }

  // 2. Built-in specific merchant keyword rules
  const lowerHaystack = haystack.toLowerCase();
  for (const rule of BUILTIN_KEYWORD_RULES) {
    if (rule.direction && rule.direction !== effectiveDir) continue;
    for (const kw of rule.keywords) {
      if (lowerHaystack.includes(kw.toLowerCase())) {
        return { categoryId: rule.categoryId, categoryOrigin: 'builtin_rule' };
      }
    }
  }

  // 3. Platform original category (Alipay, JD space-separated tags, generic CSV)
  if (effectiveDir === 'expense' && input.platformCategory) {
    const direct = PLATFORM_CATEGORY_MAP[input.platformCategory];
    if (direct) {
      return { categoryId: direct, categoryOrigin: 'platform' };
    }
    const tokens = input.platformCategory.split(/\s+/);
    for (const tk of tokens) {
      const mapped = PLATFORM_CATEGORY_MAP[tk];
      if (mapped) {
        return { categoryId: mapped, categoryOrigin: 'platform' };
      }
    }
  }

  // 4. Generic multi-business platform fallbacks (e.g. "（特约）美团")
  for (const rule of GENERIC_PLATFORM_FALLBACK_RULES) {
    if (rule.direction && rule.direction !== effectiveDir) continue;
    for (const kw of rule.keywords) {
      if (lowerHaystack.includes(kw.toLowerCase())) {
        return { categoryId: rule.categoryId, categoryOrigin: 'builtin_rule' };
      }
    }
  }

  // 5. Fallback
  return {
    categoryId: effectiveDir === 'income' ? 'other_income' : 'other_expense',
    categoryOrigin: 'fallback',
  };
}
