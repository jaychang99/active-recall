/**
 * Prompts for the two AI features and the parser for the grader's JSON. Pure functions (unit-tested).
 * The AI only suggests: essay scores are applied by the learner, and FSRS ratings stay theirs.
 */
import { answerInLabels, onScreenQuestion, type AnswerPayload, type EssayQuestion, type GradeResult, type Question } from '@recall/contracts';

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

export interface EssayGradeSuggestion {
  criteria: EssayGradeCriterion[];
  total: number;
  maxScore: number;
  feedback: string;
  missing: string[];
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

const EXPLAIN_SYSTEM = `You are a patient tutor inside a spaced-repetition study app.
The learner just answered a question and wants a deeper explanation than the one bundled with it.
Explain why the correct answer is correct, and if the learner's answer is wrong or partial, pinpoint the misunderstanding.
Add one memorable way to remember it (a contrast, mnemonic or example) when it helps.
Stay grounded in the question, its answer key and explanation; say so when something is uncertain instead of guessing.
Answer in the same language as the question, in Markdown (GFM; LaTeX math with $...$ is supported). Keep it under about 300 words unless the learner asks for more.
The learner sees the question exactly as given under "Question as shown on screen": its lists are in on-screen order and each entry's "label" is the number or letter printed next to it. Ids and the original order are internal; never mention them.
The order of options changes every review round, so a number alone is ambiguous later. Whenever you refer to an option, statement, item, row or category, write its on-screen label in parentheses followed by a short paraphrase of its content, e.g. "(2) 서버가 SYN+ACK를 보낸다". Never refer to one by its number or letter alone.
The bundled explanation may number options in their original order; do not copy its numbering, use the on-screen labels.
Earlier turns may come from another review round with a different numbering; their numbering is listed with them. Follow the content, not the number, and answer with the current on-screen labels.`;

/**
 * `question` is the full stored question (the learner already saw its answer key after submitting or revealing).
 * `viewSeed` is the on-screen shuffle seed of the current card (null = not shuffled): the prompt shows the question
 * in that order with the screen's labels, so "2번" means what the learner sees.
 */
export function explainPrompt(question: Question, answer: AnswerPayload | null, grade: GradeResult | null, followUp?: string, history: ExplainTurn[] = [], viewSeed: string | null = null) {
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
    followUp?.trim() ? `# The learner asks\n${followUp.trim().slice(0, MAX_FOLLOW_UP_CHARS)}` : '# The learner asks\nExplain this question more deeply.',
  ]
    .filter(Boolean)
    .join('\n\n');
  return { system: EXPLAIN_SYSTEM, user };
}
