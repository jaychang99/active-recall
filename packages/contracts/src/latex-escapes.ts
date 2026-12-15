/**
 * Repairs LaTeX commands that a JSON writer escaped with one backslash instead of two.
 *
 * `"$5^6 \bmod 23$"` is valid JSON, but `\b` is a backspace, so the parsed string holds U+0008 + "mod"
 * and KaTeX shows the formula as a red error. The same happens to `\f` (form feed: `\frac`), `\t` (tab:
 * `\text`, `\times`), `\n` (newline: `\neq`, `\nu`) and `\r` (carriage return: `\rho`, `\right`).
 * Other single backslashes (`\alpha`, `\sqrt`) are invalid JSON and already fail to parse.
 *
 * Backspace and form feed never belong in question text, so one followed by a letter is always restored.
 * Tab, newline and carriage return are real whitespace too, so they are restored only inside `$…$` /
 * `$$…$$` and only when a known command name follows as a whole word.
 */

const ALWAYS: Record<string, string> = { '\b': 'b', '\f': 'f' };
const WHITESPACE: Record<string, string> = { '\t': 't', '\n': 'n', '\r': 'r' };

/** Command names (without their first letter) that start with t, n or r. */
const COMMANDS: Record<string, string[]> = {
  t: ['ext', 'extbf', 'extit', 'extrm', 'extsf', 'exttt', 'extnormal', 'extstyle', 'extcolor', 'imes', 'heta', 'au', 'o', 'an', 'anh', 'ilde', 'op', 'riangle', 'rianglelefteq', 'rianglerighteq', 'frac', 'binom', 'herefore', 'extup', 'iny', 't', 'woheadrightarrow'],
  n: ['eq', 'e', 'u', 'abla', 'ot', 'eg', 'ewline', 'i', 'mid', 'otin', 'leq', 'geq', 'less', 'gtr', 'parallel', 'subseteq', 'supseteq', 'exists', 'earrow', 'warrow', 'atural', 'ormalsize', 'leftarrow', 'rightarrow', 'Leftarrow', 'Rightarrow', 'cong', 'sim', 'vdash', 'oindent', 'umberwithin'],
  r: ['ho', 'ight', 'ightarrow', 'ightleftharpoons', 'ightharpoonup', 'ightharpoondown', 'ightleftarrows', 'angle', 'ceil', 'floor', 'm', 'brace', 'brack', 'oot', 'Vert', 'vert', 'eflectbox', 'aisebox', 'ule'],
};
const WHOLE_WORD = Object.fromEntries(
  Object.entries(COMMANDS).map(([first, rests]) => [first, new RegExp(`^(?:${[...rests].sort((a, b) => b.length - a.length).join('|')})(?![A-Za-z])`)]),
) as Record<string, RegExp>;

/** [start, end) ranges of `$…$` and `$$…$$` spans; `\$` is a literal dollar sign. */
function mathSpans(s: string): [number, number][] {
  const spans: [number, number][] = [];
  let open: { at: number; double: boolean } | null = null;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s[i] !== '$') continue;
    const double = s[i + 1] === '$';
    if (!open) open = { at: i, double };
    else if (open.double === double) { spans.push([open.at, i + (double ? 2 : 1)]); open = null; }
    else continue;
    if (double) i++;
  }
  return spans;
}

/** One string, repaired. Returns the input itself when nothing needed fixing. */
export function repairLatexEscapesInText(s: string): string {
  if (!/[\b\f\t\n\r]/.test(s)) return s;
  const spans = mathSpans(s);
  const inMath = (i: number) => spans.some(([a, b]) => i > a && i < b);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    const rest = s.slice(i + 1);
    if (ALWAYS[c] && /^[A-Za-z]/.test(rest)) { out += '\\' + ALWAYS[c]; continue; }
    const first = WHITESPACE[c];
    if (first && inMath(i) && WHOLE_WORD[first]!.test(rest)) { out += '\\' + first; continue; }
    out += c;
  }
  return out;
}

export interface LatexEscapeRepair {
  /** JSON Pointer of the repaired string, e.g. `/questions/3/explanation/summary`. */
  path: string;
  before: string;
  after: string;
}

/** Deep-copies `value`, repairing every string in it, and lists what changed. */
export function repairLatexEscapes<T>(value: T): { value: T; repairs: LatexEscapeRepair[] } {
  const repairs: LatexEscapeRepair[] = [];
  const walk = (v: unknown, path: string): unknown => {
    if (typeof v === 'string') {
      const after = repairLatexEscapesInText(v);
      if (after !== v) repairs.push({ path, before: v, after });
      return after;
    }
    if (Array.isArray(v)) return v.map((x, i) => walk(x, `${path}/${i}`));
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) out[k] = walk(x, `${path}/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`);
      return out;
    }
    return v;
  };
  const repaired = walk(value, '') as T;
  return repairs.length ? { value: repaired, repairs } : { value, repairs };
}
