import { describe, expect, it } from 'vitest';
import { gradeAnswer, viewChoices, type CategorizeQuestion, type EssayQuestion, type RecallCardQuestion, type SingleChoiceQuestion } from '@recall/contracts';
import { EXPLAIN_PRESETS, essayGradePrompt, explainPrompt, explainRequestLabel, extractJsonObject, numberingLegend, parseEssayGrade, parseRecallGrade, recallGradePrompt } from './ai-prompts';

const essay: EssayQuestion = {
  id: 'e1', type: 'essay', prompt: '광합성의 명반응과 암반응을 비교하시오.', difficulty: 3, tags: [],
  explanation: { summary: '...' },
  answer: {
    modelAnswer: '명반응은 틸라코이드에서 빛으로 ATP와 NADPH를 만든다. 암반응은 스트로마에서 CO2를 고정한다.',
    maxScore: 5,
    rubric: [
      { criterion: '명반응 장소와 산물', maxPoints: 3, guidance: '틸라코이드, ATP/NADPH' },
      { criterion: '암반응 장소와 역할', maxPoints: 2, guidance: '스트로마, CO2 고정' },
    ],
    modelAnswerSegments: [{ text: '명반응은…', points: 3, rubricIndex: 0 }],
  },
};

describe('essay grading prompt', () => {
  it('carries the question, model answer, rubric indices, segments and the answer', () => {
    const p = essayGradePrompt(essay, '명반응은 틸라코이드에서 일어난다.');
    expect(p.user).toContain(essay.prompt);
    expect(p.user).toContain('"index": 0');
    expect(p.user).toContain('"criterion": 0');
    expect(p.user).toContain('틸라코이드에서 일어난다');
    expect(p.system).toContain('JSON');
  });

  it('marks an empty answer', () => {
    expect(essayGradePrompt(essay, '   ').user).toContain('(empty)');
  });
});

describe('flashcard grading', () => {
  const card: RecallCardQuestion = { id: 'c1', type: 'recall_card', prompt: 'TCP 3-way handshake의 두 번째 패킷은?', back: 'SYN+ACK', difficulty: 1, tags: [], explanation: { summary: 's' }, answer: { acceptedAnswers: ['SYN-ACK'] } };

  it('shows the front, back, accepted answers and the learner answer', () => {
    const p = recallGradePrompt(card, 'syn ack');
    expect(p.user).toContain(card.prompt);
    expect(p.user).toContain('# Back\nSYN+ACK');
    expect(p.user).toContain('SYN-ACK');
    expect(p.user).toContain('syn ack');
    expect(p.system).toContain('"verdict"');
  });

  it('maps the verdict to one 2-point criterion', () => {
    expect(parseRecallGrade('```json\n{"verdict":"Correct","comment":"같은 뜻","feedback":"좋음"}\n```')).toMatchObject({ verdict: 'correct', total: 2, maxScore: 2, criteria: [{ points: 2, comment: '같은 뜻' }] });
    expect(parseRecallGrade('{"verdict":"partial"}')).toMatchObject({ verdict: 'partial', total: 1 });
    expect(parseRecallGrade('{"verdict":"wrong","missing":["ACK",3]}')).toMatchObject({ verdict: 'wrong', total: 0, missing: ['ACK'] });
  });

  it('returns null without a known verdict', () => {
    expect(parseRecallGrade('no json')).toBeNull();
    expect(parseRecallGrade('{"verdict":"maybe"}')).toBeNull();
    expect(parseRecallGrade('{"criteria":[]}')).toBeNull();
  });
});

describe('parseEssayGrade', () => {
  it('reads fenced JSON and clamps points to each criterion', () => {
    const text = 'Here you go:\n```json\n{"criteria":[{"index":0,"points":9,"comment":"좋음 {괄호}"},{"index":1,"points":-2,"comment":"없음"}],"feedback":"잘함","missing":["CO2 고정"]}\n```';
    const g = parseEssayGrade(essay, text)!;
    expect(g.criteria.map((c) => c.points)).toEqual([3, 0]);
    expect(g.criteria[0]!.comment).toBe('좋음 {괄호}');
    expect(g.total).toBe(3);
    expect(g.maxScore).toBe(5);
    expect(g.missing).toEqual(['CO2 고정']);
  });

  it('fills criteria the model skipped with 0 and rounds fractions', () => {
    const g = parseEssayGrade(essay, '{"criteria":[{"index":1,"points":1.6}],"feedback":""}')!;
    expect(g.criteria.map((c) => c.points)).toEqual([0, 2]);
  });

  it('returns null for unusable output', () => {
    expect(parseEssayGrade(essay, 'no json here')).toBeNull();
    expect(parseEssayGrade(essay, '{"criteria":[]}')).toBeNull();
    expect(parseEssayGrade(essay, '{"criteria": "x"}')).toBeNull();
  });
});

describe('extractJsonObject', () => {
  it('handles braces inside strings', () => {
    expect(extractJsonObject('x {"a":"}{","b":{"c":1}} y')).toEqual({ a: '}{', b: { c: 1 } });
  });
});

describe('explainPrompt', () => {
  it('includes the follow-up and the verdict', () => {
    const p = explainPrompt(essay, null, null, '왜 스트로마인가요?');
    expect(p.user).toContain('왜 스트로마인가요?');
    expect(p.user).toContain('revealed the answer');
    expect(p.user).not.toContain('Earlier in this conversation');
  });

  it('asks for a preset style instead of the generic request, answering the learner\'s own words within it', () => {
    const visual = explainPrompt(essay, null, null, undefined, [], null, 'visual');
    expect(visual.user).toContain(EXPLAIN_PRESETS.visual.instruction);
    expect(visual.user).toContain('```mermaid');
    expect(visual.user).toContain('```html-live');
    expect(visual.user).toMatch(/sliders.*buttons.*select boxes/);
    expect(visual.system).toContain('```html-live');
    expect(visual.user).not.toContain('Explain this question more deeply.');
    expect(visual.user).not.toContain('Their own words');
    const beginner = explainPrompt(essay, null, null, '스트로마가 뭐예요?', [], null, 'beginner');
    expect(beginner.user).toContain(EXPLAIN_PRESETS.beginner.instruction);
    expect(beginner.user).toMatch(/Their own words[^\n]*\n스트로마가 뭐예요\?/);
    expect(explainPrompt(essay, null, null).user).toContain('Explain this question more deeply.');
    // The saved turn records the preset by its label, with the learner's words after it.
    expect(explainRequestLabel('스트로마가 뭐예요?', 'beginner')).toBe('[전혀 모르는 노베 수준 설명] 스트로마가 뭐예요?');
    expect(explainRequestLabel('  ', 'traps')).toBe('[헷갈리는 포인트·암기법]');
    expect(explainRequestLabel(' why? ', null)).toBe('why?');
    expect(explainRequestLabel(undefined, null)).toBeNull();
  });

  it('replays earlier turns so follow-ups have context', () => {
    const p = explainPrompt(essay, null, null, '다른 예시로', [{ question: null, answer: '첫 번째 해설' }, { question: '왜?', answer: '두 번째 해설' }]);
    expect(p.user).toContain('Earlier in this conversation');
    expect(p.user.indexOf('첫 번째 해설')).toBeLessThan(p.user.indexOf('두 번째 해설'));
    expect(p.user).toContain('다른 예시로');
  });

  const tcp: SingleChoiceQuestion = {
    id: 'tcp1', type: 'single_choice', prompt: 'TCP 3-way handshake의 두 번째 세그먼트는?', difficulty: 2, tags: [], explanation: { summary: '③ SYN+ACK가 정답' },
    choices: [{ id: 'a', text: 'SYN' }, { id: 'b', text: 'ACK' }, { id: 'c', text: 'SYN+ACK' }, { id: 'd', text: 'FIN' }, { id: 'e', text: 'RST' }],
    answer: { choiceId: 'c' },
  };
  /** A seed whose on-screen order differs from the canonical one (so the test proves the reordering). */
  const seed = Array.from({ length: 50 }, (_, i) => `page-${i}:3`).find((s) => viewChoices(tcp, s).map((c) => c.id).join('') !== 'abcde')!;
  const shownIds = (user: string) => [...user.matchAll(/"id": "([a-e])"/g)].map((m) => m[1]).join('');

  it('shows choices in the on-screen order with the screen labels, and the answers in those labels', () => {
    const answer = { type: 'single_choice' as const, choiceId: 'e' };
    const p = explainPrompt(tcp, answer, gradeAnswer(tcp, answer), '2번은 왜 아닌가요?', [], seed);
    const order = viewChoices(tcp, seed);
    expect(shownIds(p.user)).toBe(order.map((c) => c.id).join(''));
    const label = (id: string) => String(order.findIndex((c) => c.id === id) + 1);
    expect(p.user).toContain(`Learner: ${label('e')} (RST)`);
    expect(p.user).toContain(`Correct: ${label('c')} (SYN+ACK)`);
    expect(p.user).toContain('Graded incorrect.');
    // Unshuffled = canonical order, still labeled.
    expect(shownIds(explainPrompt(tcp, answer, null, undefined, [], null).user)).toBe('abcde');
  });

  it('tells the model to name every option with its content, since numbering changes per round', () => {
    const p = explainPrompt(tcp, null, null, undefined, [], seed);
    expect(p.system).toMatch(/short paraphrase of its content/);
    expect(p.system).toMatch(/Never refer to one by its number or letter alone/);
    expect(p.system).toMatch(/do not copy its numbering/);
  });

  it("lists an earlier round's numbering next to a turn asked under another seed", () => {
    const older = [{ question: '2번은요?', answer: '(2) ACK는 …', reviewRound: 1, viewSeed: null }, { question: '그럼?', answer: 'same screen', reviewRound: 3, viewSeed: seed }];
    const p = explainPrompt(tcp, null, null, '정리해 줘', older, seed);
    expect(p.user).toContain(`the on-screen numbering then was:\nchoices: 1 = SYN | 2 = ACK | 3 = SYN+ACK | 4 = FIN | 5 = RST`);
    expect(p.user.match(/numbering then was/g)).toHaveLength(1); // the turn asked under the current seed needs none
  });

  it('keeps category names in the legend (they are the entries own label)', () => {
    const cat: CategorizeQuestion = {
      id: 'cat1', type: 'categorize', prompt: '분류', difficulty: 1, tags: [], explanation: { summary: 's' },
      categories: [{ id: 'm', label: '포유류' }, { id: 'b', label: '조류' }],
      items: [{ id: 'i1', text: '고래', categoryId: 'm' }],
    };
    expect(numberingLegend(cat, null)).toContain('categories: A = 포유류 | B = 조류');
  });
});
