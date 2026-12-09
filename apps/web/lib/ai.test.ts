import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { codeChallengeFor, createCodeVerifier } from './ai';

describe('OpenRouter PKCE helpers', () => {
  it('derives the S256 challenge as base64url(sha256(verifier)) without padding', async () => {
    const verifier = createCodeVerifier();
    const challenge = await codeChallengeFor(verifier);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('creates unreserved-character verifiers within 43–128 chars', () => {
    const a = createCodeVerifier();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(createCodeVerifier()).not.toBe(a);
  });
});
