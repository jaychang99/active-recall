'use client';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { Check, ChevronsUpDown, Search } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { effectiveModel, formatPrice, formatPricing, useAiModels, useUpdateAiCredential, type AiCredentialInfo, type AiModelInfo } from '@/lib/ai';
import { cn } from '@/lib/utils';
import { VendorIcon } from './vendor-icon';

const MAX_ROWS = 200;

/** The logo for a model: OpenRouter ids carry their vendor ("openai/gpt-5.5"); Anthropic/OpenAI keys are their own. */
const vendorOfModel = (provider: string, model: string) => (provider === 'openrouter' ? model.replace(/^~/, '').split('/')[0]!.toLowerCase() : provider);

/** The list order the learner last chose, kept per browser: cheapest first overall, or grouped by vendor. */
const VIEW_KEY = 'recall:ai-model-view';
type View = 'price' | 'vendor';
function useModelView(): [View, (v: View) => void] {
  const [view, setView] = useState<View>('price');
  useEffect(() => {
    try { if (window.localStorage.getItem(VIEW_KEY) === 'vendor') setView('vendor'); } catch { /* storage unavailable */ }
  }, []);
  return [view, (v) => {
    setView(v);
    try { window.localStorage.setItem(VIEW_KEY, v); } catch { /* storage unavailable */ }
  }];
}

type Row = { kind: 'default'; id: string } | { kind: 'model'; model: AiModelInfo } | { kind: 'custom'; id: string };

/**
 * Picks the model for one of the user's own AI connections and saves it at once (Settings and the study screen share it).
 * The list is fetched with that connection's key the first time the picker opens. OpenRouter's list comes cheapest
 * first regardless of vendor, with the per-1M-token price on every row; "벤더사별로 보기" groups it by vendor (headed by
 * its logo, cheapest first inside each) and is remembered per browser. Anthropic/OpenAI list no prices and stay newest first.
 * Any name can still be typed and used as is.
 */
export function AiModelPicker({ cred, compact = false, className }: { cred: Pick<AiCredentialInfo, 'provider' | 'label' | 'model' | 'defaultModel'>; compact?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const [wanted, setWanted] = useState(false);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const models = useAiModels(cred.provider, wanted);
  const update = useUpdateAiCredential();
  const current = effectiveModel(cred);
  const list = models.data?.models;
  const currentInfo = list?.find((m) => m.id === current);
  const hasPrices = !!list?.some((m) => m.pricing);
  const hasVendors = !!list?.some((m) => m.vendor);
  const [view, setView] = useModelView();
  const byVendor = hasVendors && view === 'vendor';

  const rows = useMemo<Row[]>(() => {
    const q = query.trim().toLowerCase();
    let matched = (list ?? []).filter((m) => !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q));
    // A stable sort by the vendor's rank keeps the API's cheapest-first order inside each vendor.
    if (byVendor) matched = matched.slice().sort((a, b) => (a.vendor?.rank ?? Infinity) - (b.vendor?.rank ?? Infinity));
    matched = matched.slice(0, MAX_ROWS);
    const out: Row[] = [];
    if (!q && cred.model && cred.defaultModel) out.push({ kind: 'default', id: cred.defaultModel });
    out.push(...matched.map((model) => ({ kind: 'model' as const, model })));
    const typed = query.trim();
    if (typed && !(list ?? []).some((m) => m.id === typed)) out.push({ kind: 'custom', id: typed });
    return out;
  }, [list, query, byVendor, cred.model, cred.defaultModel]);

  const choose = (model: string | null) => {
    setOpen(false);
    if ((model ?? null) === (cred.model ?? null)) return;
    update.mutate({ provider: cred.provider, model }, { onSuccess: () => toast.success(`${cred.label} 모델을 바꿨습니다`, { description: model ?? `${cred.defaultModel} (기본값)` }) });
  };
  const pick = (r: Row) => choose(r.kind === 'default' ? null : r.kind === 'model' ? r.model.id : r.id);
  const moveCursor = (to: number) => {
    const next = Math.max(0, Math.min(rows.length - 1, to));
    setCursor(next);
    listRef.current?.querySelector<HTMLElement>(`[data-row="${next}"]`)?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(o) => { setOpen(o); if (o) { setWanted(true); setQuery(''); setCursor(0); } }}
    >
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md border border-line bg-elevated text-left text-ink-2 hover:bg-muted hover:text-ink disabled:opacity-60',
            compact ? 'h-7 px-2 text-[12px]' : 'h-8 px-2.5 text-[13px]',
            className,
          )}
          disabled={update.isPending}
          aria-label={`${cred.label} 모델 선택 (지금: ${current})`}
          data-testid={`ai-model-picker-${cred.provider}`}
        >
          <VendorIcon vendor={vendorOfModel(cred.provider, current)} model={current} className="h-3.5 w-3.5" />
          <span className="truncate font-mono">{current}</span>
          {currentInfo?.pricing ? <span className="shrink-0 text-ink-3 tabular" data-testid="ai-model-price">{formatPricing(currentInfo.pricing)}</span> : null}
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-ink-3" />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 flex max-h-[min(460px,var(--radix-popover-content-available-height))] w-[min(460px,calc(100vw-1.5rem))] flex-col rounded-lg border border-line bg-elevated shadow-card rs-pop"
          data-testid="ai-model-menu"
        >
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Search className="h-3.5 w-3.5 shrink-0 text-ink-3" />
            {/* The popover's only field, focused on open: the app-wide :focus-visible ring would just box it in again. */}
            <input
              autoFocus
              style={{ outline: 'none' }}
              className="h-10 min-w-0 flex-1 bg-transparent font-mono text-[13px] text-ink placeholder:font-sans placeholder:text-ink-3"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setCursor(0); }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'ArrowDown') { e.preventDefault(); moveCursor(cursor + 1); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); moveCursor(cursor - 1); }
                else if (e.key === 'Enter') { e.preventDefault(); const r = rows[cursor]; if (r) pick(r); }
              }}
              placeholder="모델 검색 또는 이름 입력"
              spellCheck={false}
              autoComplete="off"
              aria-label="모델 검색"
              data-testid="ai-model-search"
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pb-1 pt-2 text-[11px] text-ink-3">
            <span className="mr-auto">
              {models.isFetching && !list ? '내 키로 쓸 수 있는 모델을 불러오는 중…'
                : models.isError ? '목록을 불러오지 못했습니다. 이름을 직접 입력하세요.'
                : list ? (hasPrices ? `${list.length}개 · ${byVendor ? '벤더사별, 싼 순서' : '싼 순서'}` : `${list.length}개 · 최신순 (가격 정보 없음)`) : ''}
            </span>
            {hasVendors ? (
              <button
                type="button"
                role="switch"
                aria-checked={byVendor}
                // Keeps the focus (and arrow-key navigation) in the search box.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { setView(byVendor ? 'price' : 'vendor'); setCursor(0); listRef.current?.scrollTo({ top: 0 }); }}
                className={cn('inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-[11px]', byVendor ? 'border-accent/50 bg-accent-soft text-accent-soft-ink' : 'border-line text-ink-2 hover:bg-muted')}
                data-testid="ai-model-view-toggle"
              >
                <span className={cn('relative h-3 w-5 rounded-full transition-colors', byVendor ? 'bg-accent' : 'bg-line-strong')}>
                  <span className={cn('absolute top-0.5 h-2 w-2 rounded-full bg-elevated transition-[left]', byVendor ? 'left-2.5' : 'left-0.5')} />
                </span>
                벤더사별로 보기
              </button>
            ) : null}
            {hasPrices ? <span className="shrink-0">1M 토큰당 입력 / 출력 (USD)</span> : null}
          </div>
          <ul ref={listRef} role="listbox" aria-label="모델" className="min-h-0 flex-1 overflow-y-auto px-1 pb-1">
            {rows.map((r, i) => {
              const id = r.kind === 'model' ? r.model.id : r.id;
              // The 기본값 row only shows while another model is chosen, so it is never the selected one.
              const selected = r.kind === 'model' && id === current;
              const prev = rows[i - 1];
              const vendor = r.kind === 'model' ? r.model.vendor : null;
              const header = byVendor && vendor && (prev?.kind !== 'model' || prev.model.vendor?.id !== vendor.id) ? vendor : null;
              return (
                <Fragment key={`${r.kind}:${id}`}>
                {header ? (
                  <li role="presentation" className="flex items-center gap-1.5 px-2 pb-1 pt-2.5 text-[11px] font-semibold text-ink-3" data-testid="ai-model-vendor">
                    <VendorIcon vendor={header.id} label={header.label} className="h-3.5 w-3.5" />{header.label}
                  </li>
                ) : null}
                <li role="option" aria-selected={i === cursor} data-row={i}>
                  <button
                    type="button"
                    className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left', i === cursor ? 'bg-muted' : 'hover:bg-muted/60')}
                    onMouseMove={() => { if (cursor !== i) setCursor(i); }}
                    onClick={() => pick(r)}
                    data-testid="ai-model-option"
                    data-model={r.kind === 'default' ? '' : id}
                  >
                    <Check className={cn('h-3.5 w-3.5 shrink-0 text-accent', selected ? 'opacity-100' : 'opacity-0')} />
                    {r.kind === 'model' ? <VendorIcon vendor={r.model.vendor?.id ?? cred.provider} model={r.model.id} label={r.model.vendor?.label} />
                      : r.kind === 'default' ? <VendorIcon vendor={vendorOfModel(cred.provider, r.id)} model={r.id} />
                      : <span className="h-4 w-4 shrink-0" />}
                    <span className="min-w-0 flex-1">
                      {r.kind === 'default' ? (
                        <><span className="block text-[13px] text-ink">기본값으로</span><span className="block truncate font-mono text-[11px] text-ink-3">{id}</span></>
                      ) : r.kind === 'custom' ? (
                        <><span className="block text-[13px] text-ink">이 이름 그대로 사용</span><span className="block truncate font-mono text-[11px] text-ink-3">{id}</span></>
                      ) : (
                        <>
                          <span className="block truncate text-[13px] text-ink">{r.model.name}</span>
                          {r.model.name !== r.model.id ? <span className="block truncate font-mono text-[11px] text-ink-3">{r.model.id}</span> : null}
                        </>
                      )}
                    </span>
                    {r.kind === 'model' && r.model.pricing ? (
                      <span className={cn('shrink-0 text-right text-[11px] tabular', r.model.pricing.input === 0 && r.model.pricing.output === 0 ? 'font-medium text-ok-ink' : 'text-ink-2')}>
                        {r.model.pricing.input === 0 && r.model.pricing.output === 0 ? '무료' : <>{formatPrice(r.model.pricing.input)} / {formatPrice(r.model.pricing.output)}</>}
                      </span>
                    ) : r.kind === 'model' && hasPrices ? <span className="shrink-0 text-[11px] text-ink-3">가격 변동</span> : null}
                  </button>
                </li>
                </Fragment>
              );
            })}
            {list && rows.length === 0 ? <li className="px-2 py-3 text-[12px] text-ink-3">맞는 모델이 없습니다.</li> : null}
          </ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
