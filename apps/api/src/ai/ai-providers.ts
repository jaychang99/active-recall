/**
 * Thin HTTP clients for the three providers a user can connect. Every call takes the caller's own decrypted key;
 * nothing here caches or logs it. Errors are mapped to ApiError with the provider's message (never the key).
 */
import { HttpStatus } from '@nestjs/common';
import { ApiError } from '../common/api-error';

export const AI_PROVIDERS = ['openrouter', 'anthropic', 'openai'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const DEFAULT_MODELS: Record<AiProvider, string> = {
  openrouter: 'anthropic/claude-sonnet-5.5',
  anthropic: 'claude-sonnet-5-5',
  openai: 'gpt-5.5',
};

export const PROVIDER_LABEL: Record<AiProvider, string> = { openrouter: 'OpenRouter', anthropic: 'Anthropic', openai: 'OpenAI' };

const TIMEOUT_MS = 75_000;

export function isAiProvider(v: unknown): v is AiProvider {
  return typeof v === 'string' && (AI_PROVIDERS as readonly string[]).includes(v);
}

export interface ChatRequest {
  provider: AiProvider;
  key: string;
  model: string;
  system: string;
  user: string;
  maxTokens: number;
}

export interface ChatResult {
  text: string;
  model: string;
  usage: { inputTokens: number | null; outputTokens: number | null };
}

type Fetch = typeof fetch;

function aiError(status: number, message: string) {
  // The provider rejected the user's key or ran out of credit: that is the user's to fix, not a server fault.
  if (status === 401 || status === 403) return new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'AI_KEY_REJECTED', `AI 제공자가 키를 거부했습니다: ${message}`);
  if (status === 402) return new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'AI_NO_CREDIT', `AI 제공자 계정의 크레딧이 부족합니다: ${message}`);
  if (status === 429) return new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'AI_RATE_LIMITED', `AI 제공자 요청 한도에 걸렸습니다. 잠시 후 다시 시도하세요. (${message})`);
  if (status === 404 || status === 400) return new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'AI_BAD_REQUEST', `AI 요청이 거부되었습니다 (모델 이름을 확인하세요): ${message}`);
  return new ApiError(HttpStatus.BAD_GATEWAY, 'AI_UPSTREAM', `AI 제공자 오류 (${status}): ${message}`);
}

async function send(fetchImpl: Fetch, url: string, init: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    throw new ApiError(HttpStatus.GATEWAY_TIMEOUT, 'AI_UNREACHABLE', timeout ? 'AI 응답이 너무 오래 걸립니다. 다시 시도하세요.' : 'AI 제공자에 연결할 수 없습니다.');
  }
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = (data as { error?: { message?: string } | string } | null)?.error;
    const message = (typeof err === 'string' ? err : err?.message) ?? (text.slice(0, 200) || res.statusText);
    throw aiError(res.status, message);
  }
  return data;
}

const OPENAI_COMPAT_URL: Record<'openrouter' | 'openai', string> = {
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  openai: 'https://api.openai.com/v1/chat/completions',
};

export async function chat(req: ChatRequest, fetchImpl: Fetch = fetch): Promise<ChatResult> {
  if (req.provider === 'anthropic') {
    const data = (await send(fetchImpl, 'https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': req.key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: req.model, max_tokens: req.maxTokens, system: req.system, messages: [{ role: 'user', content: req.user }] }),
    })) as { model?: string; content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const text = (data?.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
    return { text, model: data?.model ?? req.model, usage: { inputTokens: data?.usage?.input_tokens ?? null, outputTokens: data?.usage?.output_tokens ?? null } };
  }
  const headers: Record<string, string> = { 'content-type': 'application/json', authorization: `Bearer ${req.key}` };
  if (req.provider === 'openrouter') headers['X-Title'] = 'Recall Studio';
  // OpenAI reasoning models only accept max_completion_tokens; OpenRouter normalises either name.
  const data = (await send(fetchImpl, OPENAI_COMPAT_URL[req.provider], {
    method: 'POST',
    headers,
    body: JSON.stringify({ model: req.model, max_completion_tokens: req.maxTokens, messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }] }),
  })) as { model?: string; choices?: { message?: { content?: string | null } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  return {
    text: data?.choices?.[0]?.message?.content ?? '',
    model: data?.model ?? req.model,
    usage: { inputTokens: data?.usage?.prompt_tokens ?? null, outputTokens: data?.usage?.completion_tokens ?? null },
  };
}

/** Cheap authenticated call that proves the key works before it is stored. */
export async function verifyKey(provider: AiProvider, key: string, fetchImpl: Fetch = fetch): Promise<void> {
  if (provider === 'anthropic') {
    await send(fetchImpl, 'https://api.anthropic.com/v1/models?limit=1', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } });
  } else if (provider === 'openai') {
    await send(fetchImpl, 'https://api.openai.com/v1/models', { headers: { authorization: `Bearer ${key}` } });
  } else {
    await send(fetchImpl, 'https://openrouter.ai/api/v1/key', { headers: { authorization: `Bearer ${key}` } });
  }
}

/** OpenRouter OAuth (PKCE): trade the one-time code for a key that belongs to the user's OpenRouter account. */
export async function exchangeOpenRouterCode(code: string, codeVerifier: string, fetchImpl: Fetch = fetch): Promise<string> {
  const data = (await send(fetchImpl, 'https://openrouter.ai/api/v1/auth/keys', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, code_verifier: codeVerifier, code_challenge_method: 'S256' }),
  })) as { key?: string };
  if (!data?.key) throw new ApiError(HttpStatus.BAD_GATEWAY, 'AI_UPSTREAM', 'OpenRouter가 키를 돌려주지 않았습니다. 다시 로그인하세요.');
  return data.key;
}

/** USD per 1M tokens, as the provider reports it (only OpenRouter's model list carries prices). */
export interface AiModelPricing {
  input: number;
  output: number;
}

export interface AiModelInfo {
  id: string;
  name: string;
  pricing: AiModelPricing | null;
  /** OpenRouter only: the model's maker (`id` = the id prefix, e.g. "openai"), shown with its logo. */
  vendor: AiModelVendor | null;
}

/** `rank` = the vendor's group position in the picker's vendor view (see vendorRanks). */
export interface AiModelVendor {
  id: string;
  label: string;
  rank: number;
}

/**
 * OpenRouter vendors in the order the picker's vendor view lists them (OpenRouter's public API has no popularity ranking, so this is
 * a fixed order); every other vendor follows, alphabetically. The key is the id prefix, e.g. "openai/gpt-5.5".
 */
export const VENDOR_ORDER: { prefix: string; label: string }[] = [
  { prefix: 'openai', label: 'OpenAI' },
  { prefix: 'deepseek', label: 'DeepSeek' },
  { prefix: 'google', label: 'Google' },
  { prefix: 'anthropic', label: 'Anthropic' },
  { prefix: 'x-ai', label: 'xAI (Grok)' },
];

/** "openai/gpt-5.5" → "openai" (OpenRouter's "~vendor/…" alias ids count as that vendor). */
export function vendorPrefix(id: string): string {
  return id.replace(/^~/, '').split('/')[0]!.toLowerCase();
}

function vendorRank(prefix: string): number {
  const i = VENDOR_ORDER.findIndex((v) => v.prefix === prefix);
  return i === -1 ? VENDOR_ORDER.length : i;
}

/** OpenRouter prices are USD-per-token strings; "-1" (or anything unparsable) means "varies" (e.g. openrouter/auto). */
function perMillion(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  return Number((n * 1_000_000).toPrecision(6));
}

/** Cheapest first by input + output price, then input price; models without a price go last; ties keep the newer model first. */
export function byPrice<T extends { pricing: AiModelPricing | null; created: number }>(models: T[]): T[] {
  const cost = (m: T) => (m.pricing ? m.pricing.input + m.pricing.output : Infinity);
  return models.slice().sort((a, b) => cost(a) - cost(b) || (a.pricing?.input ?? 0) - (b.pricing?.input ?? 0) || b.created - a.created);
}

/**
 * Each listed vendor's place in the picker's "벤더사별로 보기" view: VENDOR_ORDER first, then the rest alphabetically.
 * The client groups by this rank with a stable sort, so each vendor keeps the cheapest-first order inside it.
 */
export function vendorRanks(ids: string[]): Map<string, number> {
  const prefixes = [...new Set(ids.map(vendorPrefix))].sort((a, b) => vendorRank(a) - vendorRank(b) || a.localeCompare(b));
  return new Map(prefixes.map((p, i) => [p, i]));
}

function vendorOf(id: string, ranks: Map<string, number>): AiModelVendor {
  const prefix = vendorPrefix(id);
  return { id: prefix, label: VENDOR_ORDER.find((v) => v.prefix === prefix)?.label ?? prefix, rank: ranks.get(prefix) ?? ranks.size };
}

const MAX_MODELS = 400;
// OpenAI's /v1/models also lists embedding, audio, image and moderation models; keep the ones that answer in chat.
const OPENAI_CHAT = /^(gpt-|o\d|chatgpt-)/;
const OPENAI_NOT_CHAT = /(audio|realtime|tts|transcribe|embedding|image|moderation|search|instruct|dall-e|whisper)/;

/**
 * The models the user's own key can call (fetched live with that key; nothing is cached). OpenRouter reports prices,
 * so its list comes cheapest first with per-1M-token prices and each model's vendor rank (see vendorRanks);
 * Anthropic and OpenAI list no prices and come newest first.
 */
export async function listModels(provider: AiProvider, key: string, fetchImpl: Fetch = fetch): Promise<AiModelInfo[]> {
  if (provider === 'anthropic') {
    const data = (await send(fetchImpl, 'https://api.anthropic.com/v1/models?limit=1000', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } })) as {
      data?: { id: string; display_name?: string; created_at?: string }[];
    };
    return (data?.data ?? [])
      .slice()
      .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
      .slice(0, MAX_MODELS)
      .map((m) => ({ id: m.id, name: m.display_name || m.id, pricing: null, vendor: null }));
  }
  if (provider === 'openai') {
    const data = (await send(fetchImpl, 'https://api.openai.com/v1/models', { headers: { authorization: `Bearer ${key}` } })) as { data?: { id: string; created?: number }[] };
    return (data?.data ?? [])
      .filter((m) => OPENAI_CHAT.test(m.id) && !OPENAI_NOT_CHAT.test(m.id))
      .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
      .slice(0, MAX_MODELS)
      .map((m) => ({ id: m.id, name: m.id, pricing: null, vendor: null }));
  }
  const data = (await send(fetchImpl, 'https://openrouter.ai/api/v1/models', { headers: { authorization: `Bearer ${key}` } })) as {
    data?: { id: string; name?: string; created?: number; architecture?: { output_modalities?: string[] }; pricing?: { prompt?: unknown; completion?: unknown } }[];
  };
  const priced = (data?.data ?? [])
    .filter((m) => !m.architecture?.output_modalities || m.architecture.output_modalities.includes('text'))
    .map((m) => {
      const input = perMillion(m.pricing?.prompt);
      const output = perMillion(m.pricing?.completion);
      return { id: m.id, name: m.name || m.id, created: m.created ?? 0, pricing: input !== null && output !== null ? { input, output } : null };
    });
  const listed = byPrice(priced).slice(0, MAX_MODELS);
  const ranks = vendorRanks(listed.map((m) => m.id));
  return listed.map(({ id, name, pricing }) => ({ id, name, pricing, vendor: vendorOf(id, ranks) }));
}
