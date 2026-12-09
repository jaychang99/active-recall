import { describe, expect, it } from 'vitest';
import type { EssayQuestion } from '@recall/contracts';
import { essayGradePrompt, explainPrompt, extractJsonObject, parseEssayGrade } from './ai-prompts';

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

  it('replays earlier turns so follow-ups have context', () => {
    const p = explainPrompt(essay, null, null, '다른 예시로', [{ question: null, answer: '첫 번째 해설' }, { question: '왜?', answer: '두 번째 해설' }]);
    expect(p.user).toContain('Earlier in this conversation');
    expect(p.user.indexOf('첫 번째 해설')).toBeLessThan(p.user.indexOf('두 번째 해설'));
    expect(p.user).toContain('다른 예시로');
  });
});
