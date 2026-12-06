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
  amountCents?: number;
  accountName?: string;
}

export interface ClassifyResult {
  categoryId: string;
  categoryOrigin: CategoryOrigin;
  matchedRuleAutoTags?: string[];
}

function matchRule(
  rule: CategoryRule,
  input: ClassifyInput,
  haystack: string
): boolean {
  if (!rule.enabled || !rule.keyword.trim()) return false;

  if (
    rule.minAmountCents !== undefined &&
    Math.abs(input.amountCents ?? 0) < rule.minAmountCents
  ) {
    return false;
  }
  if (
    rule.maxAmountCents !== undefined &&
    Math.abs(input.amountCents ?? 0) > rule.maxAmountCents
  ) {
    return false;
  }
  if (rule.accountKeyword?.trim()) {
    const acc = (input.accountName ?? '').toLowerCase();
    if (!acc.includes(rule.accountKeyword.trim().toLowerCase())) {
      return false;
    }
  }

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

  // 1. Evaluate matching user rule (also collects autoTags even when category is manually locked)
  const sortedRules = [...userRules].sort((a, b) => b.priority - a.priority);
  const autoTagSet = new Set<string>();
  let matchedUserCategory: string | undefined;

  for (const rule of sortedRules) {
    if (rule.direction && rule.direction !== effectiveDir) continue;
    if (matchRule(rule, input, haystack)) {
      if (!matchedUserCategory) matchedUserCategory = rule.categoryId;
      for (const t of rule.autoTags ?? []) {
        const clean = t.trim().replace(/^#/, '');
        if (clean) autoTagSet.add(clean);
      }
    }
  }

  const matchedRuleAutoTags =
    autoTagSet.size > 0 ? Array.from(autoTagSet) : undefined;

  if (input.manualCategoryId) {
    return {
      categoryId: input.manualCategoryId,
      categoryOrigin: 'manual',
      matchedRuleAutoTags,
    };
  }

  if (matchedUserCategory) {
    return {
      categoryId: matchedUserCategory,
      categoryOrigin: 'user_rule',
      matchedRuleAutoTags,
    };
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
