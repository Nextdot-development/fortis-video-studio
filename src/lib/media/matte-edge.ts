/**
 * The cut-out's edge made clean (BG cut, 2026-12-17). The model's mask is good but soft: between strands of hair and along
 * moving edges the room behind still shows, as a pale line on a dark b-roll. Near the edge each pixel is judged by its
 * colour against the doctor's just inside and the room's just outside: what looks like the room is cleared, and the room's
 * share is taken out of the colours that stay. Where the two look alike (a white coat on a white wall) the mask is kept.
 */
export const EDGE = {
  /** How far inside the edge the room is looked for, and how far colours are gathered from (pixels of a 1080-wide frame). */
  band: 24, reach: 44,
  /** Colours nearer than this (0–1) cannot be told apart. */
  differ: 0.16,
  /** A pixel this much like the doctor (0–1) stays whole; this little, goes. */
  keep: 0.62, drop: 0.14,
} as const;

/**
 * Cleans the top `rows` rows (where b-roll shows) of one frame in place: `rgb` 8-bit colours, `alpha` the model's mask
 * (0–1). Returns the mask as 8-bit. `edge`: the settings above (given in a worker thread, where nothing outside it exists).
 */
export function cleanEdge(rgb: Uint8Array, alpha: ArrayLike<number>, w: number, h: number, rows = h, edge: typeof EDGE = EDGE): Uint8Array {
  // Everything it uses is inside it or passed in: matte.ts also runs it in worker threads, from its source text.
  const E = edge;
  /** Sums over a (2r+1)² square round each pixel, by running sums. `tmp` is scratch. */
  function boxSum(src: Float32Array, w: number, h: number, r: number, out: Float32Array, tmp: Float32Array) {
    for (let y = 0; y < h; y++) {
      const o = y * w;
      let s = 0;
      for (let x = 0; x <= Math.min(r, w - 1); x++) s += src[o + x];
      for (let x = 0; x < w; x++) {
        tmp[o + x] = s;
        if (x + r + 1 < w) s += src[o + x + r + 1];
        if (x - r >= 0) s -= src[o + x - r];
      }
    }
    const col = new Float64Array(w);
    for (let y = 0; y <= Math.min(r, h - 1); y++) for (let x = 0; x < w; x++) col[x] += tmp[y * w + x];
    for (let y = 0; y < h; y++) {
      const o = y * w, add = (y + r + 1) * w, sub = (y - r) * w;
      for (let x = 0; x < w; x++) {
        out[o + x] = col[x];
        if (y + r + 1 < h) col[x] += tmp[add + x];
        if (y - r >= 0) col[x] -= tmp[sub + x];
      }
    }
  }
  const k = w / 1080;
  const band = Math.max(1, Math.round(E.band * k)), reach = Math.max(2, Math.round(E.reach * k));
  const out = new Uint8Array(w * h);
  // The mask's own levels: its faint haze cleared, its near-solid made solid.
  const level = (a: number) => Math.max(0, Math.min(1, (a - 0.06) / 0.88));
  for (let i = 0; i < w * h; i++) out[i] = Math.round(level(alpha[i]) * 255);
  // The colours round a pixel change slowly: gathered from every other pixel and row, at a quarter of the work.
  const H = Math.min(h, rows), W2 = w >> 1, H2 = H >> 1, n = W2 * H2;
  const at = (j: number) => ((j / W2) | 0) * 2 * w + (j % W2) * 2;
  const room = new Float32Array(n), near = new Float32Array(n), inner = new Float32Array(n), tmp = new Float32Array(n), v = new Float32Array(n);
  for (let j = 0; j < n; j++) room[j] = alpha[at(j)] < 0.02 ? 1 : 0;
  boxSum(room, W2, H2, Math.max(1, band >> 1), near, tmp);
  let any = false;
  for (let j = 0; j < n; j++) {
    const a = alpha[at(j)];
    inner[j] = a > 0.97 && near[j] < 0.5 ? 1 : 0;
    if (near[j] >= 0.5 && a >= 0.02) any = true;
  }
  if (!any) return out;
  // The doctor's and the room's colour round each pixel.
  const r2 = Math.max(1, reach >> 1);
  const inW = new Float32Array(n), roomW = new Float32Array(n);
  boxSum(inner, W2, H2, r2, inW, tmp);
  boxSum(room, W2, H2, r2, roomW, tmp);
  const F = [0, 1, 2].map(() => new Float32Array(n)), B = [0, 1, 2].map(() => new Float32Array(n));
  for (let c = 0; c < 3; c++) {
    for (let j = 0; j < n; j++) v[j] = inner[j] ? rgb[3 * at(j) + c] / 255 : 0;
    boxSum(v, W2, H2, r2, F[c], tmp);
    for (let j = 0; j < n; j++) v[j] = room[j] ? rgb[3 * at(j) + c] / 255 : 0;
    boxSum(v, W2, H2, r2, B[c], tmp);
  }
  for (let i = 0; i < H2 * 2 * w; i++) {
    if (alpha[i] < 0.02) continue;
    const j = (((i / w) | 0) >> 1) * W2 + Math.min(W2 - 1, (i % w) >> 1);
    if (near[j] < 0.5 || roomW[j] < 2) continue;
    let a = level(alpha[i]);
    const b = [B[0][j] / roomW[j], B[1][j] / roomW[j], B[2][j] / roomW[j]];
    const I = [rgb[3 * i] / 255, rgb[3 * i + 1] / 255, rgb[3 * i + 2] / 255];
    const known = inW[j] >= 3;
    const f = known ? [F[0][j] / inW[j], F[1][j] / inW[j], F[2][j] / inW[j]] : I;
    const d = [f[0] - b[0], f[1] - b[1], f[2] - b[2]];
    const far = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    const apart = known && far > E.differ * E.differ;
    if (apart) {
      const like = ((I[0] - b[0]) * d[0] + (I[1] - b[1]) * d[1] + (I[2] - b[2]) * d[2]) / far;
      // Easing in as the colours get far enough apart to tell.
      const trust = Math.min(1, (Math.sqrt(far) - E.differ) / E.differ);
      const most = Math.max(0, Math.min(1, (like - E.drop) / (E.keep - E.drop)));
      a = Math.min(a, 1 - trust * (1 - most));
    }
    out[i] = Math.round(a * 255);
    if (a >= 0.999 || a <= 0.004) continue;
    for (let c = 0; c < 3; c++) {
      // The room's share taken out; a nearly clear pixel has too little of its own left, so it takes the doctor's.
      const own = (I[c] - (1 - a) * b[c]) / a;
      const t = apart ? Math.min(1, a * 1.6) : 1;
      const col = t * Math.max(0, Math.min(1, own)) + (1 - t) * f[c];
      rgb[3 * i + c] = Math.round(Math.max(0, Math.min(1, col)) * 255);
    }
  }
  return out;
}
