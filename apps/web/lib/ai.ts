'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from './api';

/** Mirrors GET /ai/status. The key itself never leaves the API; only its last four characters do. */
export type AiProvider = 'openrouter' | 'anthropic' | 'openai';
export interface AiCredentialInfo { provider: AiProvider; label: string; keyHint: string; model: string | null; defaultModel: string | null; active: boolean; lastUsedAt: string | null; updatedAt: string }
export interface AiStatus {
  /** False when the server has no AI_CREDENTIALS_KEY: the AI features stay hidden. */
  available: boolean;
  providers: { provider: AiProvider; label: string; defaultModel: string }[];
  credentials: AiCredentialInfo[];
  active: { provider: AiProvider; label: string; model: string } | null;
}
/** A flashcard's AI verdict against its back side. */
export type RecallVerdict = 'correct' | 'partial' | 'wrong';
/**
 * An AI grade, saved per question and review round (re-grading a round replaces it). Essays: one criterion per rubric
 * line. Flashcards (recall_card): one 2-point criterion and `verdict`.
 */
export interface EssayGradeSuggestion {
  questionId: string; reviewRound: number; answerText: string; provider: AiProvider; model: string; gradedAt: string;
  criteria: { index: number; criterion: string; maxPoints: number; points: number; comment: string }[];
  total: number; maxScore: number; feedback: string; missing: string[];
  verdict?: RecallVerdict;
}
/** One saved turn of a question's AI conversation; the thread spans every review round. `followUp` null = "explain this". */
/**
 * The study panel's one-click explanation styles. The API holds the prompts (apps/api/src/ai/ai-prompts.ts
 * EXPLAIN_PRESETS) and saves a preset turn as "[label] the learner's own words"; the labels here must match it.
 */
export type AiExplainPreset = 'beginner' | 'visual' | 'traps';
export const AI_EXPLAIN_PRESETS: { key: AiExplainPreset; label: string; hint: string }[] = [
  { key: 'beginner', label: '전혀 모르는 노베 수준 설명', hint: '배경지식 없이 용어 풀이와 비유로 처음부터' },
  { key: 'visual', label: '그래픽·표·차트로 부가 설명', hint: '도식·표·차트로 한눈에' },
  { key: 'traps', label: '헷갈리는 포인트·암기법', hint: '함정과 오개념, 외우는 요령, 확인 문제' },
];

/** A saved turn's request split back into its preset (by label) and the learner's own words. */
export function splitAiRequest(followUp: string | null): { preset: (typeof AI_EXPLAIN_PRESETS)[number] | null; text: string } {
  const m = followUp?.match(/^\[([^\]]+)\]\s*([\s\S]*)$/);
  const preset = m ? AI_EXPLAIN_PRESETS.find((p) => p.label === m[1]) ?? null : null;
  return preset ? { preset, text: m![2]!.trim() } : { preset: null, text: followUp?.trim() ?? '' };
}

export interface AiChatTurn { id: string; questionId: string; reviewRound: number; followUp: string | null; text: string; provider: AiProvider; model: string; createdAt: string }

export const aiChatKey = (questionId: string) => ['ai-chat', questionId] as const;
export const aiEssayGradesKey = (questionId: string) => ['ai-essay-grades', questionId] as const;

/** The question's saved AI conversation, oldest first. */
export function useAiChat(questionId: string, enabled = true) {
  return useQuery({ queryKey: aiChatKey(questionId), queryFn: () => api<{ turns: AiChatTurn[] }>(`/ai/questions/${questionId}/chat`), enabled, staleTime: 30_000 });
}

/** The question's saved AI essay grades, newest round first. */
export function useAiEssayGrades(questionId: string, enabled = true) {
  return useQuery({ queryKey: aiEssayGradesKey(questionId), queryFn: () => api<{ grades: EssayGradeSuggestion[] }>(`/ai/questions/${questionId}/essay-grades`), enabled, staleTime: 30_000 });
}

export const AI_STATUS_KEY = ['ai-status'] as const;

export function useAiStatus() {
  return useQuery({ queryKey: AI_STATUS_KEY, queryFn: () => api<AiStatus>('/ai/status'), staleTime: 5 * 60_000 });
}

/** USD per 1M tokens. Only OpenRouter reports prices; Anthropic/OpenAI models come with `null`. */
export interface AiModelPricing { input: number; output: number }
/**
 * `vendor` (OpenRouter only) is the maker: `id` is the model id's prefix ("openai"), used for the logo and group heading;
 * `rank` is its group's place in the picker's vendor view (OpenAI > DeepSeek > Google > Anthropic > xAI, then A–Z).
 */
export interface AiModelInfo { id: string; name: string; pricing: AiModelPricing | null; vendor: { id: string; label: string; rank: number } | null }
export interface AiModelList { provider: AiProvider; defaultModel: string; current: string; models: AiModelInfo[] }

/** Models the user's own key for `provider` can call, listed live by the API with that key (OpenRouter: cheapest first, each with its vendor's group rank). */
export function useAiModels(provider: AiProvider, enabled = true) {
  return useQuery({ queryKey: ['ai-models', provider], queryFn: () => api<AiModelList>(`/ai/credentials/${provider}/models`), enabled, staleTime: 60 * 60_000, retry: false });
}

/** Changes the provider (and optionally the model) the AI features use. */
export function useUpdateAiCredential() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { provider: AiProvider; model?: string | null; active?: boolean }) => api<AiStatus>(`/ai/credentials/${v.provider}`, { method: 'PATCH', json: { model: v.model, active: v.active } }),
    onSuccess: (s) => qc.setQueryData(AI_STATUS_KEY, s),
    onError: (e: Error) => toast.error('AI 설정 저장 실패', { description: e.message }),
  });
}

/** The model a credential actually uses: the user's choice, else the provider default. */
/** "$0.3" style price for one side of a per-1M-token price; 0 is free. */
export function formatPrice(n: number): string {
  if (n === 0) return '무료';
  const v = n < 1 ? Number(n.toPrecision(2)) : Number(n.toFixed(2));
  return `$${v}`;
}

/** "입력 $0.3 · 출력 $2.5" for a model's per-1M-token price (or "무료" when both sides are free). */
export function formatPricing(p: AiModelPricing): string {
  if (p.input === 0 && p.output === 0) return '무료';
  return `입력 ${formatPrice(p.input)} · 출력 ${formatPrice(p.output)}`;
}

export const effectiveModel = (c: Pick<AiCredentialInfo, 'model' | 'defaultModel'>) => c.model ?? c.defaultModel ?? '';

// ---- OpenRouter OAuth (PKCE) ----
const VERIFIER_KEY = 'recall.openrouter.pkce';
export const OPENROUTER_CALLBACK_PATH = '/settings/ai/openrouter';

function base64Url(bytes: Uint8Array) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function createCodeVerifier(): string {
  const bytes = new Uint8Array(48);
  crypto.getRandomValues(bytes);
  return base64Url(bytes); // 64 chars, inside PKCE's 43–128
}

export async function codeChallengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

/** Sends the browser to OpenRouter's consent page; it comes back to OPENROUTER_CALLBACK_PATH with ?code=. */
export async function startOpenRouterLogin() {
  const verifier = createCodeVerifier();
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  const callback = `${window.location.origin}${OPENROUTER_CALLBACK_PATH}`;
  const url = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(callback)}&code_challenge=${await codeChallengeFor(verifier)}&code_challenge_method=S256`;
  window.location.assign(url);
}

/** The verifier for this login, read once (a reload of the callback page cannot replay it). */
export function takeCodeVerifier(): string | null {
  const v = sessionStorage.getItem(VERIFIER_KEY);
  sessionStorage.removeItem(VERIFIER_KEY);
  return v;
}
