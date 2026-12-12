'use client';
import DOMPurify from 'dompurify';
import { useTheme } from 'next-themes';
import { useEffect, useId, useRef, useState } from 'react';

/** ```mermaid fenced block → rendered diagram (lazy-loads mermaid; strict security level; follows the theme). */
export function MermaidBlock({ code }: { code: string }) {
  const { resolvedTheme } = useTheme();
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mermaid = (await import('mermaid')).default;
        mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: resolvedTheme === 'dark' ? 'dark' : 'neutral', fontFamily: 'inherit' });
        const { svg } = await mermaid.render(`m${id}${resolvedTheme === 'dark' ? 'd' : 'l'}`, code.trim());
        if (!cancelled && ref.current) {
          ref.current.innerHTML = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, ADD_TAGS: ['foreignObject'], ADD_ATTR: ['dominant-baseline', 'marker-end', 'marker-start'] });
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();
    return () => { cancelled = true; };
  }, [code, id, resolvedTheme]);
  return (
    <figure className="my-2 overflow-x-auto rounded-md border border-line bg-elevated p-3" data-testid="mermaid-block">
      {error ? <pre className="text-[12px] text-bad-ink">Mermaid 오류: {error}</pre> : null}
      <div ref={ref} className="[&>svg]:mx-auto [&>svg]:max-w-full" aria-label="다이어그램" />
    </figure>
  );
}

/** ```svg fenced block → sanitized inline SVG (no scripts, no external references). */
export function SvgBlock({ code }: { code: string }) {
  const clean = DOMPurify.sanitize(code, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['script', 'foreignObject'], FORBID_ATTR: ['onload', 'onclick', 'href', 'xlink:href'] });
  return <figure className="my-2 overflow-x-auto rounded-md border border-line bg-elevated p-3 [&>svg]:mx-auto [&>svg]:h-auto [&>svg]:max-w-full" data-testid="svg-block" dangerouslySetInnerHTML={{ __html: clean }} />;
}

const HTML_TOKENS = ['ink', 'ink-2', 'ink-3', 'line', 'accent', 'ok', 'bad', 'warn', 'bg-elevated'] as const;
const HTML_MIN_HEIGHT = 40;
const HTML_MAX_HEIGHT = 2400;

/** The document an ```html-live block runs as: the app's colours as CSS variables and `window.recall`, plus a
 *  ResizeObserver that reports the content height to the parent. A full document (with <html>/<head>) keeps its own
 *  structure and gets these injected into its head. */
export function htmlLiveDocument(code: string, theme: 'light' | 'dark', colors: Record<string, string>): string {
  const vars = Object.entries(colors).map(([k, v]) => `--${k}:${v};`).join('');
  const head = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>:root{color-scheme:${theme};${vars}}html,body{margin:0;background:transparent;color:var(--ink);font:14px/1.6 'Pretendard Variable',Pretendard,-apple-system,BlinkMacSystemFont,system-ui,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;overflow-wrap:anywhere}body{padding:2px}</style>
<script>window.recall=${JSON.stringify({ theme, colors })};(function(){var last=0;function send(){var h=Math.ceil(document.documentElement.getBoundingClientRect().height);if(h!==last){last=h;parent.postMessage({recallHtmlLive:true,height:h},'*');}}new ResizeObserver(send).observe(document.documentElement);addEventListener('load',send);})();</script>`;
  if (/<head[\s>]/i.test(code)) return code.replace(/<head(\s[^>]*)?>/i, (m) => `${m}${head}`);
  if (/<html[\s>]/i.test(code)) return code.replace(/<html(\s[^>]*)?>/i, (m) => `${m}<head>${head}</head>`);
  return `<!doctype html><html><head>${head}</head><body>${code}</body></html>`;
}

/**
 * ```html-live fenced block → the HTML runs with full JavaScript (inline scripts, CDN libraries such as Chart.js or D3,
 * canvas, events) inside a sandboxed iframe: `sandbox="allow-scripts allow-forms"` (forms so <form> submit handlers work) without
 * `allow-same-origin` gives the frame an
 * opaque origin, so its code cannot read the app's cookies, storage, token or DOM, call the API as the learner, open
 * pop-ups or navigate the page. This matters because the content can come from a shared deck or an AI answer. The only
 * channel back is a height message, accepted only from this frame's own window.
 * (A Content-Security-Policy on the app would be inherited by the srcdoc frame; widen it for the frame if one is added.)
 */
export function HtmlLiveBlock({ code }: { code: string }) {
  const { resolvedTheme } = useTheme();
  const theme = resolvedTheme === 'dark' ? 'dark' : 'light';
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(160);
  const [colors, setColors] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    const style = getComputedStyle(document.documentElement);
    setColors(Object.fromEntries(HTML_TOKENS.map((t) => [t, style.getPropertyValue(`--${t}`).trim()]).filter(([, v]) => v)));
  }, [theme]);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const data = e.data as { recallHtmlLive?: boolean; height?: unknown } | null;
      if (data?.recallHtmlLive && typeof data.height === 'number' && Number.isFinite(data.height)) {
        setHeight(Math.min(HTML_MAX_HEIGHT, Math.max(HTML_MIN_HEIGHT, Math.ceil(data.height))));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  return (
    <figure className="my-2 overflow-hidden rounded-md border border-line bg-elevated p-3" data-testid="html-live-block">
      {colors ? (
        <iframe
          ref={frame}
          title="HTML 실행 결과"
          sandbox="allow-scripts allow-forms"
          referrerPolicy="no-referrer"
          loading="lazy"
          srcDoc={htmlLiveDocument(code, theme, colors)}
          style={{ height }}
          className="block w-full border-0 bg-transparent"
        />
      ) : (
        <div style={{ height }} />
      )}
    </figure>
  );
}
