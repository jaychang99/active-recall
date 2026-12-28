import { describe, expect, it } from 'vitest';
import { GLASS_BOOT_SCRIPT, GLASS_DEFAULTS, GLASS_STORAGE_KEY, applyGlassAttributes, clampLevel, parseGlassPrefs } from './glass-prefs';
import { bezelFor, displacementPixels, filterKey, filterMarkup, rimHeight, rimShift } from './glass-refraction';

describe('glass prefs', () => {
  it('defaults to off with the iOS midpoint level', () => {
    expect(parseGlassPrefs(null)).toEqual(GLASS_DEFAULTS);
    expect(GLASS_DEFAULTS).toMatchObject({ enabled: false, level: 50 });
  });

  it('parses, clamps and tolerates junk', () => {
    expect(parseGlassPrefs('{"enabled":true,"level":140,"motion":false}')).toEqual({ enabled: true, level: 100, motion: false, lensing: true });
    expect(parseGlassPrefs('{"enabled":"yes","level":"x"}')).toEqual({ ...GLASS_DEFAULTS, level: 50 });
    expect(parseGlassPrefs('not json')).toEqual(GLASS_DEFAULTS);
    expect(clampLevel(-3)).toBe(0);
    expect(clampLevel(42.6)).toBe(43);
  });

  it('reflects prefs on the root element and clears them when off', () => {
    const root = document.documentElement;
    applyGlassAttributes(root, { enabled: true, level: 25, motion: false, lensing: true });
    expect(root.hasAttribute('data-glass')).toBe(true);
    expect(root.hasAttribute('data-glass-still')).toBe(true);
    expect(root.style.getPropertyValue('--lg-t')).toBe('0.25');
    applyGlassAttributes(root, GLASS_DEFAULTS);
    expect(root.hasAttribute('data-glass')).toBe(false);
    expect(root.style.getPropertyValue('--lg-t')).toBe('');
  });

  it('boot script applies the same attributes before hydration', () => {
    const root = document.documentElement;
    localStorage.setItem(GLASS_STORAGE_KEY, JSON.stringify({ enabled: true, level: 80 }));
    new Function(GLASS_BOOT_SCRIPT)();
    expect(root.hasAttribute('data-glass')).toBe(true);
    expect(root.style.getPropertyValue('--lg-t')).toBe('0.8');
    applyGlassAttributes(root, GLASS_DEFAULTS);
    localStorage.setItem(GLASS_STORAGE_KEY, JSON.stringify({ enabled: false, level: 80 }));
    new Function(GLASS_BOOT_SCRIPT)();
    expect(root.hasAttribute('data-glass')).toBe(false);
    localStorage.removeItem(GLASS_STORAGE_KEY);
  });
});

describe('glass refraction', () => {
  it('rim profile rises from the edge and bends most at the edge', () => {
    expect(rimHeight(0)).toBe(0);
    expect(rimHeight(1)).toBe(1);
    expect(rimShift(0)).toBe(1);
    expect(rimShift(1)).toBe(0);
    expect(rimShift(0.1)).toBeGreaterThan(rimShift(0.6));
  });

  it('is neutral inside and points inward at the rim', () => {
    const shape = { width: 120, height: 48, radius: 24 };
    const px = displacementPixels(shape);
    const at = (x: number, y: number) => { const i = (y * 120 + x) * 4; return [px[i]!, px[i + 1]!] as const; };
    expect(at(60, 24)).toEqual([128, 128]); // flat top
    const [lr, lg] = at(0, 24); // left rim samples to the right
    expect(lr).toBeGreaterThan(220);
    expect(at(2, 24)[0]).toBeGreaterThan(150);
    expect(Math.abs(lg - 128)).toBeLessThan(4);
    const [rr] = at(119, 24); // right rim samples to the left
    expect(rr).toBeLessThan(36);
    const [, tg] = at(60, 0); // top rim samples downward
    expect(tg).toBeGreaterThan(220);
    expect(bezelFor(shape)).toBeLessThanOrEqual(48 * 0.32 + 1e-9);
  });

  it('builds a stable filter id and markup sized to the surface', () => {
    const spec = { width: 200.4, height: 44, radius: 22, frost: 4, dispersion: 0.5 };
    expect(filterKey(spec)).toBe('lg-200x44r22f8d5');
    const svg = filterMarkup(filterKey(spec), spec, 'data:image/png;base64,AAAA');
    expect(svg).toContain('id="lg-200x44r22f8d5"');
    expect(svg).toContain('width="200" height="44"');
    expect(svg.match(/feDisplacementMap/g)).toHaveLength(3);
    expect(filterMarkup('x', { ...spec, dispersion: 0 }, 'u').match(/feDisplacementMap/g)).toHaveLength(1);
  });
});
