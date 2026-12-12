import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gradeAnswer, toPublicQuestion, type AnswerPayload, type Question } from '@recall/contracts';
import { AI_EXPLAIN_PRESETS, type AiChatTurn, type AiModelList, type AiStatus } from '../lib/ai';

const batch = JSON.parse(readFileSync(join(__dirname, '../../../examples/example-question-batch.json'), 'utf8'));
const question = (batch.questions as Question[]).find((q) => q.type === 'short_answer')!;
const at = '2026-12-01T00:00:00.000Z';

const status = (model: string | null): AiStatus => ({
  available: true,
  providers: [{ provider: 'openrouter', label: 'OpenRouter', defaultModel: 'anthropic/claude-sonnet-5.5' }],
  credentials: [{ provider: 'openrouter', label: 'OpenRouter', keyHint: '…9999', model, defaultModel: 'anthropic/claude-sonnet-5.5', active: true, lastUsedAt: null, updatedAt: at }],
  active: { provider: 'openrouter', label: 'OpenRouter', model: model ?? 'anthropic/claude-sonnet-5.5' },
});
// The API returns OpenRouter models cheapest first, each with its vendor's group rank (see ai-providers.ts).
const v = (id: string, label: string, rank: number) => ({ id, label, rank });
const models: AiModelList = {
  provider: 'openrouter', defaultModel: 'anthropic/claude-sonnet-5.5', current: 'deepseek/deepseek-v4.1-flash',
  models: [
    { id: 'meta-llama/llama-5-8b:free', name: 'Llama 5 8B (free)', pricing: { input: 0, output: 0 }, vendor: v('meta-llama', 'meta-llama', 4) },
    { id: 'deepseek/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', pricing: { input: 0.075, output: 0.3 }, vendor: v('deepseek', 'DeepSeek', 1) },
    { id: 'openai/gpt-5.5-mini', name: 'GPT-5.5 mini', pricing: { input: 0.4, output: 1.6 }, vendor: v('openai', 'OpenAI', 0) },
    { id: 'google/gemini-3-flash', name: 'Gemini 3 Flash', pricing: { input: 0.3, output: 2.5 }, vendor: v('google', 'Google', 2) },
    { id: 'anthropic/claude-sonnet-5.5', name: 'Claude Sonnet 5.5', pricing: { input: 3, output: 15 }, vendor: v('anthropic', 'Anthropic', 3) },
    { id: 'openai/gpt-5.5', name: 'GPT-5.5', pricing: { input: 5, output: 30 }, vendor: v('openai', 'OpenAI', 0) },
    { id: 'openrouter/auto', name: 'Auto Router', pricing: null, vendor: v('openrouter', 'openrouter', 5) },
  ],
};

function queueItem() {
  return { questionId: question.id, externalId: question.id, question: toPublicQuestion(question), type: question.type,
    deck: { id: 'deck', title: 'AI 테스트', subject: '과목' }, hasHint: false, reviewRound: 1, noteCount: 0,
    card: { status: 'NEW', version: 0, flagged: false }, preview: null, position: 0 };
}
function sessionResponse(resumed: boolean) {
  return {
    resumed,
    queue: { scope: 'all', mode: 'cram', deck: null, counts: { total: 1 } },
    session: { id: 'ai-session', mode: 'cram', startedAt: at, endedAt: null, lastPosition: 0, lastActiveAt: at },
    items: [{ position: 0, questionId: question.id, reviewRound: 1, skipped: false, phase: null, answerPayload: null, revealedBeforeAnswer: false, hintUsed: false, createdAt: at, updatedAt: at }],
    newItems: resumed ? [] : [queueItem()],
    reviews: [],
    cards: [],
  };
}

/** Deterministic API for the settings page and a one-card cram session; returns the recorded AI writes. */
async function mockApp(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const ai = { errors, model: 'deepseek/deepseek-v4.1-flash' as string | null, patches: [] as unknown[], asks: [] as { followUp?: string; preset?: string }[], answerText: '설명입니다.' };
  await page.context().addCookies([{ name: 'authjs.session-token', value: 'ui-test-session', url: process.env.E2E_BASE_URL ?? 'http://localhost:3000' }]);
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
    if (path === '/ai/status') return json(status(ai.model));
    if (path === '/ai/credentials/openrouter/models') return json(models);
    if (path === '/ai/credentials/openrouter' && r.method() === 'PATCH') {
      const body = r.postDataJSON() as { model?: string | null };
      ai.patches.push(body);
      ai.model = body.model ?? null;
      return json(status(ai.model));
    }
    if (path.endsWith('/chat')) return json({ turns: [] });
    if (path.endsWith('/explain')) {
      const body = r.postDataJSON() as { followUp?: string; preset?: string };
      ai.asks.push(body);
      // Recorded like the API does: "[preset label] own words".
      const label = AI_EXPLAIN_PRESETS.find((p) => p.key === body.preset)?.label;
      const followUp = label ? `[${label}]${body.followUp ? ` ${body.followUp}` : ''}` : body.followUp ?? null;
      const turn: AiChatTurn = { id: `t${ai.asks.length}`, questionId: question.id, reviewRound: 1, followUp, text: ai.answerText, provider: 'openrouter', model: ai.model ?? 'anthropic/claude-sonnet-5.5', createdAt: at };
      return json(turn);
    }
    if (path === '/study/sessions/open') return json(sessionResponse(false));
    if (/^\/study\/sessions\/[^/]+\/state$/.test(path)) return json(sessionResponse(true));
    if (/^\/study\/sessions\/[^/]+\/(position|items)/.test(path)) return json({});
    if (path.endsWith('/notes')) return json({ notes: [] });
    if (path === '/study/visit') return json({ lastStudiedAt: at });
    if (path.endsWith('/grade')) {
      const payload = r.postDataJSON() as { answerPayload: AnswerPayload | null };
      return json({ questionId: question.id, grade: gradeAnswer(question, payload.answerPayload), explanation: question.explanation, answerKey: { type: question.type, answer: (question as { answer: unknown }).answer } });
    }
    if (path.startsWith('/reviews/responses/')) return json({ items: [] });
    if (path.endsWith('/llm-links')) return json({ questionId: question.id, currentRound: 1, links: [] });
    return route.continue();
  });
  return ai;
}

test('the AI model picker lists models cheapest first, groups them by vendor on demand, and saves a pick at once', async ({ page }) => {
  const ai = await mockApp(page);
  await page.goto('/settings#ai');
  const trigger = page.getByTestId('ai-model-picker-openrouter');
  await expect(trigger).toContainText('deepseek/deepseek-v4.1-flash');
  await trigger.click();
  const options = page.getByTestId('ai-model-option');
  const ids = () => options.evaluateAll((els) => els.map((e) => e.getAttribute('data-model')));
  // Default: 기본값 row first (a non-default model is chosen), then every vendor mixed, cheapest first, no vendor headings.
  await expect(options.first()).toContainText('기본값으로');
  await expect.poll(ids).toEqual(['', 'meta-llama/llama-5-8b:free', 'deepseek/deepseek-v4.1-flash', 'openai/gpt-5.5-mini', 'google/gemini-3-flash', 'anthropic/claude-sonnet-5.5', 'openai/gpt-5.5', 'openrouter/auto']);
  await expect(page.getByTestId('ai-model-vendor')).toHaveCount(0);
  const toggle = page.getByTestId('ai-model-view-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(options.nth(1)).toContainText('무료');
  await expect(options.nth(2)).toContainText('$0.075 / $0.3');
  await expect(options.nth(3)).toContainText('$0.4 / $1.6');
  await expect(options.nth(7)).toContainText('가격 변동');
  await expect(options.nth(4).locator('img')).toHaveAttribute('src', '/ai-vendors/gemini-color.svg');

  // 벤더사별로 보기: grouped (OpenAI > DeepSeek > Google > Anthropic > …), still cheapest first inside each, focus stays in search.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('ai-model-search')).toBeFocused();
  await expect(page.getByTestId('ai-model-vendor')).toHaveText([/OpenAI$/, /DeepSeek$/, /Google$/, /Anthropic$/, /meta-llama$/, /openrouter$/]);
  await expect.poll(ids).toEqual(['', 'openai/gpt-5.5-mini', 'openai/gpt-5.5', 'deepseek/deepseek-v4.1-flash', 'google/gemini-3-flash', 'anthropic/claude-sonnet-5.5', 'meta-llama/llama-5-8b:free', 'openrouter/auto']);
  // Every listed vendor here has an official logo (OpenAI/Anthropic/OpenRouter as text-coloured masks).
  await expect(page.getByTestId('ai-model-vendor').locator('[data-logo=""]')).toHaveCount(0);
  await page.waitForTimeout(300); // let the open animation finish
  await page.screenshot({ path: `/tmp/recall-ai-settings-menu-${page.viewportSize()!.width}.png` });
  // The choice is remembered when the picker opens again.
  await page.keyboard.press('Escape');
  await trigger.click();
  await expect(page.getByTestId('ai-model-view-toggle')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('ai-model-vendor').first()).toHaveText(/OpenAI$/);
  await expect(page.getByTestId('ai-model-menu')).toContainText('1M 토큰당 입력 / 출력 (USD)');
  // The chosen model's price shows on the trigger once the list is loaded.
  await expect(trigger).toContainText('입력 $0.075 · 출력 $0.3');

  await page.getByTestId('ai-model-search').fill('gemini');
  await expect(options).toHaveCount(2); // the match + "이 이름 그대로 사용"
  await page.keyboard.press('Enter');
  await expect.poll(() => ai.patches).toEqual([{ model: 'google/gemini-3-flash' }]);
  await expect(trigger).toContainText('google/gemini-3-flash');
  await expect(trigger).toContainText('입력 $0.3 · 출력 $2.5');

  // A name that is not listed can still be used as is.
  await trigger.click();
  await page.getByTestId('ai-model-search').fill('vendor/brand-new-model');
  await page.getByTestId('ai-model-option').filter({ hasText: '이 이름 그대로 사용' }).click();
  await expect.poll(() => ai.patches.at(-1)).toEqual({ model: 'vendor/brand-new-model' });
  expect(ai.errors).toEqual([]);
});

test('the study AI panel asks in a multi-line box and switches the model in place', async ({ page }) => {
  const ai = await mockApp(page);
  await page.goto('/study/all?mode=cram');
  await page.getByTestId('reveal-btn').click();
  await expect(page.getByTestId('result')).toBeVisible();

  const ask = page.getByTestId('ai-ask');
  await expect(ask).toBeVisible();
  expect(await ask.evaluate((el) => el.tagName)).toBe('TEXTAREA');
  // The copy/prompt tools sit right above the AI panel, below the explanation.
  const tools = (await page.getByTestId('result-tools').boundingBox())!;
  const panel = (await page.getByTestId('ai-explain').boundingBox())!;
  expect(tools.y + tools.height).toBeLessThanOrEqual(panel.y + 1);
  expect(tools.y).toBeGreaterThan((await page.getByTestId('verdict').boundingBox())!.y);
  // The model line sits below the question box, not beside it.
  const askBox = (await ask.boundingBox())!;
  const sourceBox = (await page.getByTestId('ai-source').boundingBox())!;
  expect(sourceBox.y).toBeGreaterThanOrEqual(askBox.y + askBox.height - 1);
  await ask.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `/tmp/recall-ai-panel-${page.viewportSize()!.width}.png` });

  await page.getByTestId('ai-model-picker-openrouter').click();
  await expect(page.getByTestId('ai-model-option').nth(2)).toContainText('$0.075');
  await page.waitForTimeout(300); // let the open animation finish
  await page.screenshot({ path: `/tmp/recall-ai-model-menu-${page.viewportSize()!.width}.png` });
  await page.getByTestId('ai-model-option').filter({ hasText: 'Gemini 3 Flash' }).click();
  await expect.poll(() => ai.patches).toEqual([{ model: 'google/gemini-3-flash' }]);
  await expect(page.getByTestId('ai-model-picker-openrouter')).toContainText('google/gemini-3-flash');

  // Shift+Enter is a new line; Enter sends the whole multi-line question, which shows as the learner's bubble.
  await ask.fill('첫 줄');
  await ask.press('Shift+Enter');
  await ask.pressSequentially('둘째 줄');
  await ask.press('Enter');
  await expect.poll(() => ai.asks.length).toBe(1);
  expect(ai.asks[0]).toMatchObject({ followUp: '첫 줄\n둘째 줄' });
  expect(ai.asks[0]!.preset).toBeUndefined();
  const turns = page.getByTestId('ai-explain-turn');
  await expect(turns.first()).toContainText('설명입니다.');
  await expect(page.getByTestId('ai-request').first()).toContainText('내 질문');
  await expect(page.getByTestId('ai-request').first()).toContainText('둘째 줄');
  const followUp = page.getByTestId('ai-follow-up');
  await expect(followUp).toBeVisible();
  await expect(followUp).toHaveValue('');

  // A preset button sends that style, with whatever is typed going along; the bubble shows the preset as a chip.
  await expect(page.getByTestId('ai-presets').getByRole('button')).toHaveText([/전혀 모르는 노베 수준 설명/, /그래픽·표·차트로 부가 설명/, /헷갈리는 포인트·암기법/]);
  await followUp.fill('핸드셰이크');
  await expect(page.getByTestId('ai-presets')).toContainText('적은 질문도 함께 보냅니다');
  await page.getByTestId('ai-preset-visual').click();
  await expect.poll(() => ai.asks.at(-1)).toMatchObject({ preset: 'visual', followUp: '핸드셰이크' });
  await expect(turns).toHaveCount(2);
  const bubble = page.getByTestId('ai-request').nth(1);
  await expect(bubble.getByTestId('ai-request-preset')).toHaveText(/그래픽·표·차트로 부가 설명/);
  await expect(bubble).toContainText('핸드셰이크');
  await page.getByTestId('ai-preset-beginner').click();
  await expect.poll(() => ai.asks.at(-1)).toMatchObject({ preset: 'beginner' });
  expect(ai.asks.at(-1)!.followUp).toBeUndefined();
  await expect(turns).toHaveCount(3);
  // The learner's bubble is right-aligned and coloured, unlike the full-width answer.
  const box = (await bubble.locator('> div').boundingBox())!;
  const answer = (await turns.nth(1).locator('.prose-q').boundingBox())!;
  expect(box.x + box.width).toBeGreaterThan(answer.x + answer.width - 2);
  expect(box.x).toBeGreaterThan(answer.x + 8);
  await turns.nth(1).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `/tmp/recall-ai-thread-${page.viewportSize()!.width}.png` });
  expect(ai.errors).toEqual([]);
});

// A slider widget the way the visual preset asks for one; it also probes what the sandbox lets it reach.
const LIVE_WIDGET = `슬라이더를 움직여 보세요.

\`\`\`html-live
<label>창 크기 <input id="w" type="range" min="1" max="10" value="3"> <b id="v">3</b></label>
<div id="bar" style="height:20px;width:30%;background:var(--accent);transition:width .2s"></div>
<p id="probe"></p>
<script>
  const w = document.getElementById('w');
  w.addEventListener('input', () => { document.getElementById('v').textContent = w.value; document.getElementById('bar').style.width = w.value * 10 + '%'; });
  const reach = [];
  try { reach.push('parent:' + parent.document.title); } catch { reach.push('parent:blocked'); }
  try { reach.push('storage:' + localStorage.length); } catch { reach.push('storage:blocked'); }
  try { reach.push('cookie:' + document.cookie); } catch { reach.push('cookie:blocked'); }
  document.getElementById('probe').textContent = reach.join(' ') + ' theme:' + window.recall.theme + ' ink:' + (getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() ? 'set' : 'missing');
</script>
\`\`\``;

test('an html-live block in an AI answer runs its script in a sandbox that cannot reach the app', async ({ page }) => {
  const ai = await mockApp(page);
  ai.answerText = LIVE_WIDGET;
  await page.goto('/study/all?mode=cram');
  await page.getByTestId('reveal-btn').click();
  await page.getByTestId('ai-ask').fill('그림으로');
  await page.getByTestId('ai-ask').press('Enter');
  const block = page.getByTestId('html-live-block');
  await expect(block).toBeVisible();
  const frame = page.frameLocator('[data-testid="html-live-block"] iframe');
  // No parent DOM, no storage, no cookies (WebKit returns '' instead of throwing); the app's colours arrive.
  await expect(frame.locator('#probe')).toHaveText(/^parent:blocked storage:blocked cookie:(blocked)? theme:light ink:set$/);
  await frame.locator('#w').fill('8');
  await expect(frame.locator('#v')).toHaveText('8');
  // The frame grows to its content instead of a fixed box with a scrollbar.
  const height = await block.locator('iframe').evaluate((el) => el.getBoundingClientRect().height);
  expect(height).toBeGreaterThan(60);
  expect(height).toBeLessThan(200);
  await block.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `/tmp/recall-html-live-${page.viewportSize()!.width}.png` });
  expect(ai.errors).toEqual([]);
});
