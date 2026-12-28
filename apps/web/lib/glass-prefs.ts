/**
 * Glass mode (iOS 26/27 Liquid Glass look). Purely visual and per browser, like the theme:
 * nothing here reaches the API or changes how the app behaves.
 *
 * `level` is the iOS 27 Liquid Glass slider: 0 = clear glass, 100 = fully tinted (near opaque); Apple's default is the middle.
 */
export interface GlassPrefs {
  enabled: boolean;
  /** 0 (clear) – 100 (opaque). */
  level: number;
  /** Animated wallpaper and specular highlights that follow the pointer. Off = still image, fixed light. */
  motion: boolean;
  /** Edge refraction through SVG displacement (Chromium only; the most expensive part). */
  lensing: boolean;
}

export const GLASS_STORAGE_KEY = 'rs-glass';
export const GLASS_DEFAULTS: GlassPrefs = { enabled: false, level: 50, motion: true, lensing: true };
export const GLASS_CHANGE_EVENT = 'rs-glass-change';

export function clampLevel(n: unknown): number {
  const v = typeof n === 'number' ? n : Number(n);
  if (!Number.isFinite(v)) return GLASS_DEFAULTS.level;
  return Math.round(Math.min(100, Math.max(0, v)));
}

export function parseGlassPrefs(raw: string | null | undefined): GlassPrefs {
  if (!raw) return GLASS_DEFAULTS;
  try {
    const p = JSON.parse(raw) as Partial<GlassPrefs> | null;
    if (!p || typeof p !== 'object') return GLASS_DEFAULTS;
    return {
      enabled: p.enabled === true,
      level: p.level === undefined ? GLASS_DEFAULTS.level : clampLevel(p.level),
      motion: p.motion !== false,
      lensing: p.lensing !== false,
    };
  } catch {
    return GLASS_DEFAULTS;
  }
}

/** Reflect the prefs on <html>: `data-glass` switches every glass rule in glass.css on; `--lg-t` (0–1) drives the clear↔opaque mix. */
export function applyGlassAttributes(root: HTMLElement, prefs: GlassPrefs) {
  if (!prefs.enabled) {
    root.removeAttribute('data-glass');
    root.removeAttribute('data-glass-still');
    root.removeAttribute('data-glass-lens');
    root.removeAttribute('data-glass-scrolled');
    root.style.removeProperty('--lg-t');
    return;
  }
  root.setAttribute('data-glass', '');
  root.style.setProperty('--lg-t', String(prefs.level / 100));
  root.toggleAttribute('data-glass-still', !prefs.motion);
}

/** Runs before first paint (layout <head>) so a reload never flashes the plain theme. Mirrors parseGlassPrefs + applyGlassAttributes. */
export const GLASS_BOOT_SCRIPT = `(function(){try{var p=JSON.parse(localStorage.getItem(${JSON.stringify(GLASS_STORAGE_KEY)})||'null');if(!p||p.enabled!==true)return;var d=document.documentElement,l=Number(p.level);if(!isFinite(l))l=${GLASS_DEFAULTS.level};l=Math.round(Math.min(100,Math.max(0,l)));d.setAttribute('data-glass','');d.style.setProperty('--lg-t',String(l/100));if(p.motion===false)d.setAttribute('data-glass-still','')}catch(e){}})();`;
