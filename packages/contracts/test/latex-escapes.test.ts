import { describe, expect, it } from 'vitest';
import { parseBatchJson, repairLatexEscapes, repairLatexEscapesInText } from '../src/index';

/** What JSON.parse makes of a string written with single backslashes. */
const parsed = (jsonBody: string) => JSON.parse(`"${jsonBody}"`) as string;

describe('repairLatexEscapesInText', () => {
  it('restores \\b and \\f anywhere (backspace and form feed never belong in text)', () => {
    expect(parsed('$A=5^6\\bmod23=8$')).toContain('\b');
    expect(repairLatexEscapesInText(parsed('$A=5^6\\bmod23=8$'))).toBe('$A=5^6\\bmod23=8$');
    expect(repairLatexEscapesInText(parsed('$\\frac{1}{2}$ and $\\boldsymbol{x}$'))).toBe('$\\frac{1}{2}$ and $\\boldsymbol{x}$');
  });

  it('restores \\t, \\n, \\r commands inside math', () => {
    expect(repairLatexEscapesInText(parsed('| $\\\\mu_A\\neq\\\\mu_B$ |'))).toBe('| $\\mu_A\\neq\\mu_B$ |');
    expect(repairLatexEscapesInText(parsed('$a\\times b$, $\\text{cm}$, $\\theta\\to 0$'))).toBe('$a\\times b$, $\\text{cm}$, $\\theta\\to 0$');
    expect(repairLatexEscapesInText(parsed('$$\\\\left(x\\right)^{\\nu}\\rho$$'))).toBe('$$\\left(x\\right)^{\\nu}\\rho$$');
  });

  it('keeps real whitespace: outside math, or not followed by a whole command name', () => {
    const text = 'line one\nnext line\tto\r\nreturn';
    expect(repairLatexEscapesInText(text)).toBe(text);
    const display = '$$\n\\\\frac{a}{b}\nequals\n$$'.replace(/\\\\/g, '\\');
    expect(repairLatexEscapesInText(display)).toBe(display);
    const cost = 'costs \\$5\nnow and $x$'.replace(/\\\\/g, '\\');
    expect(repairLatexEscapesInText(cost)).toBe(cost);
  });

  it('is idempotent and leaves clean text untouched', () => {
    const clean = '$5^6 \\bmod 23 = 8$';
    expect(repairLatexEscapesInText(clean)).toBe(clean);
    const once = repairLatexEscapesInText(parsed('$\\bmod$'));
    expect(repairLatexEscapesInText(once)).toBe(once);
  });
});

describe('repairLatexEscapes', () => {
  it('repairs every string of a parsed batch and reports the paths', () => {
    const p = parseBatchJson('{"questions":[{"id":"q1","explanation":{"summary":"$5^6\\bmod 23$","steps":["$\\\\bmod$"]}}]}');
    expect(p.ok).toBe(true);
    const { value, repairs } = repairLatexEscapes(p.value as { questions: { explanation: { summary: string; steps: string[] } }[] });
    expect(value.questions[0]!.explanation.summary).toBe('$5^6\\bmod 23$');
    expect(value.questions[0]!.explanation.steps[0]).toBe('$\\bmod$');
    expect(repairs.map((r) => r.path)).toEqual(['/questions/0/explanation/summary']);
  });

  it('returns the same object when nothing needs repair', () => {
    const batch = { questions: [{ prompt: '$x$' }] };
    expect(repairLatexEscapes(batch).value).toBe(batch);
  });
});
