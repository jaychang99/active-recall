'use client';
import { useEffect } from 'react';

/**
 * Glass mode wallpaper: a slowly flowing mesh gradient (domain-warped simplex noise) with drifting soft-edged orbs,
 * in the app's teal family plus cool/warm companions. Glass needs something behind it to bend and blur —
 * like an iOS wallpaper, it sits under every page. Visual only; nothing reads from it.
 *
 * Renders at a reduced resolution (it is blurred by every surface above it anyway), pauses in hidden tabs,
 * draws a single still frame for Reduce Motion / motion off, and falls back to the CSS gradient in glass.css
 * when WebGL is unavailable.
 */

const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uLight;
uniform vec3 uBase[4];
uniform vec3 uOrb[5];
uniform float uOrbMix;
uniform float uDark;

vec3 mod289(vec3 x){ return x - floor(x * (1.0/289.0)) * 289.0; }
vec4 mod289(vec4 x){ return x - floor(x * (1.0/289.0)) * 289.0; }
vec4 permute(vec4 x){ return mod289(((x*34.0)+1.0)*x); }
vec4 taylorInvSqrt(vec4 r){ return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v){
  const vec2 C = vec2(1.0/6.0, 1.0/3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main(){
  float s = min(uRes.x, uRes.y);
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / s;
  p.y = -p.y;
  float t = uTime * 0.035;

  // Domain-warped flow field (two warps) for the mesh gradient.
  vec2 q = vec2(snoise(vec3(p * 0.85, t)), snoise(vec3(p * 0.85 + vec2(5.2, 1.3), t)));
  vec2 r = vec2(snoise(vec3(p * 1.2 + 1.6 * q + vec2(1.7, 9.2), t * 1.25)), snoise(vec3(p * 1.2 + 1.6 * q + vec2(8.3, 2.8), t * 1.25)));
  float f = snoise(vec3(p * 1.05 + 1.4 * r, t * 0.8));

  vec3 col = mix(uBase[0], uBase[1], smoothstep(-0.7, 0.7, q.x + 0.35 * p.x));
  col = mix(col, uBase[2], smoothstep(-0.35, 0.85, r.y) * 0.85);
  col = mix(col, uBase[3], smoothstep(0.1, 0.95, f) * 0.75);

  // Drifting orbs with a defined (but soft) edge, so refraction at glass rims has shapes to bend.
  float aspect = uRes.x / uRes.y;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    vec2 c = vec2(
      sin(t * (0.9 + fi * 0.23) + fi * 1.9) * 0.62 * max(aspect, 1.0),
      cos(t * (0.7 + fi * 0.17) + fi * 2.7) * 0.42
    );
    c += 0.06 * vec2(snoise(vec3(fi, t * 2.0, 0.0)), snoise(vec3(t * 2.0, fi, 1.0)));
    float rad = 0.17 + 0.07 * sin(fi * 3.1 + t * 1.3);
    float d = length(p - c);
    float body = smoothstep(rad, rad - 0.05, d);
    float halo = smoothstep(rad * 2.4, rad * 0.6, d) * 0.35;
    col = mix(col, uOrb[i], (body * 0.9 + halo) * uOrbMix);
    // Thin bright rim on each orb (a hint of iridescence).
    float rim = smoothstep(0.012, 0.0, abs(d - rad + 0.012));
    col += rim * 0.05 * (1.0 - uDark * 0.4) * vec3(1.0, 0.97, 1.03);
  }

  // Broad, soft key light that leans toward the pointer.
  vec2 lp = uLight * vec2(0.8, 0.6);
  float key = exp(-2.4 * dot(p - lp, p - lp));
  col += key * mix(0.06, 0.05, uDark) * mix(vec3(1.0), vec3(0.55, 0.9, 0.85), uDark);

  // Vignette (stronger in dark) and blue-noise-ish dither against banding.
  float vig = smoothstep(1.35, 0.2, length(p * vec2(0.85, 1.1)));
  col *= mix(0.94, 0.72, uDark) + vig * mix(0.06, 0.28, uDark);
  col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0 * 1.5;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

const PALETTES = {
  light: {
    base: ['#e3f4f0', '#dde6fa', '#f1e6f6', '#fbf1e4'],
    orb: ['#a6e3d9', '#b4c8fb', '#f3c2de', '#ffdcab', '#bfeccd'],
    mix: 0.5,
  },
  dark: {
    base: ['#03110f', '#060f2c', '#170a26', '#021a1a'],
    orb: ['#0f6f67', '#1c3a9b', '#5b2480', '#7a4211', '#115a44'],
    mix: 0.62,
  },
} as const;

/** Device pixels per canvas pixel: the wallpaper is always seen blurred, so half resolution is plenty. */
const SCALE = 0.5;

export function GlassWallpaper({ animate }: { animate: boolean }) {
  useEffect(() => {
    // A fresh canvas per mount: a context released with loseContext() can never be fetched again from the same element
    // (and Strict Mode mounts effects twice in development).
    const canvas = document.createElement('canvas');
    canvas.className = 'lg-wallpaper';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.prepend(canvas);
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
    if (!gl) { canvas.remove(); return; }
    const root = document.documentElement;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? 'shader');
      return sh;
    };
    let prog: WebGLProgram;
    try {
      prog = gl.createProgram()!;
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
    } catch (e) {
      console.warn('[glass] wallpaper shader unavailable, using CSS fallback', e);
      canvas.remove();
      return;
    }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const uRes = u('uRes'), uTime = u('uTime'), uLight = u('uLight'), uBase = u('uBase'), uOrb = u('uOrb'), uOrbMix = u('uOrbMix'), uDark = u('uDark');

    const setPalette = () => {
      const dark = root.classList.contains('dark');
      const pal = dark ? PALETTES.dark : PALETTES.light;
      gl.uniform3fv(uBase, pal.base.flatMap(hex));
      gl.uniform3fv(uOrb, pal.orb.flatMap(hex));
      gl.uniform1f(uOrbMix, pal.mix);
      gl.uniform1f(uDark, dark ? 1 : 0);
    };
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(window.innerWidth * dpr * SCALE));
      const h = Math.max(1, Math.round(window.innerHeight * dpr * SCALE));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.uniform2f(uRes, w, h);
    };

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const moving = () => animate && !reduceMotion.matches && !document.hidden;
    // Start part-way into the flow so the first (or only, when still) frame is already composed.
    const t0 = performance.now() - 40_000;
    let raf = 0;
    const draw = (now: number) => {
      raf = 0;
      const lx = parseFloat(root.style.getPropertyValue('--lg-light-x')) || -0.42;
      const ly = parseFloat(root.style.getPropertyValue('--lg-light-y')) || -0.62;
      gl.uniform2f(uLight, lx, ly);
      gl.uniform1f(uTime, moving() ? (now - t0) / 1000 : 40);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.dataset.ready = '';
      if (moving()) raf = requestAnimationFrame(draw);
    };
    const redraw = () => { if (!raf) raf = requestAnimationFrame(draw); };

    setPalette();
    resize();
    redraw();
    const onResize = () => { resize(); redraw(); };
    const themeMo = new MutationObserver(() => { setPalette(); redraw(); });
    themeMo.observe(root, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', redraw);
    reduceMotion.addEventListener('change', redraw);
    const onLost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; delete canvas.dataset.ready; };
    canvas.addEventListener('webglcontextlost', onLost);

    return () => {
      cancelAnimationFrame(raf);
      themeMo.disconnect();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', redraw);
      reduceMotion.removeEventListener('change', redraw);
      canvas.removeEventListener('webglcontextlost', onLost);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    };
  }, [animate]);

  return null;
}
