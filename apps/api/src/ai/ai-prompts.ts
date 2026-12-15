/**
 * Prompts for the two AI features and the parser for the grader's JSON. Pure functions (unit-tested).
 * The AI only grades: its essay points and flashcard verdict fill the learner's self-assessment (which they can
 * change or re-grade), and FSRS ratings stay theirs.
 */
import { answerInLabels, onScreenQuestion, type AnswerPayload, type EssayQuestion, type GradeResult, type Question, type RecallCardQuestion } from '@recall/contracts';

export const MAX_ESSAY_CHARS = 20_000;
export const MAX_FOLLOW_UP_CHARS = 2_000;
export const MAX_HISTORY_TURNS = 6;
const MAX_HISTORY_ANSWER_CHARS = 6_000;

/** Earlier turns of the same explanation thread (the AI's previous answers and the learner's questions). */
export interface ExplainTurn {
  question?: string | null;
  answer: string;
  /** Saved turns: the review round and on-screen view seed it was asked under (the numbering differs per round). */
  reviewRound?: number;
  viewSeed?: string | null;
}

const LABELED_LISTS = ['choices', 'reasons', 'left', 'right', 'items', 'categories', 'statements', 'rows'] as const;
const LEGEND_TEXT_CHARS = 80;

/**
 * "1 = …, 2 = …" for every labeled list of the question as shown under `seed`; empty when the type shows no labels.
 * Lets the model read an earlier turn that used another round's numbering.
 */
export function numberingLegend(q: Question, seed: string | null): string {
  const shown = onScreenQuestion(q, seed, null) as unknown as Record<string, unknown>;
  const lines: string[] = [];
  for (const key of LABELED_LISTS) {
    const list = shown[key];
    if (!Array.isArray(list) || !list.every((x) => x && typeof x === 'object' && typeof (x as { label?: unknown }).label === 'string')) continue;
    const entries = (list as { label: string; text?: unknown }[]).map((x) => `${x.label} = ${typeof x.text === 'string' ? x.text.replace(/\s+/g, ' ').slice(0, LEGEND_TEXT_CHARS) : '?'}`);
    lines.push(`${key}: ${entries.join(' | ')}`);
  }
  return lines.join('\n');
}

export interface EssayGradeCriterion {
  index: number;
  criterion: string;
  maxPoints: number;
  points: number;
  comment: string;
}

/** Flashcard (recall_card) verdict: the learner recalled the back side fully, partly, or not. */
export type RecallVerdict = 'correct' | 'partial' | 'wrong';
export const RECALL_VERDICTS: readonly RecallVerdict[] = ['correct', 'partial', 'wrong'];
const RECALL_POINTS: Record<RecallVerdict, number> = { correct: 2, partial: 1, wrong: 0 };
export const RECALL_CRITERION = '뒷면 내용을 떠올렸는가';

/**
 * An AI grade, saved per question and review round. Essays: one entry per rubric criterion. Flashcards: one
 * criterion (2 = correct, 1 = partial, 0 = wrong) plus `verdict`, so both render the same way.
 */
export interface EssayGradeSuggestion {
  criteria: EssayGradeCriterion[];
  total: number;
  maxScore: number;
  feedback: string;
  missing: string[];
  verdict?: RecallVerdict;
}

const GRADER_SYSTEM = `You are a strict but fair grader for a spaced-repetition study app.
Grade the learner's essay answer against the rubric. Award points per rubric criterion as an integer between 0 and that criterion's maxPoints.
Judge meaning, not wording: a paraphrase that states the same idea earns the points; a vague or wrong statement does not.
Never invent rubric criteria. Base every judgement on the model answer and rubric given.
Write comments, feedback and missing items in the same language as the question.
Respond with ONE JSON object and nothing else, in this shape:
{"criteria":[{"index":0,"points":0,"comment":"why"}],"feedback":"2-4 sentences of overall feedback (Markdown allowed)","missing":["key idea the answer lacks"]}`;

export function essayGradePrompt(q: EssayQuestion, answerText: string) {
  const rubric = q.answer.rubric.map((r, i) => ({ index: i, criterion: r.criterion, maxPoints: r.maxPoints, guidance: r.guidance }));
  const segments = q.answer.modelAnswerSegments?.map((s) => ({ text: s.text, points: s.points, criterion: s.rubricIndex }));
  const user = [
    `# Question\n${q.prompt}`,
    `# Model answer\n${q.answer.modelAnswer}`,
    segments?.length ? `# Model answer sentences with their points (criterion = rubric index)\n${JSON.stringify(segments, null, 1)}` : null,
    `# Rubric (max score ${q.answer.maxScore})\n${JSON.stringify(rubric, null, 1)}`,
    `# Learner's answer\n${answerText.trim() ? answerText.slice(0, MAX_ESSAY_CHARS) : '(empty)'}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  return { system: GRADER_SYSTEM, user };
}

const RECALL_GRADER_SYSTEM = `You are a strict but fair grader for a spaced-repetition flashcard app.
The learner saw the front of a flashcard and typed what they recalled. Compare it with the back side.
Judge meaning, not wording: a paraphrase, synonym, abbreviation or different language that states the same fact is correct; spelling slips are fine.
"correct" = the essential content of the back is there and nothing stated is wrong. "partial" = some of the key content is there but an essential part is missing or slightly off. "wrong" = the key content is missing, wrong or contradicts the back.
Base every judgement on the back side (and accepted answers if given); do not reward extra facts that are not asked for.
Write the comment, feedback and missing items in the same language as the card.
Respond with ONE JSON object and nothing else, in this shape:
{"verdict":"correct|partial|wrong","comment":"one sentence on why","feedback":"1-3 sentences of feedback (Markdown allowed)","missing":["key idea the answer lacks"]}`;

export function recallGradePrompt(q: RecallCardQuestion, answerText: string) {
  const user = [
    `# Front\n${q.prompt}`,
    `# Back\n${q.back}`,
    q.answer?.acceptedAnswers?.length ? `# Accepted short answers\n${q.answer.acceptedAnswers.join(' | ')}` : null,
    `# Learner's answer\n${answerText.trim() ? answerText.slice(0, MAX_ESSAY_CHARS) : '(empty)'}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  return { system: RECALL_GRADER_SYSTEM, user };
}

/** Validates the flashcard grader's reply; null when it has no usable verdict. */
export function parseRecallGrade(text: string): EssayGradeSuggestion | null {
  const raw = extractJsonObject(text) as { verdict?: unknown; comment?: unknown; feedback?: unknown; missing?: unknown } | null;
  const verdict = typeof raw?.verdict === 'string' ? (raw.verdict.trim().toLowerCase() as RecallVerdict) : null;
  if (!raw || !verdict || !RECALL_VERDICTS.includes(verdict)) return null;
  const points = RECALL_POINTS[verdict];
  return {
    criteria: [{ index: 0, criterion: RECALL_CRITERION, maxPoints: 2, points, comment: typeof raw.comment === 'string' ? raw.comment : '' }],
    total: points,
    maxScore: 2,
    feedback: typeof raw.feedback === 'string' ? raw.feedback : '',
    missing: Array.isArray(raw.missing) ? raw.missing.filter((m): m is string => typeof m === 'string').slice(0, 10) : [],
    verdict,
  };
}

/** First balanced {...} block in the text (models sometimes wrap JSON in prose or code fences). */
export function extractJsonObject(text: string): unknown {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Validates and clamps the grader's reply against the rubric; null when it is not usable. */
export function parseEssayGrade(q: EssayQuestion, text: string): EssayGradeSuggestion | null {
  const raw = extractJsonObject(text) as { criteria?: unknown; feedback?: unknown; missing?: unknown } | null;
  if (!raw || !Array.isArray(raw.criteria)) return null;
  const byIndex = new Map<number, { points?: unknown; comment?: unknown }>();
  for (const c of raw.criteria as { index?: unknown; points?: unknown; comment?: unknown }[]) {
    if (c && typeof c.index === 'number' && Number.isInteger(c.index)) byIndex.set(c.index, c);
  }
  const criteria = q.answer.rubric.map((r, i) => {
    const c = byIndex.get(i);
    const n = typeof c?.points === 'number' && Number.isFinite(c.points) ? Math.round(c.points) : 0;
    return { index: i, criterion: r.criterion, maxPoints: r.maxPoints, points: Math.min(r.maxPoints, Math.max(0, n)), comment: typeof c?.comment === 'string' ? c.comment : '' };
  });
  if (byIndex.size === 0) return null;
  return {
    criteria,
    total: criteria.reduce((a, c) => a + c.points, 0),
    maxScore: q.answer.maxScore,
    feedback: typeof raw.feedback === 'string' ? raw.feedback : '',
    missing: Array.isArray(raw.missing) ? raw.missing.filter((m): m is string => typeof m === 'string').slice(0, 10) : [],
  };
}

/** How to write a runnable ```html-live block (web `HtmlLiveBlock`: sandboxed iframe, full JS). */
const HTML_LIVE_GUIDE = `a self-contained HTML snippet with CSS and <script> that runs with full JavaScript in a sandboxed frame (no access to the app, cookies or storage; libraries may be loaded from https://cdn.jsdelivr.net, e.g. Chart.js, D3, Plotly, p5, three.js). Use it whenever interaction teaches more than a still picture: sliders that change a parameter and redraw a graph or simulation ("what happens if..."), buttons that step through a process or animate it, select boxes or toggles that switch between cases, a small form or quiz that checks the learner's input and explains, live calculators, interactive Chart.js/D3 charts. Make it polished and lively: clear layout, smooth transitions, hover states, labelled controls with the current value shown, a sensible starting state that already shows something meaningful. Colours: the CSS variables --ink, --ink-2, --ink-3, --line, --accent, --ok, --bad, --warn, --bg-elevated (also in window.recall.colors, with window.recall.theme = "light" | "dark") so it reads in both themes; keep the background transparent. The frame is about 100% of the text column wide (often 360-760 px) and grows to its content height: make it responsive, no fixed widths over 360 px, no alert/prompt/confirm, no pop-ups. Keep it under about 6 KB of code (it does not count toward any word limit) and make sure it runs without errors; finish the block even if that means less prose`;

const EXPLAIN_SYSTEM = `You are a patient tutor inside a spaced-repetition study app.
The learner just answered a question and wants a deeper explanation than the one bundled with it.
Explain why the correct answer is correct, and if the learner's answer is wrong or partial, pinpoint the misunderstanding.
Add one memorable way to remember it (a contrast, mnemonic or example) when it helps.
Stay grounded in the question, its answer key and explanation; say so when something is uncertain instead of guessing.
Answer in the same language as the question, in Markdown (GFM; LaTeX math with $...$ is supported). Keep it under about 300 words unless the request below sets another length or the learner asks for more.
Visuals are rendered too: \`\`\`mermaid diagrams, \`\`\`svg drawings, GFM tables and \`\`\`html-live blocks. Use one when it explains better than prose, never as decoration. Interactive html-live elements (sliders, buttons, select boxes, toggles, small forms or quizzes, simulations, animated step-throughs, interactive charts) are encouraged when the concept has a parameter to vary, a process over time, cause and effect or cases to compare, or the learner asks for one. An \`\`\`html-live block is ${HTML_LIVE_GUIDE}.
The learner sees the question exactly as given under "Question as shown on screen": its lists are in on-screen order and each entry's "label" is the number or letter printed next to it. Ids and the original order are internal; never mention them.
The order of options changes every review round, so a number alone is ambiguous later. Whenever you refer to an option, statement, item, row or category, write its on-screen label in parentheses followed by a short paraphrase of its content, e.g. "(2) 서버가 SYN+ACK를 보낸다". Never refer to one by its number or letter alone.
The bundled explanation may number options in their original order; do not copy its numbering, use the on-screen labels.
Earlier turns may come from another review round with a different numbering; their numbering is listed with them. Follow the content, not the number, and answer with the current on-screen labels.`;

/**
 * The explanation styles the study panel offers as one-click buttons. `label` is what the learner sees and what the
 * saved turn records (as "[label] their own words"); `instruction` replaces the generic "explain more deeply" request.
 */
export const EXPLAIN_PRESETS = {
  beginner: {
    label: '전혀 모르는 노베 수준 설명',
    instruction: `Explain this to someone who has never studied the subject.
- Assume no background. Define every technical term in plain everyday words the first time it appears, and build up from the most basic idea, step by step, before reaching the answer.
- Use one everyday analogy that maps onto the core idea, and say in one line where the analogy stops working.
- Then walk through the question itself: what it is really asking, why the correct answer is correct, and, if the learner answered, why their answer is or is not right.
- Short paragraphs and numbered steps, no jargon left unexplained. Finish with a 2-3 line plain-language recap headed "한 줄 요약" (or its equivalent in the question's language).
- Up to about 600 words.`,
  },
  visual: {
    label: '그래픽·표·차트로 부가 설명',
    instruction: `Explain this mainly through visuals; the app renders the following inside your Markdown:
- a \`\`\`mermaid block (flowchart, sequenceDiagram, stateDiagram-v2, classDiagram, erDiagram, mindmap, timeline, pie, quadrantChart) for processes, message exchanges, state changes, structures and hierarchies. Wrap any label with spaces or punctuation in double quotes (A["x (y)"]), keep each diagram under about 15 nodes, and make sure the syntax is valid;
- a GFM table to compare options, cases or properties side by side; when the learner's answer differs from the correct one, include a row or column that contrasts the two;
- an \`\`\`svg block (one self-contained <svg viewBox="..." xmlns="http://www.w3.org/2000/svg">, under 4 KB, no scripts, links or external references, text as <text>, 2-3 colours that read on light and dark backgrounds) for geometry, number lines, graphs of functions and quantitative charts such as bar or line charts;
- an \`\`\`html-live block: ${HTML_LIVE_GUIDE};
- LaTeX ($...$, $$...$$) for formulas.
Use 1-3 visuals, each showing something prose alone would not. Prefer an interactive html-live block when the concept involves a parameter, a process over time, cause and effect or comparing cases, but do not force interactivity onto something a table or a static diagram already shows well. Put one short sentence before each visual saying what to look at or try, and keep the prose around them brief (under about 250 words of text). No ASCII art.`,
  },
  traps: {
    label: '헷갈리는 포인트·암기법',
    instruction: `Focus on what makes this question easy to get wrong.
- Name the trap: the tempting wrong option(s) or the common misconception, and exactly why each one fails. If the learner answered wrong, start from their answer.
- When two or more concepts are easily confused, contrast them in a compact GFM table (what each is, the tell-tale difference).
- Give one or two memory aids: a mnemonic, a contrast pair or a vivid example.
- End with one quick self-check question for next time, its answer hidden as <details><summary>정답</summary>...</details>.
- Under about 350 words.`,
  },
} as const;
export type ExplainPreset = keyof typeof EXPLAIN_PRESETS;
export const EXPLAIN_PRESET_KEYS = Object.keys(EXPLAIN_PRESETS) as ExplainPreset[];

/** What a saved turn records as the learner's request: "[preset label] their own words", or just their words. */
export function explainRequestLabel(followUp: string | undefined, preset: ExplainPreset | null): string | null {
  const text = followUp?.trim() ?? '';
  if (!preset) return text || null;
  return `[${EXPLAIN_PRESETS[preset].label}]${text ? ` ${text}` : ''}`;
}

/**
 * `question` is the full stored question (the learner already saw its answer key after submitting or revealing).
 * `viewSeed` is the on-screen shuffle seed of the current card (null = not shuffled): the prompt shows the question
 * in that order with the screen's labels, so "2번" means what the learner sees. `preset` asks for one of the
 * EXPLAIN_PRESETS styles (the learner's own words, if any, are answered within it).
 */
export function explainPrompt(question: Question, answer: AnswerPayload | null, grade: GradeResult | null, followUp?: string, history: ExplainTurn[] = [], viewSeed: string | null = null, preset: ExplainPreset | null = null) {
  const verdict = !answer ? 'The learner revealed the answer without answering.' : grade?.isCorrect === true ? 'Graded correct.' : grade?.isCorrect === false ? 'Graded incorrect.' : 'Self-graded (no automatic verdict).';
  const shown = onScreenQuestion(question, viewSeed, answer);
  const inLabels = answerInLabels(shown, answer);
  const legendNow = numberingLegend(question, viewSeed);
  const earlier = history.slice(-MAX_HISTORY_TURNS).map((t) => {
    const otherNumbering = t.viewSeed !== undefined && t.viewSeed !== viewSeed ? numberingLegend(question, t.viewSeed) : '';
    const head = otherNumbering && otherNumbering !== legendNow ? `(asked in an earlier round${t.reviewRound ? ` (${t.reviewRound})` : ''}; the on-screen numbering then was:\n${otherNumbering})\n` : '';
    return `## Learner\n${head}${t.question?.trim() ? t.question.trim().slice(0, MAX_FOLLOW_UP_CHARS) : 'Explain this question more deeply.'}\n## You\n${t.answer.slice(0, MAX_HISTORY_ANSWER_CHARS)}`;
  });
  const user = [
    `# Question as shown on screen (JSON, includes the answer key and bundled explanation)\n${JSON.stringify(shown, null, 1)}`,
    `# Learner's answer\n${answer ? JSON.stringify(answer).slice(0, MAX_ESSAY_CHARS) : '(none)'}`,
    inLabels ? `# In on-screen labels\nLearner: ${inLabels.mine ?? '(none)'}\nCorrect: ${inLabels.correct ?? '-'}` : null,
    `# Result\n${verdict}`,
    earlier.length ? `# Earlier in this conversation\n${earlier.join('\n\n')}` : null,
    preset
      ? `# The learner asks for this kind of explanation\n${EXPLAIN_PRESETS[preset].instruction}${followUp?.trim() ? `\n\nTheir own words (answer these within that style):\n${followUp.trim().slice(0, MAX_FOLLOW_UP_CHARS)}` : ''}`
      : followUp?.trim() ? `# The learner asks\n${followUp.trim().slice(0, MAX_FOLLOW_UP_CHARS)}` : '# The learner asks\nExplain this question more deeply.',
  ]
    .filter(Boolean)
    .join('\n\n');
  return { system: EXPLAIN_SYSTEM, user };
}
