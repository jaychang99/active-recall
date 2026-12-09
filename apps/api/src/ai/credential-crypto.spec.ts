import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CredentialCryptoError, decryptCredential, encryptCredential, keyHint, loadMasterKey } from './credential-crypto';

const master = randomBytes(32);

describe('credential crypto', () => {
  it('round-trips a key for the same user and provider', () => {
    const ct = encryptCredential(master, 'user-a', 'anthropic', 'sk-ant-secret-1234');
    expect(ct.startsWith('v1:')).toBe(true);
    expect(ct).not.toContain('secret');
    expect(decryptCredential(master, 'user-a', 'anthropic', ct)).toBe('sk-ant-secret-1234');
  });

  it('uses a fresh IV every time', () => {
    expect(encryptCredential(master, 'u', 'openai', 'k')).not.toBe(encryptCredential(master, 'u', 'openai', 'k'));
  });

  it("refuses to decrypt a ciphertext under another user's or provider's identity", () => {
    const ct = encryptCredential(master, 'user-a', 'openai', 'sk-proj-abc');
    expect(() => decryptCredential(master, 'user-b', 'openai', ct)).toThrow(CredentialCryptoError);
    expect(() => decryptCredential(master, 'user-a', 'anthropic', ct)).toThrow(CredentialCryptoError);
    expect(() => decryptCredential(randomBytes(32), 'user-a', 'openai', ct)).toThrow(CredentialCryptoError);
  });

  it('rejects tampered or wiped ciphertexts', () => {
    const ct = encryptCredential(master, 'u', 'openai', 'sk-proj-abc');
    const parts = ct.split(':');
    parts[3] = Buffer.from('tampered').toString('base64');
    expect(() => decryptCredential(master, 'u', 'openai', parts.join(':'))).toThrow(CredentialCryptoError);
    expect(() => decryptCredential(master, 'u', 'openai', '')).toThrow(CredentialCryptoError);
  });

  it('loads only a 32-byte base64 master key', () => {
    expect(loadMasterKey(undefined)).toBeNull();
    expect(loadMasterKey('short')).toBeNull();
    expect(loadMasterKey(master.toString('base64'))?.equals(master)).toBe(true);
  });

  it('shows only the last four characters', () => {
    expect(keyHint('sk-ant-api03-xyzw')).toBe('…xyzw');
  });
});
