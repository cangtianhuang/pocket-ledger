const BANK_NAME_TO_CODE: Record<string, string> = {
  招商银行: 'CMB',
  工商银行: 'ICBC',
  建设银行: 'CCB',
  农业银行: 'ABC',
  中国银行: 'BOC',
  交通银行: 'BOCOM',
  邮储银行: 'PSBC',
  中信银行: 'CITIC',
  浦发银行: 'SPDB',
  兴业银行: 'CIB',
  民生银行: 'CMBC',
  光大银行: 'CEB',
  平安银行: 'PAB',
  广发银行: 'CGB',
  北京银行: 'BOB',
};

export function extractBankAccount(
  rawMethod: string,
  channelFallback: 'wechat' | 'alipay'
): { accountName: string; bankKey?: string; promoNote?: string } {
  const cleaned = rawMethod.trim();
  const ampIdx = cleaned.indexOf('&');
  const mainPart = (ampIdx >= 0 ? cleaned.slice(0, ampIdx) : cleaned).trim();
  const promoNote = ampIdx >= 0 ? cleaned.slice(ampIdx + 1).trim() : undefined;

  if (!mainPart || mainPart === '/') {
    return {
      accountName: channelFallback === 'wechat' ? '微信零钱' : '支付宝余额',
      promoNote,
    };
  }

  if (mainPart === '零钱通') {
    return { accountName: '微信零钱通', promoNote };
  }
  if (mainPart === '零钱') {
    return { accountName: '微信零钱', promoNote };
  }
  if (mainPart === '余额宝') {
    return { accountName: '余额宝', promoNote };
  }
  if (mainPart === '花呗') {
    return { accountName: '花呗', promoNote };
  }

  // Match bank card pattern e.g. "招商银行储蓄卡(0000)" or "招商银行信用卡（1234）"
  const bankMatch = mainPart.match(/([\u4e00-\u9fa5]+银行).*?[（(](\d{4})[)）]/);
  if (bankMatch) {
    const bankName = bankMatch[1];
    const last4 = bankMatch[2];
    const code = BANK_NAME_TO_CODE[bankName] ?? bankName;
    return {
      accountName: `${bankName}(${last4})`,
      bankKey: `${code}:${last4}`,
      promoNote,
    };
  }

  return {
    accountName: mainPart,
    promoNote,
  };
}
