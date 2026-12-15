'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChartColumn, Lightbulb, NotebookPen, RotateCcw, Send, Sparkles, Sprout, Trash2, UserRound } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { AnswerPayload } from '@recall/contracts';
import { api, type NotesResponse } from '@/lib/api';
import { AI_EXPLAIN_PRESETS, aiChatKey, aiEssayGradesKey, splitAiRequest, useAiChat, useAiEssayGrades, useAiStatus, useUpdateAiCredential, type AiChatTurn, type AiExplainPreset, type AiProvider, type EssayGradeSuggestion, type RecallVerdict } from '@/lib/ai';
import { Markdown } from '@/components/questions/markdown';
import { Button } from '@/components/ui/button';
import { Select, Textarea } from '@/components/ui/input';
import { AiModelPicker } from '@/components/ai/model-picker';
import Link from '@/components/ui/navigation-link';
import { cn } from '@/lib/utils';

/**
 * Which of the user's own connections answers and with which model, both switchable in place (the change is saved
 * to Settings → AI 연결 too). `usedModel` is what the provider reported for the last answer; it is shown only when it
 * differs from the chosen model (a more specific name, or an answer from before a switch).
 */
function AiSource({ usedModel, className }: { usedModel?: string; className?: string }) {
  const status = useAiStatus();
  const update = useUpdateAiCredential();
  const s = status.data;
  const cred = s?.credentials.find((c) => c.provider === s.active?.provider);
  if (!s?.active || !cred) return null;
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] text-ink-3', className)} data-testid="ai-source">
      {s.credentials.length > 1 ? (
        <Select
          aria-label="답할 AI 선택"
          className="h-7 px-1.5 text-[12px]"
          value={s.active.provider}
          disabled={update.isPending}
          onChange={(e) => update.mutate({ provider: e.target.value as AiProvider, active: true })}
          data-testid="ai-source-select"
        >
          {s.credentials.map((c) => <option key={c.provider} value={c.provider}>{c.label}</option>)}
        </Select>
      ) : <span>{s.active.label}</span>}
      <AiModelPicker key={cred.provider} cred={cred} compact />
      {usedModel && usedModel !== s.active.model ? <span>· 마지막 답변 <span className="font-mono">{usedModel}</span></span> : null}
      <span>· 내 키로 요청</span>
    </div>
  );
}

const PRESET_ICON: Record<AiExplainPreset, typeof Sprout> = { beginner: Sprout, visual: ChartColumn, traps: Lightbulb };

/** The one-click explanation styles; whatever is typed in the box goes along and is answered in that style. */
function AiPresetButtons({ onPick, disabled, withText }: { onPick: (preset: AiExplainPreset) => void; disabled: boolean; withText: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="ai-presets">
      {AI_EXPLAIN_PRESETS.map((p) => {
        const Icon = PRESET_ICON[p.key];
        return (
          <Button key={p.key} size="sm" variant="secondary" type="button" disabled={disabled} onClick={() => onPick(p.key)} title={p.hint} data-testid={`ai-preset-${p.key}`}>
            <Icon className="h-3.5 w-3.5 text-accent" /> {p.label}
          </Button>
        );
      })}
      {withText ? <span className="text-[11px] text-ink-3">적은 질문도 함께 보냅니다</span> : null}
    </div>
  );
}

/** How the API will record a request (see splitAiRequest), to show it while the answer is on its way. */
function pendingRequest(v: { text?: string; preset?: AiExplainPreset } | undefined): string | null {
  const label = AI_EXPLAIN_PRESETS.find((p) => p.key === v?.preset)?.label;
  return label ? `[${label}]${v?.text ? ` ${v.text}` : ''}` : v?.text || null;
}

/** The learner's side of a turn: a right-aligned bubble, set apart from the AI's full-width answer. */
function AiRequestBubble({ followUp }: { followUp: string | null }) {
  const { preset, text } = splitAiRequest(followUp);
  const Icon = preset ? PRESET_ICON[preset.key] : null;
  return (
    <div className="flex justify-end" data-testid="ai-request">
      <div className="max-w-[min(85%,36rem)] rounded-2xl rounded-br-md border border-accent/30 bg-accent-soft px-3.5 py-2.5 text-accent-soft-ink shadow-sm">
        <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold opacity-80"><UserRound className="h-3 w-3" /> 내 질문</div>
        {preset && Icon ? (
          <span className={cn('inline-flex items-center gap-1 rounded-full bg-elevated/70 px-2 py-0.5 text-[12px] font-medium', text && 'mb-1.5')} data-testid="ai-request-preset"><Icon className="h-3 w-3" /> {preset.label}</span>
        ) : null}
        {text ? <p className="whitespace-pre-wrap break-words text-[15px] font-medium leading-relaxed">{text}</p> : !preset ? <p className="text-[15px] font-medium">이 문제를 더 자세히 해설해 줘</p> : null}
      </div>
    </div>
  );
}

/** Appends text to the current round's note (creating it), without touching what is already written. */
function useAppendToNote(questionId: string, round: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (text: string) => {
      const notes = await qc.fetchQuery({ queryKey: ['notes', questionId], queryFn: () => api<NotesResponse>(`/questions/${questionId}/notes`), staleTime: 0 });
      const existing = notes.notes.find((n) => n.reviewRound === round)?.body ?? '';
      const body = existing.trim() ? `${existing.trimEnd()}\n\n${text}` : text;
      return api(`/questions/${questionId}/notes/${round}`, { method: 'PUT', json: { body: body.slice(0, 20000) } });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['notes', questionId] }); toast.success('메모에 추가했습니다'); },
    onError: (e: Error) => toast.error('메모 저장 실패', { description: e.message }),
  });
}

const VERDICT_LABEL: Record<RecallVerdict, { label: string; cls: string }> = {
  correct: { label: '정답', cls: 'text-ok-ink' },
  partial: { label: '부분 정답', cls: 'text-warn-ink' },
  wrong: { label: '오답', cls: 'text-bad-ink' },
};

function GradeDetail({ g }: { g: EssayGradeSuggestion }) {
  const verdict = g.verdict ? VERDICT_LABEL[g.verdict] : null;
  return (
    <div className="space-y-3">
      {verdict ? (
        <div className="space-y-1" data-testid="ai-grade-verdict" data-verdict={g.verdict}>
          <div className={cn('text-lg font-semibold', verdict.cls)}>{verdict.label}</div>
          {g.criteria[0]?.comment ? <Markdown className="prose-sm text-[13px] text-ink-2">{g.criteria[0].comment}</Markdown> : null}
        </div>
      ) : (
        <>
          <div className="text-sm tabular" data-testid="ai-essay-total"><span className="text-lg font-semibold">{g.total}</span> / {g.maxScore}점</div>
          <ul className="space-y-2">
            {g.criteria.map((c) => (
              <li key={c.index} className="grid gap-0.5">
                <div className="flex items-baseline gap-2 text-sm">
                  <span className={cn('tabular font-semibold', c.points === c.maxPoints ? 'text-ok-ink' : c.points === 0 ? 'text-bad-ink' : 'text-warn-ink')}>{c.points}/{c.maxPoints}</span>
                  <Markdown inline className="prose-sm font-medium">{c.criterion}</Markdown>
                </div>
                {c.comment ? <Markdown className="prose-sm text-[13px] text-ink-2">{c.comment}</Markdown> : null}
              </li>
            ))}
          </ul>
        </>
      )}
      {g.feedback ? <Markdown className="prose-sm text-[14px]">{g.feedback}</Markdown> : null}
      {g.missing.length ? (
        <div>
          <h4 className="text-[12px] font-semibold text-ink-2">빠진 내용</h4>
          <ul className="list-disc pl-5 text-[13px] text-ink-2">{g.missing.map((m, i) => <li key={i}><Markdown inline className="prose-sm">{m}</Markdown></li>)}</ul>
        </div>
      ) : null}
    </div>
  );
}

const gradeSummary = (g: EssayGradeSuggestion) => (g.verdict ? VERDICT_LABEL[g.verdict].label : `${g.total}/${g.maxScore}점`);

/**
 * AI grading for essays (points per rubric criterion) and flashcards (정답 / 부분 정답 / 오답 against the back).
 * With `autoGrade` (the answer was just submitted and the AI is connected) it grades by itself and hands the result
 * to `onApply`, which fills the rubric scores or the 떠올렸나요? check; 다시 채점 grades again and re-applies. A saved
 * result of this round for the same answer is applied instead of paying for a new one. Every result is saved for its
 * review round (re-grading replaces it) and earlier rounds stay listed. The FSRS rating stays the learner's.
 */
export function AiGradePanel({ questionId, round, text, kind, autoGrade, canApply, onApply, hideRound = false }: {
  questionId: string; round: number; text: string; kind: 'essay' | 'recall_card';
  /** Grade on its own when nothing usable is saved yet (only while `canApply`). */
  autoGrade: boolean;
  /** The card is still open for its self-assessment (submitted, not yet rated). */
  canApply: boolean;
  /** Null for a flashcard that is auto-graded by its accepted answers: the AI's verdict is shown, never applied. */
  onApply: ((g: EssayGradeSuggestion) => void) | null;
  hideRound?: boolean;
}) {
  const status = useAiStatus();
  const qc = useQueryClient();
  const available = !!status.data?.available;
  const active = !!status.data?.active;
  const saved = useAiEssayGrades(questionId, available);
  const grade = useMutation({
    mutationFn: () => api<EssayGradeSuggestion>(`/ai/questions/${questionId}/essay-grade`, { method: 'POST', json: { text, reviewRound: round } }),
    onSuccess: (g) => qc.setQueryData<{ grades: EssayGradeSuggestion[] }>(aiEssayGradesKey(questionId), (d) => ({ grades: [g, ...(d?.grades ?? []).filter((x) => x.reviewRound !== g.reviewRound)].sort((a, b) => b.reviewRound - a.reviewRound) })),
    onError: (e: Error) => toast.error('AI 채점 실패', { description: e.message }),
  });
  const grades = saved.data?.grades ?? [];
  const g = grades.find((x) => x.reviewRound === round) ?? null;
  const earlier = grades.filter((x) => x.reviewRound < round);
  const fresh = !!g && g.answerText.trim() === text.trim();
  // Each result (by its time) is applied once; re-grading brings a new one. A manual change afterwards stays.
  const appliedAt = useRef<string | null>(null);
  const autoStarted = useRef(false);
  const apply = useEffectEvent((x: EssayGradeSuggestion) => onApply?.(x));
  const startGrading = useEffectEvent(() => grade.mutate());
  useEffect(() => {
    if (!canApply || !active || !text.trim() || saved.isPending || grade.isPending) return;
    if (fresh && g) {
      if (appliedAt.current !== g.gradedAt) {
        appliedAt.current = g.gradedAt;
        apply(g);
      }
      return;
    }
    if (autoGrade && !autoStarted.current) {
      autoStarted.current = true;
      startGrading();
    }
  }, [canApply, active, text, saved.isPending, grade.isPending, fresh, g, autoGrade]);

  if (!available || (!active && grades.length === 0)) return null;
  const roundLabel = (r: number) => (hideRound ? '이전 회차' : `${r}회차`);
  const applied = !!onApply && canApply && fresh;
  const appliedNote = kind === 'essay' ? 'AI 점수를 루브릭에 반영했습니다. 점수를 직접 눌러 고치거나 다시 채점할 수 있습니다.' : "AI 판정을 '떠올렸나요?'에 반영했습니다 (부분 정답은 틀림). 직접 바꾸거나 다시 채점할 수 있습니다.";
  return (
    <section className="rounded-lg border border-line bg-elevated p-4" data-testid="ai-essay-grade" aria-label="AI 채점" aria-busy={grade.isPending}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2"><Sparkles className="h-3.5 w-3.5 text-accent" /> AI 채점</h3>
        {applied && g ? <span className="rounded-full bg-ok-soft px-2 py-0.5 text-[11px] font-medium text-ok-ink" data-testid="ai-grade-applied">자동 반영됨</span> : null}
        {active ? (
          <Button className="ml-auto" size="sm" variant={g ? 'ghost' : 'secondary'} loading={grade.isPending} loadingLabel="AI가 채점 중…" disabled={!text.trim()} onClick={() => grade.mutate()} data-testid="ai-essay-grade-btn">
            <RotateCcw className="h-3.5 w-3.5" /> {g ? '다시 채점' : 'AI로 채점'}
          </Button>
        ) : null}
      </div>
      {active ? <AiSource usedModel={g?.model} className="mt-2" /> : null}
      {!text.trim() ? <p className="mt-1 text-[12px] text-ink-3">답안을 쓰지 않아 채점할 내용이 없습니다.</p> : null}
      {grade.isPending && !g ? <p className="mt-3 text-[13px] text-ink-3" role="status">AI가 답안을 채점하는 중…</p> : null}
      {g ? (
        <div className={cn('mt-3 space-y-3 rs-pop', grade.isPending && 'opacity-60')}>
          {!fresh ? <p className="text-[12px] text-warn-ink" data-testid="ai-essay-stale">저장된 채점은 지금과 다른 답안에 대한 결과입니다. 다시 채점하면 이 회차 결과를 바꿉니다.</p> : null}
          <GradeDetail g={g} />
          <p className="text-[11px] text-ink-3">{applied ? appliedNote : 'AI 채점은 이 회차 기록으로 자동 저장됩니다.'} 회상 난이도 평가는 직접 정하세요.</p>
        </div>
      ) : null}
      {earlier.length ? (
        <div className="mt-3 border-t border-line pt-2" data-testid="ai-essay-history">
          <h4 className="text-[12px] font-semibold text-ink-3">지난 회차 AI 채점</h4>
          <ul className="mt-1 space-y-1">
            {earlier.map((x) => (
              <li key={x.reviewRound}>
                <details className="group text-[13px]">
                  <summary className="cursor-pointer select-none text-ink-2 tabular hover:text-ink">{roundLabel(x.reviewRound)} · <span className="font-semibold">{gradeSummary(x)}</span></summary>
                  <div className="mt-2 space-y-2 border-l-2 border-line pl-3">
                    <div>
                      <h5 className="text-[12px] font-semibold text-ink-3">그때 쓴 답안</h5>
                      <p className="whitespace-pre-wrap text-[13px] text-ink-2">{x.answerText}</p>
                    </div>
                    <GradeDetail g={x} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/**
 * Any question type, after submitting or revealing: the question's AI conversation. It is saved turn by turn and
 * belongs to the question, so a later review round shows the earlier exchange and continues it. `viewSeed` is the
 * card's on-screen shuffle seed: the API rebuilds the screen order and labels from it, so "2번" means what is shown.
 */
export function AiExplainPanel({ questionId, round, viewSeed, answer, allowNotes, hideRound = false }: { questionId: string; round: number; viewSeed: string | null; answer: AnswerPayload | null; allowNotes: boolean; hideRound?: boolean }) {
  const status = useAiStatus();
  const qc = useQueryClient();
  const available = !!status.data?.available;
  const chat = useAiChat(questionId, available);
  const [followUp, setFollowUp] = useState('');
  const appendNote = useAppendToNote(questionId, round);
  const ask = useMutation({
    mutationFn: ({ text, preset }: { text?: string; preset?: AiExplainPreset }) => api<AiChatTurn>(`/ai/questions/${questionId}/explain`, { method: 'POST', json: { answerPayload: answer, followUp: text || undefined, preset, reviewRound: round, viewSeed } }),
    // The question moves into the thread as a bubble at once; it comes back to the box if the request fails.
    onMutate: () => setFollowUp(''),
    onSuccess: (turn) => { qc.setQueryData<{ turns: AiChatTurn[] }>(aiChatKey(questionId), (d) => ({ turns: [...(d?.turns ?? []), turn] })); },
    onError: (e: Error, vars) => { setFollowUp((cur) => cur || vars.text || ''); toast.error('AI 해설 실패', { description: e.message }); },
  });
  const clear = useMutation({
    mutationFn: () => api(`/ai/questions/${questionId}/chat`, { method: 'DELETE' }),
    onSuccess: () => { qc.setQueryData(aiChatKey(questionId), { turns: [] }); toast.success('AI 대화를 지웠습니다'); },
    onError: (e: Error) => toast.error('대화 삭제 실패', { description: e.message }),
  });
  if (!available) return null;
  const turns = chat.data?.turns ?? [];
  const active = !!status.data?.active;
  const connectHint = (
    <p className="text-[12px] text-ink-3" data-testid="ai-connect-hint">
      <Sparkles className="mr-1 inline h-3 w-3" />AI 추가 해설·서술형 채점을 쓰려면 <Link href="/settings#ai" className="underline underline-offset-2 hover:text-ink">설정에서 내 AI 계정을 연결</Link>하세요.
    </p>
  );
  const typed = followUp.trim();
  const askForm = (
    <form className="flex items-end gap-1.5" onSubmit={(e) => { e.preventDefault(); if (typed) ask.mutate({ text: typed }); }}>
      <Textarea
        className="min-h-[5.5rem] min-w-0 flex-1 resize-y text-[13px]"
        rows={3}
        value={followUp}
        onChange={(e) => setFollowUp(e.target.value)}
        placeholder={turns.length ? '더 물어보기 (예: 다른 예시로 설명해 줘)\nEnter 보내기 · Shift+Enter 줄바꿈' : 'AI에게 궁금한 점을 물어보기\nEnter 보내기 · Shift+Enter 줄바꿈'}
        maxLength={2000}
        disabled={ask.isPending}
        aria-label={turns.length ? 'AI에게 더 물어보기' : 'AI에게 질문'}
        data-testid={turns.length ? 'ai-follow-up' : 'ai-ask'}
      />
      <Button size="sm" type="submit" loading={ask.isPending} disabled={!typed} aria-label="질문 보내기"><Send className="h-3.5 w-3.5" /> 묻기</Button>
    </form>
  );
  const presets = <AiPresetButtons onPick={(preset) => ask.mutate({ text: typed || undefined, preset })} disabled={ask.isPending} withText={!!typed} />;
  if (turns.length === 0 && !ask.isPending) {
    if (!active) return connectHint;
    return (
      <div className="space-y-2" data-testid="ai-explain">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2"><Sparkles className="h-3.5 w-3.5 text-accent" /> AI 추가 해설</h3>
        {askForm}
        {presets}
        <AiSource />
      </div>
    );
  }
  const fromEarlier = turns.some((t) => t.reviewRound < round);
  return (
    <section className="rounded-lg border border-line bg-elevated p-4" data-testid="ai-explain" aria-label="AI 추가 해설">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2"><Sparkles className="h-3.5 w-3.5 text-accent" /> AI 추가 해설</h3>
        <Button size="sm" variant="ghost" className="ml-auto h-7 px-2 text-[12px] text-ink-3" loading={clear.isPending} disabled={ask.isPending} onClick={() => { if (window.confirm('이 문제의 AI 대화를 모두 지울까요? 모든 회차의 대화가 사라집니다.')) clear.mutate(); }} data-testid="ai-chat-clear"><Trash2 className="h-3.5 w-3.5" /> 대화 지우기</Button>
      </div>
      {fromEarlier ? <p className="mb-3 text-[12px] text-ink-3" data-testid="ai-chat-continued">지난 회차의 대화가 저장되어 있어 이어서 물어볼 수 있습니다.</p> : null}
      <div className="space-y-4">
        {turns.map((t, i) => (
          <div key={t.id} className="space-y-1.5" data-testid="ai-explain-turn">
            {!hideRound && (i === 0 || turns[i - 1]!.reviewRound !== t.reviewRound) ? <div className="text-[11px] font-semibold text-ink-3 tabular" data-testid="ai-chat-round">{t.reviewRound}회차{t.reviewRound === round ? ' (이번)' : ''}</div> : null}
            <AiRequestBubble followUp={t.followUp} />
            <div className="flex items-center gap-1 pt-1 text-[11px] font-semibold text-ink-3"><Sparkles className="h-3 w-3 text-accent" /> AI 답변</div>
            <Markdown className="text-[15px]">{t.text}</Markdown>
            {allowNotes ? (
              <Button size="sm" variant="ghost" loading={appendNote.isPending && appendNote.variables?.includes(t.text)} onClick={() => appendNote.mutate(`**AI 해설${t.followUp ? ` — ${t.followUp}` : ''}**\n\n${t.text}`)}><NotebookPen className="h-3.5 w-3.5" /> 메모에 추가</Button>
            ) : null}
          </div>
        ))}
        {ask.isPending ? (
          <div className="space-y-1.5">
            <AiRequestBubble followUp={pendingRequest(ask.variables)} />
            <p className="text-[13px] text-ink-3" role="status">AI가 해설을 쓰는 중…</p>
          </div>
        ) : null}
      </div>
      {active ? (
        <div className="mt-3 space-y-2">
          {askForm}
          {presets}
          <AiSource usedModel={turns.at(-1)?.model} />
        </div>
      ) : <div className="mt-3">{connectHint}</div>}
    </section>
  );
}
