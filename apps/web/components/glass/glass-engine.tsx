'use client';
import { useEffect, useRef } from 'react';
import { useGlassPrefs } from '@/lib/glass';
import { applyGlassAttributes } from '@/lib/glass-prefs';
import { displacementPixels, filterKey, filterMarkup, type FilterSpec } from '@/lib/glass-refraction';
import { GlassWallpaper } from './glass-wallpaper';

/**
 * Surfaces of the functional layer (navigation, controls, menus, alerts) that get real Liquid Glass lensing.
 * Keep in sync with the "Liquid Glass" selector block in app/glass.css.
 */
export const LENS_SELECTOR = [
  '[data-lg="glass"]',
  '[data-lg="sidebar"]',
  '[data-variant="primary"]',
  '[data-radix-popper-content-wrapper] > *',
  '[role="dialog"]',
  '.study-actions',
  '[data-sonner-toast]',
  'button[role="switch"] > span',
].join(',');

/** Elements whose glass "comes to life" under the pointer (light follows the finger / cursor). */
const GLOW_SELECTOR = '[data-lg], [data-variant], [role="switch"], [role="tab"], [data-radix-popper-content-wrapper] [role="menuitem"]';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFAULT_LIGHT = { x: -0.42, y: -0.62 };

/** Mounted once in Providers. Renders nothing unless glass mode is on; everything here is visual only. */
export function GlassEngine() {
  const [prefs] = useGlassPrefs();
  useEffect(() => applyGlassAttributes(document.documentElement, prefs), [prefs]);
  if (!prefs.enabled) return null;
  return (
    <>
      <GlassWallpaper animate={prefs.motion} />
      <GlassOptics motion={prefs.motion} lensing={prefs.lensing} level={prefs.level} />
    </>
  );
}

function supportsBackdropUrl(): boolean {
  // Only Blink paints SVG filters in backdrop-filter; WebKit and Gecko parse the value but ignore it.
  const brands = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData?.brands ?? [];
  const blink = brands.some((b) => /Chromium|Google Chrome|Microsoft Edge/i.test(b.brand));
  return blink && typeof CSS !== 'undefined' && CSS.supports('backdrop-filter', 'url(#a)');
}

function GlassOptics({ motion, lensing, level }: { motion: boolean; lensing: boolean; level: number }) {
  const lens = useRef<{ invalidate: () => void } | null>(null);

  // Lensing: one SVG displacement filter per distinct surface size, rebuilt as surfaces appear or resize.
  useEffect(() => {
    const root = document.documentElement;
    const reduced = window.matchMedia('(prefers-reduced-transparency: reduce)');
    if (!lensing || !supportsBackdropUrl() || reduced.matches) return;
    root.setAttribute('data-glass-lens', '');

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none';
    const defs = document.createElementNS(SVG_NS, 'defs');
    svg.append(defs);
    document.body.append(svg);

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const filters = new Map<string, Element>();
    const keyOf = new Map<HTMLElement, string>();
    const tracked = new Set<HTMLElement>();
    const dirty = new Set<HTMLElement>();
    let rescanNeeded = true;
    let raf = 0;

    const build = (key: string, spec: FilterSpec) => {
      if (!ctx) return false;
      const w = Math.round(spec.width);
      const h = Math.round(spec.height);
      canvas.width = w;
      canvas.height = h;
      ctx.putImageData(new ImageData(displacementPixels(spec), w, h), 0, 0);
      defs.insertAdjacentHTML('beforeend', filterMarkup(key, spec, canvas.toDataURL('image/png')));
      const el = defs.lastElementChild;
      if (!el) return false;
      filters.set(key, el);
      return true;
    };

    const update = (el: HTMLElement) => {
      if (!el.isConnected) return;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w < 8 || h < 8 || w * h > 4_000_000) return;
      const cs = getComputedStyle(el);
      const raw = cs.borderTopLeftRadius;
      let radius = parseFloat(raw) || 0;
      if (raw.trim().endsWith('%')) radius = (radius / 100) * Math.min(w, h);
      const spec: FilterSpec = {
        width: w,
        height: h,
        radius: Math.min(radius, w / 2, h / 2),
        frost: parseFloat(cs.getPropertyValue('--lg-frost')) || 0,
        dispersion: parseFloat(cs.getPropertyValue('--lg-dispersion')) || 0,
      };
      const key = filterKey(spec);
      if (keyOf.get(el) === key) return;
      if (!filters.has(key) && !build(key, spec)) return;
      keyOf.set(el, key);
      el.style.setProperty('--lg-filter', `url(#${key})`);
    };

    const ro = new ResizeObserver((entries) => {
      for (const e of entries) dirty.add(e.target as HTMLElement);
      schedule();
    });

    const rescan = () => {
      rescanNeeded = false;
      const now = new Set(document.querySelectorAll<HTMLElement>(LENS_SELECTOR));
      for (const el of tracked) {
        if (now.has(el)) continue;
        ro.unobserve(el);
        tracked.delete(el);
        keyOf.delete(el);
      }
      for (const el of now) {
        if (tracked.has(el)) continue;
        tracked.add(el);
        ro.observe(el);
        dirty.add(el);
      }
    };

    const collect = () => {
      if (filters.size < 64) return;
      const used = new Set(keyOf.values());
      for (const [k, f] of filters) {
        if (used.has(k)) continue;
        f.remove();
        filters.delete(k);
      }
    };

    function flush() {
      raf = 0;
      if (rescanNeeded) rescan();
      for (const el of dirty) update(el);
      dirty.clear();
      collect();
    }
    function schedule() {
      if (!raf) raf = requestAnimationFrame(flush);
    }

    const mo = new MutationObserver(() => {
      rescanNeeded = true;
      schedule();
    });
    mo.observe(document.body, { childList: true, subtree: true });
    // Frost depends on the clear↔opaque level and the theme; re-read every surface when either changes.
    const invalidate = () => {
      for (const el of tracked) dirty.add(el);
      schedule();
    };
    const themeMo = new MutationObserver(invalidate);
    themeMo.observe(root, { attributes: true, attributeFilter: ['class'] });
    const onReduced = () => { if (reduced.matches) root.removeAttribute('data-glass-lens'); else root.setAttribute('data-glass-lens', ''); };
    reduced.addEventListener('change', onReduced);
    lens.current = { invalidate };
    schedule();

    return () => {
      lens.current = null;
      cancelAnimationFrame(raf);
      mo.disconnect();
      themeMo.disconnect();
      ro.disconnect();
      reduced.removeEventListener('change', onReduced);
      for (const el of tracked) el.style.removeProperty('--lg-filter');
      svg.remove();
      root.removeAttribute('data-glass-lens');
    };
  }, [lensing]);

  // Rebuild filters (debounced) while the clear↔opaque slider moves.
  useEffect(() => {
    const t = window.setTimeout(() => lens.current?.invalidate(), 120);
    return () => window.clearTimeout(t);
  }, [level]);

  // Specular light: follows the pointer (or device tilt) with a little inertia; fixed top-left light when motion is off.
  useEffect(() => {
    const root = document.documentElement;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const target = { ...DEFAULT_LIGHT };
    const cur = { ...DEFAULT_LIGHT };
    let raf = 0;
    const paint = () => {
      raf = 0;
      cur.x += (target.x - cur.x) * 0.12;
      cur.y += (target.y - cur.y) * 0.12;
      const angle = (Math.atan2(cur.x, -cur.y) * 180) / Math.PI;
      root.style.setProperty('--lg-angle', `${angle.toFixed(1)}deg`);
      root.style.setProperty('--lg-light-x', cur.x.toFixed(3));
      root.style.setProperty('--lg-light-y', cur.y.toFixed(3));
      if (Math.abs(target.x - cur.x) + Math.abs(target.y - cur.y) > 0.002) raf = requestAnimationFrame(paint);
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(paint); };
    const live = () => motion && !reduceMotion.matches;

    let glowEl: HTMLElement | null = null;
    const onMove = (e: PointerEvent) => {
      const el = e.target instanceof Element ? (e.target.closest(GLOW_SELECTOR) as HTMLElement | null) : null;
      if (el) {
        const r = el.getBoundingClientRect();
        el.style.setProperty('--lg-px', `${(e.clientX - r.left).toFixed(0)}px`);
        el.style.setProperty('--lg-py', `${(e.clientY - r.top).toFixed(0)}px`);
      }
      if (glowEl && glowEl !== el) { glowEl.style.removeProperty('--lg-px'); glowEl.style.removeProperty('--lg-py'); }
      glowEl = el;
      if (!live()) return;
      target.x = (e.clientX / window.innerWidth - 0.5) * 1.6;
      target.y = (e.clientY / window.innerHeight - 0.5) * 1.6;
      kick();
    };
    const onTilt = (e: DeviceOrientationEvent) => {
      if (!live() || e.gamma == null || e.beta == null) return;
      target.x = Math.max(-1, Math.min(1, e.gamma / 35));
      target.y = Math.max(-1, Math.min(1, (e.beta - 45) / 35));
      kick();
    };
    const onLeave = () => {
      if (!live()) return;
      target.x = DEFAULT_LIGHT.x;
      target.y = DEFAULT_LIGHT.y;
      kick();
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    window.addEventListener('deviceorientation', onTilt, { passive: true });
    if (!live()) { target.x = DEFAULT_LIGHT.x; target.y = DEFAULT_LIGHT.y; }
    kick();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('deviceorientation', onTilt);
      for (const p of ['--lg-angle', '--lg-light-x', '--lg-light-y']) root.style.removeProperty(p);
    };
  }, [motion]);

  // iOS 27 scroll edge: the top bar turns into one uniform glass toolbar once content scrolls under it.
  useEffect(() => {
    const root = document.documentElement;
    let raf = 0;
    const sync = () => {
      raf = 0;
      root.toggleAttribute('data-glass-scrolled', window.scrollY > 2);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(sync); };
    sync();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      root.removeAttribute('data-glass-scrolled');
    };
  }, []);

  // Range inputs: CSS cannot read a value, so mirror it as --rs-range (0–100%) for the iOS-style filled track.
  useEffect(() => {
    const sync = (el: HTMLInputElement) => {
      const min = Number(el.min || 0);
      const max = Number(el.max || 100);
      const pct = max > min ? ((Number(el.value) - min) / (max - min)) * 100 : 0;
      el.style.setProperty('--rs-range', `${Math.max(0, Math.min(100, pct))}%`);
    };
    const syncAll = () => document.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach(sync);
    const onInput = (e: Event) => { if (e.target instanceof HTMLInputElement && e.target.type === 'range') sync(e.target); };
    let raf = 0;
    const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; syncAll(); }); });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['value', 'max', 'min'] });
    syncAll();
    document.addEventListener('input', onInput, true);
    document.addEventListener('change', onInput, true);
    // React sets .value as a property (no attribute mutation); catch those after a click elsewhere (e.g. a reset button).
    const onUp = () => requestAnimationFrame(syncAll);
    document.addEventListener('pointerup', onUp, true);
    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('change', onInput, true);
      document.removeEventListener('pointerup', onUp, true);
      document.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach((el) => el.style.removeProperty('--rs-range'));
    };
  }, []);

  return null;
}
