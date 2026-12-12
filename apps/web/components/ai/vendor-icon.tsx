import { cn } from '@/lib/utils';

/**
 * Logo files under /public/ai-vendors, keyed by the OpenRouter id prefix ("openai/…"). `mono` logos are one-colour
 * marks: they are drawn as a mask in the text colour so they stay visible in dark mode. A vendor without a logo gets a
 * lettered badge, so every model row still has a recognisable mark.
 */
const VENDOR_LOGO: Record<string, { file: string; mono?: boolean }> = {};

export function VendorIcon({ vendor, label, className }: { vendor: string; label?: string; className?: string }) {
  const logo = VENDOR_LOGO[vendor];
  const box = cn('h-4 w-4 shrink-0', className);
  if (logo?.mono) {
    const url = `url(/ai-vendors/${logo.file})`;
    return <span aria-hidden className={cn(box, 'bg-ink')} style={{ maskImage: url, WebkitMaskImage: url, maskSize: 'contain', WebkitMaskSize: 'contain', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat', maskPosition: 'center', WebkitMaskPosition: 'center' }} data-vendor={vendor} />;
  }
  if (logo) {
    // eslint-disable-next-line @next/next/no-img-element -- tiny static SVG, no optimisation to gain
    return <img src={`/ai-vendors/${logo.file}`} alt="" aria-hidden className={cn(box, 'object-contain')} data-vendor={vendor} />;
  }
  return (
    <span aria-hidden className={cn(box, 'grid place-items-center rounded bg-muted text-[9px] font-semibold uppercase leading-none text-ink-2')} data-vendor={vendor}>
      {(label ?? vendor).replace(/[^a-z0-9]/gi, '').charAt(0) || '?'}
    </span>
  );
}
