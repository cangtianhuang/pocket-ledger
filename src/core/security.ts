/**
 * Local-only WebCrypto primitives for AES-256-GCM encrypted `.plbak` backups
 * and salted PIN verification (zero network dependencies).
 */

export interface EncryptedBackupEnvelope {
  app: 'PocketLedger';
  encrypted: true;
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

const KDF_ITERATIONS = 150000;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations = KDF_ITERATIONS
): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptBackupPayload(
  plainJson: string,
  password: string
): Promise<string> {
  if (!password) {
    throw new Error('请设置备份加密口令');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt, KDF_ITERATIONS);
  const encryptedBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    new TextEncoder().encode(plainJson)
  );
  const envelope: EncryptedBackupEnvelope = {
    app: 'PocketLedger',
    encrypted: true,
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: KDF_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encryptedBuf)),
  };
  return JSON.stringify(envelope, null, 2);
}

export function isEncryptedBackup(text: string): boolean {
  try {
    const parsed = JSON.parse(text) as Partial<EncryptedBackupEnvelope>;
    return Boolean(
      parsed &&
        parsed.app === 'PocketLedger' &&
        parsed.encrypted === true &&
        typeof parsed.ciphertext === 'string'
    );
  } catch {
    return false;
  }
}

export async function decryptBackupPayload(
  envelopeJson: string,
  password: string
): Promise<string> {
  if (!password) {
    throw new Error('请输入加密备份的解压口令');
  }
  let parsed: Partial<EncryptedBackupEnvelope>;
  try {
    parsed = JSON.parse(envelopeJson) as Partial<EncryptedBackupEnvelope>;
  } catch {
    throw new Error('加密备份文件损坏（非有效 JSON）');
  }
  if (
    parsed.app !== 'PocketLedger' ||
    !parsed.encrypted ||
    !parsed.salt ||
    !parsed.iv ||
    !parsed.ciphertext
  ) {
    throw new Error('无效的加密备份格式');
  }

  try {
    const salt = fromBase64(parsed.salt);
    const iv = fromBase64(parsed.iv);
    const ciphertext = fromBase64(parsed.ciphertext);
    const key = await deriveAesKey(
      password,
      salt,
      parsed.iterations ?? KDF_ITERATIONS
    );
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    return new TextDecoder('utf-8').decode(new Uint8Array(decrypted));
  } catch {
    throw new Error('备份口令错误或加密数据已损坏');
  }
}

export async function hashPin(
  pin: string,
  existingSaltHex?: string
): Promise<{ pinHash: string; pinSalt: string }> {
  const saltBytes = existingSaltHex
    ? new Uint8Array(
        existingSaltHex.match(/.{2}/g)?.map((h) => parseInt(h, 16)) ?? []
      )
    : crypto.getRandomValues(new Uint8Array(16));
  const pinSalt = existingSaltHex ?? toHex(saltBytes);
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${pinSalt}:${pin}`)
  );
  return {
    pinHash: toHex(new Uint8Array(digest)),
    pinSalt,
  };
}

export async function verifyPin(
  pin: string,
  pinHash: string,
  pinSalt: string
): Promise<boolean> {
  const res = await hashPin(pin, pinSalt);
  return res.pinHash === pinHash;
}
