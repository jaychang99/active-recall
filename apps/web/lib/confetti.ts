/**
 * A short, silent confetti burst ("정답 빵빠레") drawn on one shared, click-through canvas.
 * No dependency: a few dozen paper bits with gravity, drag, a flip and a fade-out, gone in under two seconds.
 * Respects prefers-reduced-motion (returns false without drawing anything).
 */

interface Bit { x: number; y: number; vx: number; vy: number; rot: number; vrot: number; flip: number; vflip: number; w: number; h: number; color: string; round: boolean; born: number; life: number }

// The design system's state hues, light and dark variants together, so the burst reads on either theme
// and leans "correct" (teal/green) with a few warm bits for the party.
const COLORS = ['#0f766e', '#35b5a9', '#1f7a3a', '#5fcf85', '#f2b84b', '#ff8a80', '#35b5a9', '#5fcf85'];
const GRAVITY = 1400; // px/s²
const DRAG = 1.6; // 1/s

let canvas: HTMLCanvasElement | null = null;
let frame = 0;
let bits: Bit[] = [];
let last = 0;

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function ensureCanvas(): HTMLCanvasElement {
  if (canvas?.isConnected) return canvas;
  const c = document.createElement('canvas');
  c.setAttribute('aria-hidden', 'true');
  c.dataset.testid = 'confetti';
  Object.assign(c.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: '60' });
  document.body.appendChild(c);
  canvas = c;
  return c;
}

function resize(c: HTMLCanvasElement) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(window.innerWidth * dpr);
  const h = Math.round(window.innerHeight * dpr);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return dpr;
}

function tick(now: number) {
  const c = canvas;
  const ctx = c?.getContext('2d');
  if (!c || !ctx) return stop();
  const dt = Math.min((now - last) / 1000, 1 / 30);
  last = now;
  const dpr = resize(c);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  const drag = Math.exp(-DRAG * dt);
  bits = bits.filter((b) => now - b.born < b.life && b.y < window.innerHeight + 40);
  for (const b of bits) {
    b.vx *= drag;
    b.vy = b.vy * drag + GRAVITY * dt * 0.55;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.rot += b.vrot * dt;
    b.flip += b.vflip * dt;
    const age = (now - b.born) / b.life;
    ctx.globalAlpha = age < 0.7 ? 1 : Math.max(0, 1 - (age - 0.7) / 0.3);
    ctx.fillStyle = b.color;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.rot);
    ctx.scale(1, Math.cos(b.flip)); // paper turning over
    if (b.round) { ctx.beginPath(); ctx.arc(0, 0, b.w / 2, 0, Math.PI * 2); ctx.fill(); } else ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  if (bits.length) frame = requestAnimationFrame(tick);
  else stop();
}

function stop() {
  cancelAnimationFrame(frame);
  frame = 0;
  bits = [];
  canvas?.remove();
  canvas = null;
}

/**
 * Fire one burst. `origin` is in viewport pixels (default: horizontal centre, a bit above the middle).
 * Returns whether anything was drawn (false under reduced motion or without a DOM).
 */
export function burstConfetti(opts: { origin?: { x: number; y: number }; count?: number } = {}): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined' || prefersReducedMotion()) return false;
  const c = ensureCanvas();
  if (!c.getContext('2d')) { stop(); return false; }
  const narrow = window.innerWidth < 640;
  const count = opts.count ?? (narrow ? 60 : 90);
  const origin = opts.origin ?? { x: window.innerWidth / 2, y: window.innerHeight * 0.42 };
  const now = performance.now();
  const speed = narrow ? 620 : 820;
  for (let i = 0; i < count; i++) {
    // Mostly upward fan (±70° around straight up), a few stragglers sideways.
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * (Math.PI * 0.78) * (Math.random() < 0.85 ? 1 : 1.6);
    const v = speed * (0.45 + Math.random() * 0.65);
    const w = 7 + Math.random() * 7;
    bits.push({
      x: origin.x + (Math.random() - 0.5) * 24, y: origin.y + (Math.random() - 0.5) * 12,
      vx: Math.cos(angle) * v, vy: Math.sin(angle) * v,
      rot: Math.random() * Math.PI, vrot: (Math.random() - 0.5) * 14,
      flip: Math.random() * Math.PI, vflip: 6 + Math.random() * 10,
      w, h: w * (0.45 + Math.random() * 0.3), color: COLORS[i % COLORS.length]!, round: Math.random() < 0.2,
      born: now, life: 1500 + Math.random() * 500,
    });
  }
  if (!frame) { last = now; frame = requestAnimationFrame(tick); }
  return true;
}
