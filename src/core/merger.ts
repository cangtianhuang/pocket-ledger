import { classifyTransaction } from './categorizer';
import { addDays, diffDays, formatCents } from './money';
import {
  getSourceMeta,
  isBankSource,
  isCommerceSource,
  isWalletSource,
  SOURCE_CATALOG,
} from './sources';
import type {
  BillSource,
  CategoryRule,
  SourceRecord,
  SuspectPair,
  Transaction,
  TxOverride,
} from './types';

function charOverlapScore(a: string, b: string): number {
  if (!a || !b) return 0;
  const cleanA = a.replace(/[\s()（）【】\-_*·]/g, '').toLowerCase();
  const cleanB = b.replace(/[\s()（）【】\-_*·]/g, '').toLowerCase();
  if (!cleanA || !cleanB) return 0;
  if (cleanA.includes(cleanB) || cleanB.includes(cleanA)) return 100;

  const bigramsA = new Set<string>();
  for (let i = 0; i < cleanA.length - 1; i++) {
    bigramsA.add(cleanA.slice(i, i + 2));
  }
  let hits = 0;
  for (let i = 0; i < cleanB.length - 1; i++) {
    if (bigramsA.has(cleanB.slice(i, i + 2))) hits++;
  }
  return hits * 10;
}

function secondsApart(dtA: string, dtB: string): number {
  const tA = Date.parse(dtA.replace(' ', 'T') + 'Z');
  const tB = Date.parse(dtB.replace(' ', 'T') + 'Z');
  if (!Number.isFinite(tA) || !Number.isFinite(tB)) return Infinity;
  return Math.abs(tA - tB) / 1000;
}

export interface ReconcileStats {
  transactions: Transaction[];
  mergedPairsCount: number;
  refundLinkedCount: number;
  suspectPairs: SuspectPair[];
}

/**
 * Pure, idempotent 3-tier ledger reconciliation:
 *   Stage 0: Commerce platform <-> Wallet
 *   Stage 1A: Credit repayments <-> Bank debit
 *   Stage 1B & 2: 1:1 & N:1 Wallet/Commerce <-> Bank
 *   Stage 3: User manual merges & AA/reimbursement offsets
 *   Stage 4: Refund linkage & net spending calculation
 *   Stage 5: Suspect near-amount duplicate detection
 */
export function reconcileLedger(
  sourceRecords: SourceRecord[],
  userRules: CategoryRule[] = [],
  overrides: TxOverride[] = []
): ReconcileStats {
  const overrideById = new Map<string, TxOverride>();
  const dismissedSuspectKeys = new Set<string>();
  for (const ov of overrides) {
    overrideById.set(ov.id, ov);
    for (const k of ov.dismissedSuspectKeys ?? []) {
      dismissedSuspectKeys.add(k);
    }
  }

  // Deterministic ordering guarantees import-order independence
  const sorted = [...sourceRecords].sort((a, b) => {
    if (a.dateOnly !== b.dateOnly) return a.dateOnly.localeCompare(b.dateOnly);
    if (a.datetime !== b.datetime) return a.datetime.localeCompare(b.datetime);
    return a.fingerprint.localeCompare(b.fingerprint);
  });

  // =========================================================================
  // Stage 0: Commerce Platform <-> Wallet
  // =========================================================================
  const commerceViaWallet = sorted.filter(
    (r) =>
      isCommerceSource(r.source) &&
      Boolean(r.walletChannel) &&
      (r.direction === 'expense' || r.direction === 'refund')
  );
  const walletAll = sorted.filter(
    (r) =>
      isWalletSource(r.source) &&
      (r.direction === 'expense' || r.direction === 'refund')
  );

  const absorbedByWallet = new Set<string>();
  const walletToCommerce = new Map<string, SourceRecord>();
  let mergedPairsCount = 0;

  for (const c of commerceViaWallet) {
    let bestWallet: SourceRecord | null = null;
    let bestScore = -1;
    const hints = SOURCE_CATALOG[c.source]?.platformHints ?? [];

    for (const w of walletAll) {
      if (walletToCommerce.has(w.fingerprint)) continue;
      if (c.walletChannel !== 'any_online' && c.walletChannel !== w.source) continue;
      if (w.direction !== c.direction) continue;
      if (w.amountCents !== c.amountCents) continue;

      const dDiff = Math.abs(diffDays(w.dateOnly, c.dateOnly));
      if (dDiff > 1) continue;

      const secDiff = secondsApart(w.datetime, c.datetime);
      const secScore = secDiff <= 5 ? 120 : secDiff <= 120 ? 80 : secDiff <= 3600 ? 30 : 0;

      const walletHay = `${w.counterparty} ${w.description}`;
      const platformHint = hints.some((h) => walletHay.includes(h)) ? 100 : 0;
      const textScore = charOverlapScore(walletHay, `${c.counterparty} ${c.description}`);
      const totalScore = secScore + platformHint + textScore - dDiff * 20;

      if (platformHint === 0 && secDiff > 300 && textScore < 20) continue;

      if (totalScore > bestScore) {
        bestScore = totalScore;
        bestWallet = w;
      }
    }

    if (bestWallet) {
      absorbedByWallet.add(c.fingerprint);
      walletToCommerce.set(bestWallet.fingerprint, c);
      mergedPairsCount++;
    }
  }

  // =========================================================================
  // Stage 1A: Credit Repayment Deduplication (Meituan Yuefu / JD Baitiao)
  // =========================================================================
  const repayments = sorted.filter(
    (r) => r.isCreditRepayment && Boolean(r.bankKey)
  );
  const bankRecords = sorted.filter(
    (r) =>
      isBankSource(r.source) &&
      Boolean(r.bankKey) &&
      (r.direction === 'expense' || r.direction === 'refund')
  );

  const consumedBank = new Set<string>();
  const repaymentToBank = new Map<string, SourceRecord>();

  for (const dayOffset of [0, 1]) {
    for (const rep of repayments) {
      if (repaymentToBank.has(rep.fingerprint)) continue;
      const targetDate = dayOffset === 0 ? rep.dateOnly : addDays(rep.dateOnly, 1);

      const bankMatch = bankRecords.find(
        (b) =>
          !consumedBank.has(b.fingerprint) &&
          b.direction === 'expense' &&
          b.bankKey === rep.bankKey &&
          b.amountCents === rep.amountCents &&
          b.dateOnly === targetDate
      );

      if (bankMatch) {
        consumedBank.add(bankMatch.fingerprint);
        repaymentToBank.set(rep.fingerprint, bankMatch);
        mergedPairsCount++;
      }
    }
  }

  // =========================================================================
  // Stage 1B & Stage 2: 1:1 and N:1 Bank Reconciliation (Wallet/Commerce <-> Bank)
  // =========================================================================
  const bankEligibleRecords = sorted.filter(
    (r) =>
      !absorbedByWallet.has(r.fingerprint) &&
      (isWalletSource(r.source) || isCommerceSource(r.source)) &&
      Boolean(r.bankKey) &&
      (r.direction === 'expense' || r.direction === 'refund')
  );

  const matchedToBank = new Map<string, SourceRecord[]>();
  const matchedToBankSet = new Set<string>();

  for (const dayOffset of [0, 1]) {
    for (const w of bankEligibleRecords) {
      if (matchedToBankSet.has(w.fingerprint)) continue;
      const targetBankDate = dayOffset === 0 ? w.dateOnly : addDays(w.dateOnly, 1);

      const commerceExtra = walletToCommerce.get(w.fingerprint);
      const matchText = commerceExtra
        ? `${w.counterparty} ${w.description} ${commerceExtra.counterparty} ${commerceExtra.description}`
        : `${w.counterparty} ${w.description}`;
      const hints = SOURCE_CATALOG[w.source]?.platformHints ?? [];

      let bestBank: SourceRecord | null = null;
      let bestScore = -1;

      for (const b of bankRecords) {
        if (consumedBank.has(b.fingerprint)) continue;
        if (b.bankKey !== w.bankKey) continue;
        if (b.direction !== w.direction) continue;
        if (b.amountCents !== w.amountCents) continue;
        if (b.dateOnly !== targetBankDate) continue;

        let score = charOverlapScore(matchText, b.counterparty);
        if (hints.some((h) => b.counterparty.includes(h))) score += 40;
        if (score > bestScore) {
          bestScore = score;
          bestBank = b;
        }
      }

      if (bestBank) {
        matchedToBankSet.add(w.fingerprint);
        consumedBank.add(bestBank.fingerprint);
        matchedToBank.set(w.fingerprint, [bestBank]);
        mergedPairsCount++;
      }
    }
  }

  // Stage 2: N-to-1 combined checkout matching
  const checkoutGroups = new Map<string, SourceRecord[]>();
  for (const w of bankEligibleRecords) {
    if (matchedToBankSet.has(w.fingerprint)) continue;
    if (w.direction !== 'expense') continue;
    const key = `${w.source}|${w.bankKey}|${w.datetime}`;
    const list = checkoutGroups.get(key) ?? [];
    list.push(w);
    checkoutGroups.set(key, list);
  }

  for (const dayOffset of [0, 1]) {
    for (const [, group] of checkoutGroups) {
      if (group.length < 2) continue;
      if (group.some((item) => matchedToBankSet.has(item.fingerprint))) continue;

      const totalCents = group.reduce((acc, item) => acc + item.amountCents, 0);
      const groupDate = group[0].dateOnly;
      const targetBankDate = dayOffset === 0 ? groupDate : addDays(groupDate, 1);

      const bankMatch = bankRecords.find(
        (b) =>
          !consumedBank.has(b.fingerprint) &&
          b.bankKey === group[0].bankKey &&
          b.direction === 'expense' &&
          b.amountCents === totalCents &&
          b.dateOnly === targetBankDate
      );

      if (bankMatch) {
        consumedBank.add(bankMatch.fingerprint);
        for (const item of group) {
          matchedToBankSet.add(item.fingerprint);
          matchedToBank.set(item.fingerprint, [bankMatch]);
        }
        mergedPairsCount++;
      }
    }
  }

  // =========================================================================
  // Build unified Transaction list
  // =========================================================================
  const transactions: Transaction[] = [];
  const byFingerprint = new Map<string, Transaction>();
  const byWeChatMerchantOrder = new Map<string, Transaction>();
  const byJdTxId = new Map<string, Transaction[]>();
  const byMeituanOrderRef = new Map<string, Transaction[]>();

  for (const r of sorted) {
    if (absorbedByWallet.has(r.fingerprint)) continue;
    if (isBankSource(r.source) && consumedBank.has(r.fingerprint)) continue;

    const commerceExtra = walletToCommerce.get(r.fingerprint);
    const repBank = repaymentToBank.get(r.fingerprint);
    const linkedBanks = matchedToBank.get(r.fingerprint) ?? (repBank ? [repBank] : []);

    const isNTo1 =
      linkedBanks.length > 0 &&
      !repBank &&
      (() => {
        const key = `${r.source}|${r.bankKey}|${r.datetime}`;
        const grp = checkoutGroups.get(key);
        return Boolean(grp && grp.length >= 2 && matchedToBankSet.has(r.fingerprint));
      })();

    const sources: BillSource[] = [r.source];
    const sourceFingerprints: string[] = [r.fingerprint];
    const batchIds = new Set<string>([r.batchId]);
    const tags: string[] = [];

    let merchant = r.counterparty;
    let description = r.description;
    let platformCategory = r.platformCategory;
    let secondaryChannelInfo: string | undefined;

    if (commerceExtra) {
      sources.push(commerceExtra.source);
      sourceFingerprints.push(commerceExtra.fingerprint);
      batchIds.add(commerceExtra.batchId);

      // Upgrade generic wallet merchant with detailed commerce item title
      merchant = commerceExtra.counterparty;
      description = commerceExtra.description || r.description;
      if (commerceExtra.platformCategory) {
        platformCategory = commerceExtra.platformCategory;
      }
      if (commerceExtra.promoNote) {
        tags.push(commerceExtra.promoNote);
      }
      secondaryChannelInfo = `${getSourceMeta(commerceExtra.source).name}明细 ↔ ${
        getSourceMeta(r.source).name
      }`;
    }

    if (linkedBanks.length > 0) {
      const bankRec = linkedBanks[0];
      const bankLabel = getSourceMeta(bankRec.source).name;
      sources.push(bankRec.source);
      sourceFingerprints.push(bankRec.fingerprint);
      batchIds.add(bankRec.batchId);

      if (r.isFamilyCard) {
        merchant = bankRec.counterparty;
        description = r.description ? `亲情卡 · ${r.description}` : '支付宝亲情卡';
        tags.push('亲情卡');
        secondaryChannelInfo = `${getSourceMeta(r.source).name}(${r.counterparty}) ↔ ${bankLabel}(${bankRec.counterparty})`;
      } else if (repBank) {
        secondaryChannelInfo = `${
          r.source === 'meituan' ? '美团还款' : '白条还款'
        } ↔ ${bankLabel}(${bankRec.counterparty}) [已消重]`;
      } else if (r.source === 'jd' && r.txType === '京东平台商户' && bankRec.counterparty) {
        description = merchant;
        merchant = bankRec.counterparty;
        secondaryChannelInfo = `京东明细 ↔ ${bankLabel}(${bankRec.counterparty})`;
      } else {
        const prefix = secondaryChannelInfo
          ? `${secondaryChannelInfo} ↔ `
          : `${getSourceMeta(r.source).name}明细 ↔ `;
        secondaryChannelInfo = `${prefix}${bankLabel}(${bankRec.counterparty})${
          isNTo1 ? ' [合并扣款]' : ''
        }`;
      }
    } else if (r.isFamilyCard) {
      tags.push('亲情卡');
    }

    if (r.promoNote) tags.push(r.promoNote);
    if (r.source === 'manual') tags.push('手动记账');

    const ov = overrideById.get(r.fingerprint);
    const manualCategoryId = ov?.manualCategoryId;

    const classified = classifyTransaction(
      {
        direction: r.direction,
        merchant,
        description,
        extraMatchText: linkedBanks[0]?.counterparty,
        platformCategory,
        manualCategoryId,
        amountCents: r.amountCents,
        accountName: r.accountName,
      },
      userRules
    );

    const userTags = Array.from(
      new Set([...(ov?.userTags ?? []), ...(classified.matchedRuleAutoTags ?? [])])
    );
    const reimbursable = Boolean(ov?.reimbursable || userTags.includes('待报销'));
    const amortizeMonths =
      ov?.amortizeMonths && ov.amortizeMonths >= 2 ? ov.amortizeMonths : undefined;

    const mergeKind: Transaction['mergeKind'] =
      r.source === 'manual'
        ? 'manual'
        : commerceExtra && linkedBanks.length > 0
          ? '3tier'
          : linkedBanks.length > 0
            ? isNTo1
              ? 'n_to_1'
              : '1to1'
            : commerceExtra
              ? '1to1'
              : 'single';

    const tx: Transaction = {
      id: r.fingerprint,
      primaryFingerprint: r.fingerprint,
      sourceFingerprints,
      sources,
      batchIds: Array.from(batchIds),
      datetime: r.datetime,
      dateOnly: r.dateOnly,
      direction: r.direction,
      amountCents: r.amountCents,
      refundedAmountCents: 0,
      linkedRefundIds: [],
      accountName: r.accountName,
      bankKey: r.bankKey,
      merchant,
      description,
      secondaryChannelInfo,
      categoryId: classified.categoryId,
      categoryOrigin: classified.categoryOrigin,
      manualCategoryId,
      note: ov?.note ?? '',
      tags,
      userTags,
      isFixedLarge: ov?.isFixedLarge ?? false,
      amortizeMonths,
      reimbursable,
      mergeKind,
    };

    transactions.push(tx);
    for (const fp of sourceFingerprints) {
      byFingerprint.set(fp, tx);
    }
    if (r.source === 'wechat' && r.merchantOrderId) {
      byWeChatMerchantOrder.set(`wechat_merchant:${r.merchantOrderId}`, tx);
    }
    if (r.source === 'jd' && r.txId && r.direction === 'expense') {
      const list = byJdTxId.get(r.txId) ?? [];
      list.push(tx);
      byJdTxId.set(r.txId, list);
    }
    if (r.source === 'meituan' && r.merchantOrderId && r.direction === 'expense') {
      const mtList = byMeituanOrderRef.get(r.merchantOrderId) ?? [];
      mtList.push(tx);
      byMeituanOrderRef.set(r.merchantOrderId, mtList);
    }
  }

  // =========================================================================
  // Stage 3: Apply Manual Merges (manualMergeTargetId) with cycle/chain resolution
  // =========================================================================
  const txById = new Map(transactions.map((t) => [t.id, t]));
  const mergeTargetMap = new Map<string, string>();
  for (const ov of overrides) {
    if (ov.manualMergeTargetId && ov.manualMergeTargetId !== ov.id) {
      mergeTargetMap.set(ov.id, ov.manualMergeTargetId);
    }
  }

  const resolveMergeRoot = (startId: string): string => {
    let curr = startId;
    const visited = new Set<string>([curr]);
    while (mergeTargetMap.has(curr)) {
      const next = mergeTargetMap.get(curr)!;
      if (visited.has(next) || !txById.has(next)) break;
      visited.add(next);
      curr = next;
    }
    return curr;
  };

  const manuallyRemovedIds = new Set<string>();

  for (const ov of overrides) {
    if (!ov.manualMergeTargetId || ov.id === ov.manualMergeTargetId) continue;
    const srcTxRaw = txById.get(ov.id);
    const rootTargetId = resolveMergeRoot(ov.manualMergeTargetId);
    const targetTxRaw = txById.get(rootTargetId);
    if (
      !srcTxRaw ||
      !targetTxRaw ||
      srcTxRaw.id === targetTxRaw.id ||
      manuallyRemovedIds.has(srcTxRaw.id) ||
      manuallyRemovedIds.has(targetTxRaw.id)
    ) {
      continue;
    }

    // Canonicalize Bank vs Wallet/Commerce merge: keep richer non-bank record as primary
    // while adopting the bank's settled debit amount.
    const srcIsStandaloneBank =
      srcTxRaw.sources.length === 1 && isBankSource(srcTxRaw.sources[0]);
    const targetIsStandaloneBank =
      targetTxRaw.sources.length === 1 && isBankSource(targetTxRaw.sources[0]);
    const shouldSwap = targetIsStandaloneBank && !srcIsStandaloneBank;

    const targetTx = shouldSwap ? srcTxRaw : targetTxRaw;
    const srcTx = shouldSwap ? targetTxRaw : srcTxRaw;

    manuallyRemovedIds.add(srcTx.id);
    for (const s of srcTx.sources) {
      if (!targetTx.sources.includes(s)) targetTx.sources.push(s);
    }
    for (const fp of srcTx.sourceFingerprints) {
      if (!targetTx.sourceFingerprints.includes(fp)) targetTx.sourceFingerprints.push(fp);
      byFingerprint.set(fp, targetTx);
    }
    for (const bid of srcTx.batchIds) {
      if (!targetTx.batchIds.includes(bid)) targetTx.batchIds.push(bid);
    }
    if (srcTx.sources.some((s) => isBankSource(s)) && srcTx.amountCents !== targetTx.amountCents) {
      const diff = targetTx.amountCents - srcTx.amountCents;
      targetTx.amountCents = srcTx.amountCents;
      if (diff > 0) targetTx.tags.push(`实扣少${formatCents(diff)}`);
    }
    targetTx.secondaryChannelInfo = [
      targetTx.secondaryChannelInfo,
      `手动合并(${srcTx.merchant} ${formatCents(srcTx.amountCents)})`,
    ]
      .filter(Boolean)
      .join(' · ');
    targetTx.mergeKind = 'manual';
    mergedPairsCount++;
  }

  const activeTxs = transactions.filter((t) => !manuallyRemovedIds.has(t.id));

  // =========================================================================
  // Stage 3B & 4: Manual AA/Reimbursement Offsets + Automatic Refund Linkage
  // =========================================================================
  const rawByFp = new Map(sorted.map((r) => [r.fingerprint, r]));
  const activeTxById = new Map(activeTxs.map((t) => [t.id, t]));
  const expenses = activeTxs.filter((t) => t.direction === 'expense');
  const refunds = activeTxs.filter((t) => t.direction === 'refund');
  let refundLinkedCount = 0;

  for (const ov of overrides) {
    if (!ov.manualOffsetTargetId) continue;
    const offsetTx = activeTxById.get(ov.id);
    const targetExp = activeTxById.get(ov.manualOffsetTargetId);
    if (!offsetTx || !targetExp || targetExp.direction !== 'expense') continue;
    if (offsetTx.direction !== 'income' && offsetTx.direction !== 'refund') continue;

    targetExp.refundedAmountCents += offsetTx.amountCents;
    targetExp.linkedRefundIds.push(offsetTx.id);
    offsetTx.linkedExpenseId = targetExp.id;
    offsetTx.manualOffsetTargetId = targetExp.id;
    if (!offsetTx.tags.includes('已冲抵支出')) offsetTx.tags.push('已冲抵支出');
    refundLinkedCount++;
  }

  for (const refund of refunds) {
    if (refund.linkedExpenseId) continue;
    const rawRefund = rawByFp.get(refund.primaryFingerprint);
    let matchedExpense: Transaction | undefined;

    if (rawRefund?.linkedParentFingerprint) {
      if (rawRefund.linkedParentFingerprint.startsWith('jd_tx:')) {
        const jdTxId = rawRefund.linkedParentFingerprint.slice('jd_tx:'.length);
        const candidates = (byJdTxId.get(jdTxId) ?? []).filter(
          (e) => !manuallyRemovedIds.has(e.id) && e.amountCents - e.refundedAmountCents >= refund.amountCents
        );
        matchedExpense = candidates[0];
      } else if (rawRefund.linkedParentFingerprint.startsWith('mt_order:')) {
        const candidates = (byMeituanOrderRef.get(rawRefund.linkedParentFingerprint) ?? []).filter(
          (e) =>
            !manuallyRemovedIds.has(e.id) &&
            e.amountCents - e.refundedAmountCents >= refund.amountCents
        );
        matchedExpense = candidates[0];
      } else {
        const candidate =
          byFingerprint.get(rawRefund.linkedParentFingerprint) ??
          byWeChatMerchantOrder.get(rawRefund.linkedParentFingerprint);
        if (
          candidate &&
          !manuallyRemovedIds.has(candidate.id) &&
          candidate.direction === 'expense' &&
          candidate.amountCents - candidate.refundedAmountCents >= refund.amountCents
        ) {
          matchedExpense = candidate;
        }
      }
    }

    if (!matchedExpense) {
      let bestScore = -1;
      for (const exp of expenses) {
        const remaining = exp.amountCents - exp.refundedAmountCents;
        if (remaining < refund.amountCents) continue;

        const days = diffDays(exp.dateOnly, refund.dateOnly);
        if (days < 0 || days > 90) continue;

        const rawExp = rawByFp.get(exp.primaryFingerprint);
        const sameChannel =
          exp.sources.some((s) => refund.sources.includes(s)) ||
          (exp.bankKey && exp.bankKey === refund.bankKey);
        if (!sameChannel) continue;

        const nameScore = charOverlapScore(
          `${exp.merchant} ${exp.description}`,
          `${refund.merchant} ${refund.description}`
        );
        const sameExactAmount = remaining === refund.amountCents ? 40 : 0;
        const statusHint =
          rawExp?.status && /退款|交易关闭/.test(rawExp.status) ? 55 : 0;

        if (nameScore === 0 && statusHint === 0 && sameExactAmount === 0) continue;

        const totalScore = nameScore + sameExactAmount + statusHint - days * 0.5;
        if (totalScore > bestScore) {
          bestScore = totalScore;
          matchedExpense = exp;
        }
      }
    }

    if (matchedExpense) {
      matchedExpense.refundedAmountCents += refund.amountCents;
      matchedExpense.linkedRefundIds.push(refund.id);
      refund.linkedExpenseId = matchedExpense.id;
      if (refund.categoryOrigin !== 'manual') {
        refund.categoryId = matchedExpense.categoryId;
        refund.categoryOrigin = matchedExpense.categoryOrigin;
      }
      refundLinkedCount++;
    }
  }

  // =========================================================================
  // Stage 5: Detect Suspect Near-Amount Duplicates (e.g. bank random discount)
  // =========================================================================
  const suspectPairs: SuspectPair[] = [];
  const unmergedWalletTxs = activeTxs.filter(
    (t) =>
      t.direction === 'expense' &&
      Boolean(t.bankKey) &&
      !t.sources.some((s) => isBankSource(s))
  );
  const standaloneBankTxs = activeTxs.filter(
    (t) =>
      t.direction === 'expense' &&
      t.sources.length === 1 &&
      isBankSource(t.sources[0])
  );

  const usedSuspectBank = new Set<string>();
  for (const wTx of unmergedWalletTxs) {
    for (const bTx of standaloneBankTxs) {
      if (usedSuspectBank.has(bTx.id)) continue;
      if (wTx.bankKey !== bTx.bankKey) continue;
      const dDiff = diffDays(wTx.dateOnly, bTx.dateOnly);
      if (dDiff < 0 || dDiff > 1) continue;

      const diffCents = Math.abs(wTx.amountCents - bTx.amountCents);
      const maxAllowedDiff = Math.max(1000, Math.round(wTx.amountCents * 0.12));
      if (diffCents === 0 || diffCents > maxAllowedDiff) continue;

      const pairKey = `${wTx.id}::${bTx.id}`;
      if (dismissedSuspectKeys.has(pairKey)) continue;

      usedSuspectBank.add(bTx.id);
      suspectPairs.push({
        id: pairKey,
        walletTxId: wTx.id,
        walletMerchant: wTx.merchant,
        walletDateOnly: wTx.dateOnly,
        walletAmountCents: wTx.amountCents,
        cmbFingerprint: bTx.primaryFingerprint,
        cmbMerchant: bTx.merchant,
        cmbDateOnly: bTx.dateOnly,
        cmbAmountCents: bTx.amountCents,
        diffCents,
        bankAccountName: bTx.accountName,
      });
      break;
    }
  }

  activeTxs.sort((a, b) => {
    if (a.datetime !== b.datetime) return b.datetime.localeCompare(a.datetime);
    return b.id.localeCompare(a.id);
  });

  return {
    transactions: activeTxs,
    mergedPairsCount,
    refundLinkedCount,
    suspectPairs,
  };
}
