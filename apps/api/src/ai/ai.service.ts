import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { gradeAnswer, type AnswerPayload, type EssayQuestion, type Question } from '@recall/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { ApiError } from '../common/api-error';
import { CredentialCryptoError, decryptCredential, encryptCredential, keyHint, loadMasterKey } from './credential-crypto';
import { AI_PROVIDERS, DEFAULT_MODELS, PROVIDER_LABEL, chat, exchangeOpenRouterCode, listModels, verifyKey, type AiProvider } from './ai-providers';
import { essayGradePrompt, explainPrompt, parseEssayGrade, type ExplainTurn } from './ai-prompts';

type Fetch = typeof fetch;

/**
 * Bring-your-own-key AI. Each user's credential is used only for that user's own requests: every query is scoped by
 * the caller's `userId`, the ciphertext is bound to (userId, provider), and the decrypted key lives only for the
 * duration of one provider call. Keys are never returned, logged, exported, shared or shown in the data manager.
 */
@Injectable()
export class AiService {
  private readonly log = new Logger(AiService.name);
  private readonly masterKey: Buffer | null;

  constructor(
    private readonly prisma: PrismaService,
    /** Injected in tests; production uses the global fetch. */
    private readonly fetchImpl: Fetch = fetch,
    masterKey: Buffer | null = loadMasterKey(),
  ) {
    this.masterKey = masterKey;
  }

  private requireMasterKey(): Buffer {
    if (!this.masterKey) throw new ApiError(HttpStatus.SERVICE_UNAVAILABLE, 'AI_UNAVAILABLE', '이 서버에는 AI 연결이 설정되어 있지 않습니다 (AI_CREDENTIALS_KEY).');
    return this.masterKey;
  }

  async status(userId: string) {
    const rows = await this.prisma.aiCredential.findMany({ where: { userId, deletedAt: null }, orderBy: { createdAt: 'asc' } });
    const credentials = rows.map((r) => {
      const provider = r.provider as AiProvider;
      return { provider, label: PROVIDER_LABEL[provider] ?? r.provider, keyHint: r.keyHint, model: r.model, defaultModel: DEFAULT_MODELS[provider] ?? null, active: r.active, lastUsedAt: r.lastUsedAt, updatedAt: r.updatedAt };
    });
    const active = credentials.find((c) => c.active) ?? null;
    return { available: this.masterKey !== null, providers: AI_PROVIDERS.map((p) => ({ provider: p, label: PROVIDER_LABEL[p], defaultModel: DEFAULT_MODELS[p] })), credentials, active: active ? { provider: active.provider, label: active.label, model: active.model ?? active.defaultModel } : null };
  }

  /** Verifies the key with the provider, then stores it encrypted and makes it the active credential. */
  async saveKey(userId: string, provider: AiProvider, rawKey: string, model?: string | null) {
    const master = this.requireMasterKey();
    const key = rawKey.trim();
    if (key.length < 8 || /\s/.test(key)) throw ApiError.badRequest('API 키 형식이 올바르지 않습니다.');
    await verifyKey(provider, key, this.fetchImpl);
    await this.store(userId, provider, key, master, model);
    return this.status(userId);
  }

  async connectOpenRouter(userId: string, code: string, codeVerifier: string) {
    const master = this.requireMasterKey();
    const key = await exchangeOpenRouterCode(code, codeVerifier, this.fetchImpl);
    await this.store(userId, 'openrouter', key, master);
    return this.status(userId);
  }

  private async store(userId: string, provider: AiProvider, key: string, master: Buffer, model?: string | null) {
    const ciphertext = encryptCredential(master, userId, provider, key);
    const modelValue = model?.trim() ? model.trim() : undefined;
    await this.prisma.$transaction(async (tx) => {
      await tx.aiCredential.updateMany({ where: { userId, active: true }, data: { active: false } });
      await tx.aiCredential.upsert({
        where: { userId_provider: { userId, provider } },
        create: { userId, provider, ciphertext, keyHint: keyHint(key), model: modelValue ?? null, active: true },
        update: { ciphertext, keyHint: keyHint(key), active: true, deletedAt: null, lastUsedAt: null, ...(modelValue !== undefined ? { model: modelValue } : {}) },
      });
    });
  }

  async update(userId: string, provider: AiProvider, patch: { model?: string | null; active?: boolean }) {
    const row = await this.prisma.aiCredential.findFirst({ where: { userId, provider, deletedAt: null }, select: { id: true } });
    if (!row) throw ApiError.notFound('AI credential', provider);
    await this.prisma.$transaction(async (tx) => {
      if (patch.active) await tx.aiCredential.updateMany({ where: { userId, active: true }, data: { active: false } });
      await tx.aiCredential.updateMany({
        where: { userId, provider, deletedAt: null },
        data: { ...(patch.model !== undefined ? { model: patch.model?.trim() || null } : {}), ...(patch.active !== undefined ? { active: patch.active } : {}) },
      });
    });
    return this.status(userId);
  }

  /** Soft delete that also wipes the ciphertext: a removed key is gone, not hidden. The next credential takes over. */
  async remove(userId: string, provider: AiProvider) {
    const r = await this.prisma.aiCredential.updateMany({ where: { userId, provider, deletedAt: null }, data: { deletedAt: new Date(), ciphertext: '', keyHint: '', active: false } });
    if (r.count === 0) throw ApiError.notFound('AI credential', provider);
    const hasActive = await this.prisma.aiCredential.count({ where: { userId, active: true, deletedAt: null } });
    if (!hasActive) {
      const next = await this.prisma.aiCredential.findFirst({ where: { userId, deletedAt: null }, orderBy: { updatedAt: 'desc' }, select: { provider: true } });
      if (next) await this.prisma.aiCredential.updateMany({ where: { userId, provider: next.provider, deletedAt: null }, data: { active: true } });
    }
    return this.status(userId);
  }

  /** The models the caller's own credential for `provider` can use (listed live with that key). */
  async models(userId: string, provider: AiProvider) {
    const cred = await this.credential(userId, provider);
    return { provider, defaultModel: DEFAULT_MODELS[provider], current: cred.model, models: await listModels(provider, cred.key, this.fetchImpl) };
  }

  /** The caller's own key (the active one, or the given provider's), decrypted for one call. */
  private async credential(userId: string, only?: AiProvider) {
    const master = this.requireMasterKey();
    const row = await this.prisma.aiCredential.findFirst({ where: only ? { userId, provider: only, deletedAt: null } : { userId, active: true, deletedAt: null } });
    if (!row && only) throw ApiError.notFound('AI credential', only);
    if (!row) throw new ApiError(HttpStatus.PRECONDITION_FAILED, 'AI_NOT_CONNECTED', '설정에서 AI를 먼저 연결하세요 (OpenRouter 로그인 또는 API 키).');
    const provider = row.provider as AiProvider;
    try {
      const key = decryptCredential(master, userId, provider, row.ciphertext);
      return { provider, key, model: row.model ?? DEFAULT_MODELS[provider], id: row.id };
    } catch (e) {
      if (e instanceof CredentialCryptoError) throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'AI_KEY_UNREADABLE', '저장된 키를 읽을 수 없습니다. 설정에서 다시 연결하세요.');
      throw e;
    }
  }

  private async run(userId: string, system: string, user: string, maxTokens: number) {
    const cred = await this.credential(userId);
    const res = await chat({ provider: cred.provider, key: cred.key, model: cred.model, system, user, maxTokens }, this.fetchImpl);
    await this.prisma.aiCredential.updateMany({ where: { userId, id: cred.id }, data: { lastUsedAt: new Date() } });
    this.log.log(`ai call user=${userId} provider=${cred.provider} model=${res.model} in=${res.usage.inputTokens ?? '?'} out=${res.usage.outputTokens ?? '?'}`);
    return { ...res, provider: cred.provider };
  }

  private async loadQuestion(userId: string, questionId: string) {
    const row = await this.prisma.question.findFirst({ where: { id: questionId, userId, deletedAt: null }, select: { id: true, payloadJson: true } });
    if (!row) throw ApiError.notFound('Question', questionId);
    return row.payloadJson as unknown as Question;
  }

  async gradeEssay(userId: string, questionId: string, text: string) {
    const q = await this.loadQuestion(userId, questionId);
    if (q.type !== 'essay') throw ApiError.badRequest('AI 채점은 서술형 문항에서만 쓸 수 있습니다.');
    if (!text.trim()) throw ApiError.badRequest('채점할 답안이 비어 있습니다.');
    const prompt = essayGradePrompt(q as EssayQuestion, text);
    const res = await this.run(userId, prompt.system, prompt.user, 4000);
    const suggestion = parseEssayGrade(q as EssayQuestion, res.text);
    if (!suggestion) throw new ApiError(HttpStatus.BAD_GATEWAY, 'AI_BAD_OUTPUT', 'AI 채점 결과를 해석하지 못했습니다. 다시 시도하세요.');
    return { questionId, provider: res.provider, model: res.model, ...suggestion };
  }

  async explain(userId: string, questionId: string, answer: AnswerPayload | null, followUp?: string, history: ExplainTurn[] = []) {
    const q = await this.loadQuestion(userId, questionId);
    const grade = answer ? gradeAnswer(q, answer) : null;
    const prompt = explainPrompt(q, answer, grade, followUp, history);
    const res = await this.run(userId, prompt.system, prompt.user, 4000);
    if (!res.text.trim()) throw new ApiError(HttpStatus.BAD_GATEWAY, 'AI_BAD_OUTPUT', 'AI가 빈 답을 돌려줬습니다. 다시 시도하세요.');
    return { questionId, provider: res.provider, model: res.model, text: res.text.trim() };
  }
}
