import { afterEach, describe, expect, it, vi } from 'vitest';
import { burstConfetti } from './confetti';

// jsdom has no matchMedia: stub the one query the burst asks.
const motion = (reduce: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduce && q.includes('reduce'), media: q }) as MediaQueryList);

describe('burstConfetti', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.querySelectorAll('[data-testid="confetti"]').forEach((n) => n.remove()); });

  it('draws nothing when the system asks for reduced motion', () => {
    motion(true);
    expect(burstConfetti()).toBe(false);
    expect(document.querySelector('[data-testid="confetti"]')).toBeNull();
  });

  it('adds one click-through canvas and reuses it for a second burst', () => {
    motion(false);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    expect(burstConfetti()).toBe(true);
    expect(burstConfetti()).toBe(true);
    const canvases = document.querySelectorAll<HTMLCanvasElement>('[data-testid="confetti"]');
    expect(canvases).toHaveLength(1);
    expect(canvases[0]!.style.pointerEvents).toBe('none');
    expect(canvases[0]!.getAttribute('aria-hidden')).toBe('true');
  });
});
