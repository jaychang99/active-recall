import { cn } from '@/lib/utils';

type Logo = { file: string; mono?: boolean };
const mono = (file: string): Logo => ({ file, mono: true });
const color = (file: string): Logo => ({ file });

/**
 * Logos under /public/ai-vendors (from @lobehub/icons-static-svg, see NOTICE.md), keyed by the OpenRouter id prefix
 * ("openai/…"); our own provider names (anthropic, openai, openrouter) are keys too. `mono` logos are one-colour marks
 * drawn as a mask in the text colour, so they stay visible in dark mode.
 */
const VENDOR_LOGO: Record<string, Logo> = {
  openai: mono('openai.svg'),
  deepseek: color('deepseek-color.svg'),
  google: color('google-color.svg'),
  anthropic: mono('anthropic.svg'),
  'x-ai': mono('xai.svg'),
  'meta-llama': color('meta-color.svg'),
  mistralai: color('mistral-color.svg'),
  qwen: color('qwen-color.svg'),
  alibaba: color('alibaba-color.svg'),
  moonshotai: mono('moonshot.svg'),
  'z-ai': mono('zai.svg'),
  thudm: color('zhipu-color.svg'),
  microsoft: color('microsoft-color.svg'),
  nvidia: color('nvidia-color.svg'),
  cohere: color('cohere-color.svg'),
  perplexity: color('perplexity-color.svg'),
  amazon: color('nova-color.svg'),
  minimax: color('minimax-color.svg'),
  openrouter: mono('openrouter.svg'),
  baidu: color('baidu-color.svg'),
  bytedance: color('bytedance-color.svg'),
  'bytedance-seed': color('bytedance-color.svg'),
  tencent: color('hunyuan-color.svg'),
  ai21: mono('ai21.svg'),
  inflection: mono('inflection.svg'),
  liquid: mono('liquid.svg'),
  nousresearch: mono('nousresearch.svg'),
  'ibm-granite': mono('ibm.svg'),
  'stepfun-ai': color('stepfun-color.svg'),
  'arcee-ai': color('arcee-color.svg'),
  inception: mono('inception.svg'),
};

/** Model families with a product logo of their own (a Gemini row shows Gemini, not the Google "G"). */
const FAMILY_LOGO: [RegExp, Logo][] = [
  [/gemini/i, color('gemini-color.svg')],
  [/gemma/i, color('gemma-color.svg')],
  [/claude/i, color('claude-color.svg')],
  [/grok/i, mono('grok.svg')],
  [/kimi/i, mono('kimi.svg')],
];

/** The logo for a vendor heading, or for a model row when `model` (its id) is given. Undefined = no logo. */
export function logoFor(vendor: string, model?: string): Logo | undefined {
  const family = model ? FAMILY_LOGO.find(([re]) => re.test(model.split('/').pop() ?? model))?.[1] : undefined;
  return family ?? VENDOR_LOGO[vendor];
}

/** A vendor (or model) logo; a vendor without one gets a lettered badge, so every row still has a mark. */
export function VendorIcon({ vendor, model, label, className }: { vendor: string; model?: string; label?: string; className?: string }) {
  const logo = logoFor(vendor, model);
  const box = cn('h-4 w-4 shrink-0', className);
  if (logo?.mono) {
    const url = `url(/ai-vendors/${logo.file})`;
    return <span aria-hidden className={cn(box, 'bg-ink')} style={{ maskImage: url, WebkitMaskImage: url, maskSize: 'contain', WebkitMaskSize: 'contain', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat', maskPosition: 'center', WebkitMaskPosition: 'center' }} data-logo={logo.file} />;
  }
  if (logo) {
    // eslint-disable-next-line @next/next/no-img-element -- tiny static SVG, no optimisation to gain
    return <img src={`/ai-vendors/${logo.file}`} alt="" aria-hidden className={cn(box, 'object-contain')} data-logo={logo.file} />;
  }
  return (
    <span aria-hidden className={cn(box, 'grid place-items-center rounded bg-muted text-[9px] font-semibold uppercase leading-none text-ink-2')} data-logo="">
      {(label ?? vendor).replace(/[^a-z0-9]/gi, '').charAt(0) || '?'}
    </span>
  );
}
