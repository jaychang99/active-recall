'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { NotebookPen, Send, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { AnswerPayload } from '@recall/contracts';
import { api, type NotesResponse } from '@/lib/api';
import { effectiveModel, useAiStatus, useUpdateAiCredential, type AiExplanation, type AiProvider, type EssayGradeSuggestion } from '@/lib/ai';
import { Markdown } from '@/components/questions/markdown';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import Link from '@/components/ui/navigation-link';
import { cn } from '@/lib/utils';

/**
 * Which of the user's own connections answers, switchable in place when more than one is connected.
 * `usedModel` is what the provider reported for the last answer (it can be more specific than the setting).
 */
function AiSource({ usedModel }: { usedModel?: string }) {
  const status = useAiStatus();
  const update = useUpdateAiCredential();
  const s = status.data;
  if (!s?.active) return null;
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-3" data-testid="ai-source">
      {s.credentials.length > 1 ? (
        <Select
          aria-label="답할 AI 선택"
          className="h-7 px-1.5 text-[12px]"
          value={s.active.provider}
          disabled={update.isPending}
          onChange={(e) => update.mutate({ provider: e.target.value as AiProvider, active: true })}
          data-testid="ai-source-select"
        >
          {s.credentials.map((c) => <option key={c.provider} value={c.provider}>{c.label} · {effectiveModel(c)}</option>)}
        </Select>
      ) : (
        <span>{s.active.label} · <span className="font-mono">{usedModel ?? s.active.model}</span></span>
      )}
      <span>· 내 키로 요청 ·</span>
      <Link href="/settings#ai" className="underline underline-offset-2 hover:text-ink">모델 바꾸기</Link>
    </span>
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

/**
 * Essay: the AI grades the learner's answer against the rubric and suggests per-criterion points.
 * Nothing is applied until the learner presses 적용 (the self-assessment and the FSRS rating stay theirs).
 */
export function AiEssayGrade({ questionId, text, canApply, onApply }: { questionId: string; text: string; canApply: boolean; onApply: (scores: number[]) => void }) {
  const status = useAiStatus();
  const grade = useMutation({
    mutationFn: () => api<EssayGradeSuggestion>(`/ai/questions/${questionId}/essay-grade`, { method: 'POST', json: { text } }),
    onError: (e: Error) => toast.error('AI 채점 실패', { description: e.message }),
  });
  if (!status.data?.available || !status.data.active) return null;
  const g = grade.data;
  return (
    <section className="rounded-lg border border-line bg-elevated p-4" data-testid="ai-essay-grade" aria-label="AI 채점 제안">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2"><Sparkles className="h-3.5 w-3.5 text-accent" /> AI 채점 제안</h3>
        <AiSource usedModel={g?.model} />
        <div className="ml-auto flex gap-1.5">
          <Button size="sm" variant={g ? 'ghost' : 'secondary'} loading={grade.isPending} loadingLabel="AI가 채점 중…" disabled={!text.trim()} onClick={() => grade.mutate()} data-testid="ai-essay-grade-btn">{g ? '다시 채점' : 'AI로 채점'}</Button>
          {g && canApply ? <Button size="sm" variant="primary" onClick={() => { onApply(g.criteria.map((c) => c.points)); toast.success('AI 점수를 루브릭에 적용했습니다'); }} data-testid="ai-essay-apply">점수 적용</Button> : null}
        </div>
      </div>
      {!text.trim() ? <p className="mt-1 text-[12px] text-ink-3">답안을 쓰지 않아 채점할 내용이 없습니다.</p> : null}
      {g ? (
        <div className="mt-3 space-y-3 rs-pop">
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
          {g.feedback ? <Markdown className="prose-sm text-[14px]">{g.feedback}</Markdown> : null}
          {g.missing.length ? (
            <div>
              <h4 className="text-[12px] font-semibold text-ink-2">빠진 내용</h4>
              <ul className="list-disc pl-5 text-[13px] text-ink-2">{g.missing.map((m, i) => <li key={i}><Markdown inline className="prose-sm">{m}</Markdown></li>)}</ul>
            </div>
          ) : null}
          <p className="text-[11px] text-ink-3">AI 제안은 참고용입니다. 루브릭 점수와 회상 난이도 평가는 직접 정하세요.</p>
        </div>
      ) : null}
    </section>
  );
}

interface Turn { followUp: string | null; res: AiExplanation }

/** Any question type, after submitting or revealing: ask the AI for a deeper explanation, then follow-ups. */
export function AiExplainPanel({ questionId, round, answer, allowNotes }: { questionId: string; round: number; answer: AnswerPayload | null; allowNotes: boolean }) {
  const status = useAiStatus();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [followUp, setFollowUp] = useState('');
  const appendNote = useAppendToNote(questionId, round);
  const ask = useMutation({
    mutationFn: (q: string | null) => api<AiExplanation>(`/ai/questions/${questionId}/explain`, { method: 'POST', json: { answerPayload: answer, followUp: q ?? undefined, history: turns.slice(-6).map((t) => ({ question: t.followUp, answer: t.res.text })) } }),
    onSuccess: (res, q) => { setTurns((t) => [...t, { followUp: q, res }]); setFollowUp(''); },
    onError: (e: Error) => toast.error('AI 해설 실패', { description: e.message }),
  });
  if (!status.data?.available) return null;
  if (!status.data.active) {
    return (
      <p className="text-[12px] text-ink-3" data-testid="ai-connect-hint">
        <Sparkles className="mr-1 inline h-3 w-3" />AI 추가 해설·서술형 채점을 쓰려면 <Link href="/settings#ai" className="underline underline-offset-2 hover:text-ink">설정에서 내 AI 계정을 연결</Link>하세요.
      </p>
    );
  }
  if (turns.length === 0 && !ask.isPending) {
    return (
      <div className="flex flex-wrap items-center gap-2" data-testid="ai-explain">
        <Button size="sm" onClick={() => ask.mutate(null)} data-testid="ai-explain-btn"><Sparkles className="h-4 w-4 text-accent" /> AI 추가 해설</Button>
        <form className="flex min-w-0 flex-1 gap-1.5" onSubmit={(e) => { e.preventDefault(); if (followUp.trim()) ask.mutate(followUp.trim()); }}>
          <Input className="h-8 min-w-0 flex-1 text-[13px]" value={followUp} onChange={(e) => setFollowUp(e.target.value)} placeholder="또는 궁금한 점을 바로 물어보기" maxLength={2000} aria-label="AI에게 질문" />
          {followUp.trim() ? <Button size="sm" type="submit"><Send className="h-3.5 w-3.5" /></Button> : null}
        </form>
        <AiSource />
      </div>
    );
  }
  return (
    <section className="rounded-lg border border-line bg-elevated p-4" data-testid="ai-explain" aria-label="AI 추가 해설">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2"><Sparkles className="h-3.5 w-3.5 text-accent" /> AI 추가 해설</h3>
        <AiSource usedModel={turns.at(-1)?.res.model} />
      </div>
      <div className="space-y-4">
        {turns.map((t, i) => (
          <div key={i} className="space-y-1.5 rs-pop" data-testid="ai-explain-turn">
            {t.followUp ? <p className="rounded-md bg-muted/60 px-2.5 py-1.5 text-[13px] text-ink-2">Q. {t.followUp}</p> : null}
            <Markdown className="text-[15px]">{t.res.text}</Markdown>
            {allowNotes ? (
              <Button size="sm" variant="ghost" loading={appendNote.isPending && appendNote.variables?.includes(t.res.text)} onClick={() => appendNote.mutate(`**AI 해설${t.followUp ? ` — ${t.followUp}` : ''}**\n\n${t.res.text}`)}><NotebookPen className="h-3.5 w-3.5" /> 메모에 추가</Button>
            ) : null}
          </div>
        ))}
        {ask.isPending ? <p className="text-[13px] text-ink-3" role="status">AI가 해설을 쓰는 중…</p> : null}
      </div>
      <form className="mt-3 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (followUp.trim()) ask.mutate(followUp.trim()); }}>
        <Input className="h-8 min-w-0 flex-1 text-[13px]" value={followUp} onChange={(e) => setFollowUp(e.target.value)} placeholder="더 물어보기 (예: 다른 예시로 설명해 줘)" maxLength={2000} disabled={ask.isPending} aria-label="AI에게 더 물어보기" data-testid="ai-follow-up" />
        <Button size="sm" type="submit" loading={ask.isPending} disabled={!followUp.trim()}><Send className="h-3.5 w-3.5" /> 묻기</Button>
      </form>
    </section>
  );
}
