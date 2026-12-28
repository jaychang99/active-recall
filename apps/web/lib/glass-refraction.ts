/**
 * Liquid Glass edge refraction for the web.
 *
 * A glass surface is modelled as a slab whose rim (the "bezel") curves down like a convex squircle. Light passing
 * through the rim bends (Snell's law, n = 1.5), so the backdrop seen near the edge is pulled in from further inside.
 * We bake that bend into a displacement map (R = x, G = y, 128 = no shift) and feed it to an SVG
 * feDisplacementMap used as `backdrop-filter: url(#…)` — Chromium renders that; other engines keep the CSS blur.
 *
 * Pure (no DOM) so it can be unit tested; the engine paints the returned pixels into a canvas.
 */

const IOR = 1.5;
const LUT_SIZE = 256;

/** Height of the convex rim at t ∈ [0,1] (0 = outer edge, 1 = where the flat top starts): a squircle quarter. */
export function rimHeight(t: number): number {
  const u = Math.min(1, Math.max(0, t));
  return Math.pow(1 - Math.pow(1 - u, 4), 1 / 4);
}

/** Normalised lateral shift (0–1) of a vertical ray through the rim at t: steepest (largest bend) at the outer edge. */
const SHIFT_LUT: Float32Array = (() => {
  const lut = new Float32Array(LUT_SIZE);
  const h = 1 / LUT_SIZE;
  let max = 0;
  for (let i = 0; i < LUT_SIZE; i++) {
    const t = (i + 0.5) / LUT_SIZE;
    const slope = (rimHeight(Math.min(1, t + h)) - rimHeight(Math.max(0, t - h))) / (2 * h);
    const incidence = Math.atan(slope); // angle between the surface normal and the vertical ray
    const refracted = Math.asin(Math.sin(incidence) / IOR);
    const shift = Math.tan(incidence - refracted);
    lut[i] = shift;
    if (shift > max) max = shift;
  }
  // Normalise, then widen the band a little (γ 0.7) so the bend reads at UI sizes, not only on the outermost pixel.
  for (let i = 0; i < LUT_SIZE; i++) lut[i] = max > 0 ? Math.pow(lut[i]! / max, 0.7) : 0;
  return lut;
})();

export function rimShift(t: number): number {
  if (t <= 0) return 1;
  if (t >= 1) return 0;
  return SHIFT_LUT[Math.min(LUT_SIZE - 1, Math.floor(t * LUT_SIZE))]!;
}

export interface GlassShape {
  width: number;
  height: number;
  radius: number;
}

/** Rim width for a shape: wide enough to read as a lens, never past the corner or a third of the short side. */
export function bezelFor({ width, height, radius }: GlassShape): number {
  const short = Math.min(width, height);
  return Math.max(4, Math.min(28, short * 0.32, Math.max(radius, 10) * 0.95));
}

/** Largest backdrop shift in CSS px (feDisplacementMap scale = 2 × this). */
export function maxShiftFor(shape: GlassShape): number {
  return Math.max(3, Math.min(22, bezelFor(shape) * 0.85));
}

/** Signed distance from (x,y) to a rounded rectangle centred in the box (negative inside). */
function roundedRectSdf(x: number, y: number, hw: number, hh: number, r: number): number {
  const qx = Math.abs(x) - (hw - r);
  const qy = Math.abs(y) - (hh - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * RGBA pixels (width × height, 1 px = 1 CSS px) of the displacement map. Neutral (128,128) everywhere but the rim,
 * where the vector points inward along the surface normal, scaled by the refraction profile.
 */
export function displacementPixels(shape: GlassShape): Uint8ClampedArray<ArrayBuffer> {
  const w = Math.max(1, Math.round(shape.width));
  const h = Math.max(1, Math.round(shape.height));
  const r = Math.max(0, Math.min(shape.radius, w / 2, h / 2));
  const bezel = bezelFor({ width: w, height: h, radius: r });
  const data = new Uint8ClampedArray(w * h * 4);
  new Uint32Array(data.buffer).fill(neutralWord());
  const hw = w / 2;
  const hh = h / 2;
  // Only rows near the top/bottom (corners) need the whole width; middle rows only have rim at the two sides.
  const band = Math.ceil(Math.max(r, bezel)) + 1;
  const sideBand = Math.ceil(bezel) + 1;
  const write = (x: number, y: number) => {
    const px = x + 0.5 - hw;
    const py = y + 0.5 - hh;
    const d = -roundedRectSdf(px, py, hw, hh, r); // distance inside the edge
    if (d <= 0 || d >= bezel) return;
    // Outward normal from the SDF gradient (central differences).
    const e = 0.5;
    let nx = roundedRectSdf(px + e, py, hw, hh, r) - roundedRectSdf(px - e, py, hw, hh, r);
    let ny = roundedRectSdf(px, py + e, hw, hh, r) - roundedRectSdf(px, py - e, hw, hh, r);
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    const m = rimShift(d / bezel);
    const i = (y * w + x) * 4;
    // Sample from inside: shift opposite to the outward normal.
    data[i] = 128 - nx * m * 127;
    data[i + 1] = 128 - ny * m * 127;
  };
  for (let y = 0; y < h; y++) {
    if (y < band || y >= h - band) {
      for (let x = 0; x < w; x++) write(x, y);
    } else {
      for (let x = 0; x < Math.min(w, sideBand); x++) write(x, y);
      for (let x = Math.max(sideBand, w - sideBand); x < w; x++) write(x, y);
    }
  }
  return data;
}

function neutralWord(): number {
  // RGBA (128,128,0,255) as one 32-bit word in platform byte order.
  const probe = new Uint8ClampedArray([128, 128, 0, 255]);
  return new Uint32Array(probe.buffer)[0]!;
}

export interface FilterSpec extends GlassShape {
  /** Frost (Gaussian blur radius in px) applied before the bend. */
  frost: number;
  /** 0–1: how far apart the red and blue images split at the rim (chromatic dispersion). */
  dispersion: number;
}

export function filterKey(s: FilterSpec): string {
  return `lg-${Math.round(s.width)}x${Math.round(s.height)}r${Math.round(s.radius)}f${Math.round(s.frost * 2)}d${Math.round(s.dispersion * 10)}`;
}

/**
 * SVG <filter> markup: frost → three displacement passes (R, G, B at slightly different strengths = dispersion)
 * → recombined. `mapHref` is the PNG data URL of displacementPixels(spec).
 */
export function filterMarkup(id: string, s: FilterSpec, mapHref: string): string {
  const w = Math.round(s.width);
  const h = Math.round(s.height);
  const scale = maxShiftFor(s) * 2;
  const spread = 0.12 * Math.min(1, Math.max(0, s.dispersion));
  const channel = (name: string, k: number, matrix: string) =>
    `<feDisplacementMap in="frost" in2="map" scale="${(scale * k).toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="d${name}"/>` +
    `<feColorMatrix in="d${name}" type="matrix" values="${matrix}" result="${name}"/>`;
  const frost = s.frost > 0.05 ? `<feGaussianBlur in="SourceGraphic" stdDeviation="${s.frost.toFixed(2)}" result="frost"/>` : `<feOffset in="SourceGraphic" result="frost"/>`;
  return (
    `<filter id="${id}" x="0" y="0" width="${w}" height="${h}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">` +
    frost +
    `<feImage href="${mapHref}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/>` +
    (spread > 0
      ? channel('r', 1 + spread, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0') +
        channel('g', 1, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0') +
        channel('b', 1 - spread, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0') +
        `<feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="b" mode="screen"/>`
      : `<feDisplacementMap in="frost" in2="map" scale="${scale.toFixed(2)}" xChannelSelector="R" yChannelSelector="G"/>`) +
    `</filter>`
  );
}
