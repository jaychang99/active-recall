/**
 * Encryption for users' AI provider keys (AES-256-GCM).
 *
 * The 32-byte master key comes from `AI_CREDENTIALS_KEY` (base64) and never touches the database. Each ciphertext
 * carries `${userId}:${provider}` as associated data, so a row copied into another user's record (or relabelled as a
 * different provider) fails to decrypt instead of handing that user someone else's key.
 *
 * Stored format: `v1:<iv b64>:<tag b64>:<ciphertext b64>`.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const VERSION = 'v1';

export class CredentialCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CredentialCryptoError';
  }
}

/** Parses AI_CREDENTIALS_KEY; null when unset or malformed (AI features then report themselves unavailable). */
export function loadMasterKey(raw = process.env.AI_CREDENTIALS_KEY): Buffer | null {
  if (!raw) return null;
  const key = Buffer.from(raw.trim(), 'base64');
  return key.length === 32 ? key : null;
}

function aad(userId: string, provider: string) {
  return Buffer.from(`${userId}:${provider}`, 'utf8');
}

export function encryptCredential(masterKey: Buffer, userId: string, provider: string, plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', masterKey, iv);
  cipher.setAAD(aad(userId, provider));
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [VERSION, iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}

export function decryptCredential(masterKey: Buffer, userId: string, provider: string, stored: string): string {
  const [version, iv, tag, ct] = stored.split(':');
  if (version !== VERSION || !iv || !tag || ct === undefined) throw new CredentialCryptoError('Unreadable credential');
  try {
    const decipher = createDecipheriv('aes-256-gcm', masterKey, Buffer.from(iv, 'base64'));
    decipher.setAAD(aad(userId, provider));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    throw new CredentialCryptoError('Credential could not be decrypted');
  }
}

/** "…abcd" — the only part of a key the UI ever shows. */
export function keyHint(key: string): string {
  return `…${key.slice(-4)}`;
}
