'use client';
import { useCallback, useSyncExternalStore } from 'react';
import { GLASS_CHANGE_EVENT, GLASS_DEFAULTS, GLASS_STORAGE_KEY, clampLevel, parseGlassPrefs, type GlassPrefs } from './glass-prefs';

/** Client store for the glass prefs (localStorage + same-tab event + cross-tab storage event). Pure helpers live in glass-prefs.ts. */
let cache: { raw: string | null; value: GlassPrefs } = { raw: null, value: GLASS_DEFAULTS };

function readRaw(): string | null {
  try { return window.localStorage.getItem(GLASS_STORAGE_KEY); } catch { return null; }
}

export function readGlassPrefs(): GlassPrefs {
  if (typeof window === 'undefined') return GLASS_DEFAULTS;
  const raw = readRaw();
  if (raw !== cache.raw) cache = { raw, value: parseGlassPrefs(raw) };
  return cache.value;
}

export function writeGlassPrefs(patch: Partial<GlassPrefs>) {
  const next = { ...readGlassPrefs(), ...patch };
  next.level = clampLevel(next.level);
  try { window.localStorage.setItem(GLASS_STORAGE_KEY, JSON.stringify(next)); } catch { /* storage unavailable: still applied for this page */ cache = { raw: JSON.stringify(next), value: next }; }
  window.dispatchEvent(new Event(GLASS_CHANGE_EVENT));
}

function subscribe(cb: () => void) {
  const onStorage = (e: StorageEvent) => { if (e.key === GLASS_STORAGE_KEY) cb(); };
  window.addEventListener(GLASS_CHANGE_EVENT, cb);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(GLASS_CHANGE_EVENT, cb); window.removeEventListener('storage', onStorage); };
}

export function useGlassPrefs(): [GlassPrefs, (patch: Partial<GlassPrefs>) => void] {
  const prefs = useSyncExternalStore(subscribe, readGlassPrefs, () => GLASS_DEFAULTS);
  const set = useCallback((patch: Partial<GlassPrefs>) => writeGlassPrefs(patch), []);
  return [prefs, set];
}
