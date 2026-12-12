import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AI_EXPLAIN_PRESETS, codeChallengeFor, createCodeVerifier, splitAiRequest } from './ai';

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

describe('AI explain presets', () => {
  it('match the API prompt labels, so saved preset turns are recognised', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const prompts = readFileSync(join(__dirname, '../../api/src/ai/ai-prompts.ts'), 'utf8');
    for (const p of AI_EXPLAIN_PRESETS) expect(prompts).toContain(`${p.key}: {\n    label: '${p.label}',`);
  });

  it('splits a saved request into its preset and the learner\'s own words', () => {
    expect(splitAiRequest('[그래픽·표·차트로 부가 설명] 핸드셰이크를\n그림으로')).toEqual({ preset: AI_EXPLAIN_PRESETS[1], text: '핸드셰이크를\n그림으로' });
    expect(splitAiRequest('[헷갈리는 포인트·암기법]')).toEqual({ preset: AI_EXPLAIN_PRESETS[2], text: '' });
    // Only known labels count as presets; anything else is the learner's own text.
    expect(splitAiRequest('[참고] 왜?')).toEqual({ preset: null, text: '[참고] 왜?' });
    expect(splitAiRequest(null)).toEqual({ preset: null, text: '' });
  });
});
