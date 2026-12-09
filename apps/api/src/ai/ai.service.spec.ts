import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { EssayQuestion } from '@recall/contracts';
import { assertTenantScoped } from '../prisma/tenant-guard';
import type { PrismaService } from '../prisma/prisma.service';
import { AiService } from './ai.service';

type Row = Record<string, unknown>;

/** In-memory stand-in for the two models AiService touches. Every call passes through the real tenant guard check. */
function fakePrisma() {
  const tables: Record<string, Row[]> = { AiCredential: [], Question: [] };
  const matches = (row: Row, where: Row = {}) =>
    Object.entries(where).every(([k, v]) => {
      if (k.includes('_') && typeof v === 'object' && v) return Object.entries(v as Row).every(([kk, vv]) => row[kk] === vv);
      return v === null ? row[k] == null : row[k] === v;
    });
  const model = (name: string) => ({
    findMany: async (args: { where?: Row } = {}) => { assertTenantScoped(name, 'findMany', args); return tables[name]!.filter((r) => matches(r, args.where)); },
    findFirst: async (args: { where?: Row; orderBy?: unknown } = {}) => { assertTenantScoped(name, 'findFirst', args); return tables[name]!.find((r) => matches(r, args.where)) ?? null; },
    count: async (args: { where?: Row } = {}) => { assertTenantScoped(name, 'count', args); return tables[name]!.filter((r) => matches(r, args.where)).length; },
    updateMany: async (args: { where?: Row; data: Row }) => {
      assertTenantScoped(name, 'updateMany', args);
      const hit = tables[name]!.filter((r) => matches(r, args.where));
      hit.forEach((r) => Object.assign(r, args.data, { updatedAt: new Date() }));
      return { count: hit.length };
    },
    upsert: async (args: { where: Row; create: Row; update: Row }) => {
      assertTenantScoped(name, 'upsert', args);
      const found = tables[name]!.find((r) => matches(r, args.where));
      if (found) return Object.assign(found, args.update, { updatedAt: new Date() });
      const row = { id: `id${tables[name]!.length + 1}`, model: null, lastUsedAt: null, deletedAt: null, createdAt: new Date(), updatedAt: new Date(), ...args.create };
      tables[name]!.push(row);
      return row;
    },
  });
  const client = { aiCredential: model('AiCredential'), question: model('Question') } as Record<string, unknown>;
  client.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => fn(client);
  return { prisma: client as unknown as PrismaService, tables };
}

interface Call { url: string; headers: Record<string, string>; body: unknown }
function fakeFetch(reply: (url: string) => unknown = () => ({})) {
  const calls: Call[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body ? JSON.parse(init.body as string) : null });
    return new Response(JSON.stringify(reply(url)), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { impl, calls };
}

const essay: EssayQuestion = {
  id: 'e1', type: 'essay', prompt: 'Explain X', difficulty: 2, tags: [], explanation: { summary: 's' },
  answer: { modelAnswer: 'X is Y.', maxScore: 2, rubric: [{ criterion: 'says Y', maxPoints: 2, guidance: 'Y' }] },
};

function setup(master: Buffer | null = randomBytes(32)) {
  const { prisma, tables } = fakePrisma();
  const fetch = fakeFetch((url) =>
    url.includes('/v1/messages')
      ? { model: 'claude-test', content: [{ type: 'text', text: '{"criteria":[{"index":0,"points":2,"comment":"ok"}],"feedback":"good","missing":[]}' }], usage: { input_tokens: 10, output_tokens: 5 } }
      : url.includes('/chat/completions')
        ? { model: 'gpt-test', choices: [{ message: { content: 'Because Y.' } }] }
        : url.includes('/auth/keys') ? { key: 'sk-or-v1-fromoauth9999' }
          : url.startsWith('https://api.anthropic.com/v1/models')
            ? { data: [{ id: 'claude-old', display_name: 'Old', created_at: '2025-01-01' }, { id: 'claude-new', display_name: 'New', created_at: '2026-06-01' }] }
            : url === 'https://api.openai.com/v1/models'
              ? { data: [{ id: 'gpt-5.5', created: 2 }, { id: 'text-embedding-3-large', created: 3 }, { id: 'gpt-4o-realtime', created: 4 }, { id: 'o4-mini', created: 1 }] }
              : {},
  );
  tables.Question!.push({ id: 'qa', userId: 'alice', deletedAt: null, payloadJson: essay });
  tables.Question!.push({ id: 'qb', userId: 'bob', deletedAt: null, payloadJson: essay });
  return { svc: new AiService(prisma, fetch.impl, master), tables, calls: fetch.calls };
}

describe('AiService', () => {
  it('verifies, encrypts and activates a pasted key, and never returns it', async () => {
    const { svc, tables, calls } = setup();
    const status = await svc.saveKey('alice', 'anthropic', '  sk-ant-api03-SECRET-abcd  ');
    expect(calls[0]!.url).toContain('api.anthropic.com/v1/models');
    expect(calls[0]!.headers['x-api-key']).toBe('sk-ant-api03-SECRET-abcd');
    const row = tables.AiCredential![0]!;
    expect(row.ciphertext).not.toContain('SECRET');
    expect(JSON.stringify(status)).not.toContain('SECRET');
    expect(JSON.stringify(status)).not.toContain('ciphertext');
    expect(status.active).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-5-5' });
    expect(status.credentials[0]!.keyHint).toBe('…abcd');
  });

  it("uses only the caller's own key", async () => {
    const { svc, calls } = setup();
    await svc.saveKey('alice', 'anthropic', 'sk-ant-alice-key-1111');
    const g = await svc.gradeEssay('alice', 'qa', 'X is Y');
    expect(g.total).toBe(2);
    expect(calls.at(-1)!.headers['x-api-key']).toBe('sk-ant-alice-key-1111');
    // Bob has no credential of his own: Alice's is never a fallback.
    await expect(svc.gradeEssay('bob', 'qb', 'X is Y')).rejects.toMatchObject({ response: { error: 'AI_NOT_CONNECTED' } });
    await expect(svc.explain('bob', 'qb', null)).rejects.toMatchObject({ response: { error: 'AI_NOT_CONNECTED' } });
    expect((await svc.status('bob')).credentials).toEqual([]);
    // And Alice cannot reach Bob's question with her key.
    await expect(svc.gradeEssay('alice', 'qb', 'X')).rejects.toMatchObject({ response: { error: 'NOT_FOUND' } });
  });

  it("lists models with the caller's own key for that provider only", async () => {
    const { svc, calls } = setup();
    await svc.saveKey('alice', 'anthropic', 'sk-ant-alice-key-1111');
    await svc.saveKey('alice', 'openai', 'sk-alice-openai-2222');
    const a = await svc.models('alice', 'anthropic');
    expect(a.models.map((m) => m.id)).toEqual(['claude-new', 'claude-old']);
    expect(calls.at(-1)!.headers['x-api-key']).toBe('sk-ant-alice-key-1111');
    const o = await svc.models('alice', 'openai');
    expect(o.models.map((m) => m.id)).toEqual(['gpt-5.5', 'o4-mini']); // chat models only
    expect(calls.at(-1)!.headers.authorization).toBe('Bearer sk-alice-openai-2222');
    await expect(svc.models('bob', 'anthropic')).rejects.toMatchObject({ response: { error: 'NOT_FOUND' } });
  });

  it("refuses a ciphertext moved into another user's row", async () => {
    const { svc, tables } = setup();
    await svc.saveKey('alice', 'anthropic', 'sk-ant-alice-key-1111');
    tables.AiCredential!.push({ ...tables.AiCredential![0]!, id: 'stolen', userId: 'bob' });
    await expect(svc.gradeEssay('bob', 'qb', 'X is Y')).rejects.toMatchObject({ response: { error: 'AI_KEY_UNREADABLE' } });
  });

  it('connects OpenRouter through the PKCE exchange and calls it OpenAI-style', async () => {
    const { svc, calls } = setup();
    const status = await svc.connectOpenRouter('alice', 'code123', 'v'.repeat(43));
    expect(calls[0]!.body).toEqual({ code: 'code123', code_verifier: 'v'.repeat(43), code_challenge_method: 'S256' });
    expect(status.active?.provider).toBe('openrouter');
    const r = await svc.explain('alice', 'qa', { type: 'essay', text: 'X' }, 'why?');
    expect(r.text).toBe('Because Y.');
    expect(calls.at(-1)!.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(calls.at(-1)!.headers.authorization).toBe('Bearer sk-or-v1-fromoauth9999');
    expect((calls.at(-1)!.body as { model: string }).model).toBe('anthropic/claude-sonnet-5.5');
  });

  it('keeps one active credential, and removal wipes the key and promotes the next', async () => {
    const { svc, tables } = setup();
    await svc.saveKey('alice', 'anthropic', 'sk-ant-alice-key-1111');
    await svc.saveKey('alice', 'openai', 'sk-proj-alice-2222', 'gpt-custom');
    let s = await svc.status('alice');
    expect(s.credentials.filter((c) => c.active).map((c) => c.provider)).toEqual(['openai']);
    expect(s.active?.model).toBe('gpt-custom');
    s = await svc.update('alice', 'anthropic', { active: true });
    expect(s.active?.provider).toBe('anthropic');
    s = await svc.remove('alice', 'anthropic');
    expect(tables.AiCredential!.find((r) => r.provider === 'anthropic')).toMatchObject({ ciphertext: '', keyHint: '', active: false });
    expect(s.active?.provider).toBe('openai');
    expect(s.credentials.map((c) => c.provider)).toEqual(['openai']);
  });

  it('reports itself unavailable without a master key', async () => {
    const { svc } = setup(null);
    expect((await svc.status('alice')).available).toBe(false);
    await expect(svc.saveKey('alice', 'openai', 'sk-proj-xxxxxxxx')).rejects.toMatchObject({ response: { error: 'AI_UNAVAILABLE' } });
  });
});
