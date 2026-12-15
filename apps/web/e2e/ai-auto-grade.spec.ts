import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gradeAnswer, toPublicQuestion, type AnswerPayload, type EssayQuestion, type Question, type RecallCardQuestion } from '@recall/contracts';
import type { AiStatus, EssayGradeSuggestion } from '../lib/ai';

/* Essays and flashcards: Enter submits (Shift+Enter = new line), the AI grades at once and its result fills the
 * self-assessment; 다시 채점 grades again and re-applies. Fully mocked API (no DB needed). */

const load = (f: string) => JSON.parse(readFileSync(join(__dirname, '../../../examples', f), 'utf8')).questions as Question[];
const essay = load('example-question-batch.json').find((q) => q.type === 'essay') as EssayQuestion;
const card = load('example-extended-batch.json').find((q) => q.type === 'recall_card' && !q.answer?.acceptedAnswers?.length) as RecallCardQuestion;
const at = '2026-12-01T00:00:00.000Z';

const status: AiStatus = {
  available: true,
  providers: [{ provider: 'openrouter', label: 'OpenRouter', defaultModel: 'anthropic/claude-sonnet-5.5' }],
  credentials: [{ provider: 'openrouter', label: 'OpenRouter', keyHint: '…9999', model: null, defaultModel: 'anthropic/claude-sonnet-5.5', active: true, lastUsedAt: null, updatedAt: at }],
  active: { provider: 'openrouter', label: 'OpenRouter', model: 'anthropic/claude-sonnet-5.5' },
};

/** One-card cram session for `question`; `replies` are the AI's grades in order (each re-grade takes the next). */
async function mockApp(page: Page, question: Question, replies: ((text: string, n: number) => Omit<EssayGradeSuggestion, 'questionId' | 'reviewRound' | 'answerText' | 'provider' | 'model' | 'gradedAt'>)[]) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const ai = { errors, grades: [] as string[], saved: [] as EssayGradeSuggestion[] };
  await page.context().addCookies([{ name: 'authjs.session-token', value: 'ui-test-session', url: process.env.E2E_BASE_URL ?? 'http://localhost:3000' }]);
  const item = { questionId: question.id, externalId: question.id, question: toPublicQuestion(question), type: question.type, deck: { id: 'deck', title: 'AI 채점', subject: '과목' }, hasHint: false, reviewRound: 1, noteCount: 0, card: { status: 'NEW', version: 0, flagged: false }, preview: null, position: 0 };
  const session = (resumed: boolean) => ({
    resumed,
    queue: { scope: 'all', mode: 'cram', deck: null, counts: { total: 1 } },
    session: { id: 'grade-session', mode: 'cram', startedAt: at, endedAt: null, lastPosition: 0, lastActiveAt: at },
    items: [{ position: 0, questionId: question.id, reviewRound: 1, skipped: false, phase: null, answerPayload: null, revealedBeforeAnswer: false, hintUsed: false, createdAt: at, updatedAt: at }],
    newItems: resumed ? [] : [item],
    reviews: [],
    cards: [],
  });
  await page.route('**/*', async (route) => {
    const r = route.request();
    if (!['fetch', 'xhr'].includes(r.resourceType()) || r.headers()['rsc'] === '1') return route.continue();
    const path = new URL(r.url()).pathname;
    const json = (value: unknown) => route.fulfill({ json: value });
    if (path === '/api/auth/session') return json({ user: { name: 'Tester', email: 'ui@test.local' }, expires: '2099-01-01' });
    if (path === '/api/token') return json({ token: 'ui-test', expiresAt: Date.now() + 3600_000 });
    if (path === '/settings') return json({ shortcutsEnabled: true, essayAnswerView: 'plain', shuffleChoices: false, hideRound: false });
    if (path === '/subjects' || path.endsWith('/subjects') || path === '/decks') return json([]);
    if (path === '/shares/received/count') return json({ pending: 0 });
    if (path === '/ai/status') return json(status);
    if (path === '/ai/credentials/openrouter/models') return json({ provider: 'openrouter', defaultModel: 'anthropic/claude-sonnet-5.5', current: 'anthropic/claude-sonnet-5.5', models: [] });
    if (path.endsWith('/chat')) return json({ turns: [] });
    if (path.endsWith('/essay-grades')) return json({ questionId: question.id, grades: ai.saved });
    if (path.endsWith('/essay-grade')) {
      const { text } = r.postDataJSON() as { text: string };
      ai.grades.push(text);
      const n = ai.grades.length;
      const g: EssayGradeSuggestion = { questionId: question.id, reviewRound: 1, answerText: text, provider: 'openrouter', model: 'anthropic/claude-sonnet-5.5', gradedAt: new Date(Date.parse(at) + n * 1000).toISOString(), ...replies[Math.min(n, replies.length) - 1]!(text, n) };
      ai.saved = [g];
      await new Promise((res) => setTimeout(res, 300)); // the panel shows its grading state meanwhile
      return json(g);
    }
    if (path === '/study/sessions/open') return json(session(false));
    if (/^\/study\/sessions\/[^/]+\/state$/.test(path)) return json(session(true));
    if (/^\/study\/sessions\/[^/]+\/(position|items)/.test(path)) return json({});
    if (path.endsWith('/notes')) return json({ notes: [] });
    if (path === '/study/visit') return json({ lastStudiedAt: at });
    if (path.endsWith('/grade')) {
      const payload = r.postDataJSON() as { answerPayload: AnswerPayload | null };
      const answerKey = question.type === 'recall_card' ? { type: question.type, back: question.back, answer: question.answer } : { type: question.type, answer: (question as { answer: unknown }).answer };
      return json({ questionId: question.id, grade: gradeAnswer(question, payload.answerPayload), explanation: question.explanation, answerKey });
    }
    if (path.startsWith('/reviews/responses/')) return json({ items: [] });
    if (path.endsWith('/llm-links')) return json({ questionId: question.id, currentRound: 1, links: [] });
    return route.continue();
  });
  return ai;
}

const essayReply = (points: number[]) => () => {
  const criteria = essay.answer.rubric.map((r, i) => ({ index: i, criterion: r.criterion, maxPoints: r.maxPoints, points: Math.min(points[i] ?? 0, r.maxPoints), comment: `${r.criterion} 판정` }));
  return { criteria, total: criteria.reduce((a, c) => a + c.points, 0), maxScore: essay.answer.maxScore, feedback: '전반적으로 좋습니다.', missing: [] };
};
const cardReply = (verdict: 'correct' | 'partial' | 'wrong') => () => {
  const points = { correct: 2, partial: 1, wrong: 0 }[verdict];
  return { criteria: [{ index: 0, criterion: '뒷면 내용을 떠올렸는가', maxPoints: 2, points, comment: `${verdict} 판정 이유` }], total: points, maxScore: 2, feedback: '', missing: [], verdict };
};

test('essay: Enter submits, the AI grades at once and fills the rubric; 다시 채점 re-applies', async ({ page }) => {
  const first = essay.answer.rubric.map((r) => r.maxPoints - 1);
  const second = essay.answer.rubric.map(() => 1);
  const ai = await mockApp(page, essay, [essayReply(first), essayReply(second)]);
  await page.goto('/study/all?mode=cram');
  const box = page.getByLabel('서술형 답안');
  await box.fill('TCP는 연결 지향이다.');
  await box.press('Shift+Enter');
  await box.pressSequentially('UDP는 비연결이다.');
  await expect(page.getByTestId('study-screen')).toHaveAttribute('data-phase', 'answering');
  await expect(box).toHaveValue('TCP는 연결 지향이다.\nUDP는 비연결이다.');
  await box.press('Enter');

  await expect(page.getByTestId('result')).toBeVisible();
  await expect(page.getByTestId('ai-grade-applied')).toBeVisible();
  expect(ai.grades).toEqual(['TCP는 연결 지향이다.\nUDP는 비연결이다.']);
  const rubric = page.getByTestId('rubric');
  const checked = (i: number) => rubric.getByRole('radiogroup').nth(i).locator('[aria-checked="true"]');
  for (const [i, p] of first.entries()) await expect(checked(i)).toHaveText(String(p));
  await expect(rubric).toContainText(`${first.reduce((a, b) => a + b, 0)} / ${essay.answer.maxScore}점`);
  await page.getByTestId('ai-essay-grade').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `/tmp/recall-ai-auto-grade-essay-${page.viewportSize()!.width}.png`, fullPage: true });

  // A manual change stays; 다시 채점 grades again and applies the new result.
  await rubric.getByRole('radiogroup').first().getByRole('radio', { name: '0' }).click();
  await expect(checked(0)).toHaveText('0');
  await page.getByTestId('ai-essay-grade-btn').click();
  await expect.poll(() => ai.grades.length).toBe(2);
  for (const [i, p] of second.entries()) await expect(checked(i)).toHaveText(String(p));
  expect(ai.errors).toEqual([]);
});

test('flashcard: Enter submits, the AI verdict fills 떠올렸나요?; 다시 채점 re-applies', async ({ page }) => {
  const ai = await mockApp(page, card, [cardReply('correct'), cardReply('partial')]);
  await page.goto('/study/all?mode=cram');
  const box = page.getByLabel('회상 답안');
  await box.fill('CPU가 다른 프로세스로 바꿀 때');
  await box.press('Shift+Enter');
  await box.pressSequentially('PCB에 상태 저장/복원');
  await expect(page.getByTestId('study-screen')).toHaveAttribute('data-phase', 'answering');
  await box.press('Enter');

  await expect(page.getByTestId('card-back')).toBeVisible();
  await expect(page.getByTestId('ai-grade-verdict')).toHaveAttribute('data-verdict', 'correct');
  await expect(page.getByTestId('ai-grade-applied')).toBeVisible();
  const selfCheck = page.getByTestId('self-check');
  await expect(selfCheck.getByRole('radio', { name: /맞음/ })).toHaveAttribute('aria-checked', 'true');
  expect(ai.grades).toEqual(['CPU가 다른 프로세스로 바꿀 때\nPCB에 상태 저장/복원']);
  await page.getByTestId('ai-essay-grade').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `/tmp/recall-ai-auto-grade-card-${page.viewportSize()!.width}.png`, fullPage: true });

  await page.getByTestId('ai-essay-grade-btn').click();
  await expect(page.getByTestId('ai-grade-verdict')).toHaveAttribute('data-verdict', 'partial');
  await expect(selfCheck.getByRole('radio', { name: /틀림/ })).toHaveAttribute('aria-checked', 'true');
  expect(ai.grades).toHaveLength(2);
  expect(ai.errors).toEqual([]);
});
