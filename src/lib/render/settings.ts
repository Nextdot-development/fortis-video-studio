/** Film size per format: 1080 pixels or more on the short side. */
export const CANVAS = { short: { w: 1080, h: 1920 }, long: { w: 1920, h: 1080 } } as const;

/** Every film is at least this sharp and this smooth. */
export const FILM_MIN = { side: 1080, fps: 30 } as const;

/**
 * The film's frame rate (an FFmpeg rate) for a recording's: never below 30 fps, so 24, 25 and 29.97 fps recordings
 * become 30 fps (frames are repeated, nothing is dropped); faster recordings (50, 59.94, 60 fps) keep their rate.
 */
export function filmFps(recordingFps: number): string {
  if (!Number.isFinite(recordingFps) || recordingFps < FILM_MIN.fps - 0.001 || Math.abs(recordingFps - 29.97) < 0.01) return String(FILM_MIN.fps);
  if (Math.abs(recordingFps - 59.94) < 0.01) return "60000/1001";
  return String(Math.round(recordingFps));
}

/** Frames per second of an FFmpeg rate ("30", "60000/1001"). */
export const rateValue = (rate: string) => {
  const [n, d = "1"] = rate.split("/");
  return Number(n) / Number(d);
};

/**
 * Speaker colour grade. Temperature, exposure, contrast and saturation run from -1 to 1; `smooth` (skin
 * smoothing) from 0 to 1. 0 leaves the picture untouched.
 *
 * Enhance: the `auto*` values are the correction Enhance measured for this shot, and `enhance` its strength
 * (0 = off, 1 = as measured, up to 1.5). They add to the editor's own sliders, so either can change on its own.
 */
export type Colour = {
  temperature: number;
  exposure: number;
  contrast: number;
  saturation: number;
  /**
   * Deeper shadows, 0 to 1: tones between black and skin come down (most half way between), while black itself, skin
   * and whites stay where they are. Lifted, greyish blacks are what made raw footage look dull.
   */
  blacks: number;
  smooth: number;
  enhance: number;
  autoTemperature: number;
  autoExposure: number;
  autoContrast: number;
  autoSaturation: number;
  autoBlacks: number;
};

/** Every colour setting, in a fixed order (for the preview's query string). */
export const COLOUR_KEYS = [
  "temperature", "exposure", "contrast", "saturation", "blacks", "smooth", "enhance",
  "autoTemperature", "autoExposure", "autoContrast", "autoSaturation", "autoBlacks",
] as const satisfies readonly (keyof Colour)[];

/** Strongest Enhance setting (150 %). */
export const MAX_ENHANCE = 1.5;

export type Sound = {
  /**
   * Change from the automatic voice level, in dB. The voice is brought to the house loudness on its own (raised
   * when low, lowered when loud), never so far that it breaks up; this moves it up or down from there.
   */
  level: number;
  denoise: boolean;
  /** Voice clarity, 0 (off) to 1: less boxiness, more presence and air, with sharp "s" sounds kept down. */
  enhance: number;
  /** Tone, -1 (brighter) to 1 (softer, warmer); 0 leaves it as recorded. */
  tone: number;
  /** Pitch change in semitones (-3 to 3), keeping the voice's natural character and its timing. */
  pitch: number;
  /** Myth vs Fact: the question voice's pitch change in semitones (-6 to 6), set by hand or to match the doctor. */
  questionPitch: number;
  /** Music track file from the brand manifest, null for automatic, "none" for no music. */
  music: string | null;
  /** Extra music level in dB on top of the house mix (bed 9 dB under speech). */
  musicLevel: number;
  /** The whoosh at doctor ↔ b-roll cuts. */
  transitionSound: boolean;
};

/** Per-slide b-roll framing: size and position in the frame, zoom inside it, and the focus point. */
export type BrollFrame = { scale: number; x: number; y: number; zoom: number; focusX: number; focusY: number };

/**
 * Framing of the doctor's shot: `zoom` (1 = the frame just filled) and where the crop sits, from 0 (left/top
 * edge of the recording) to 1 (right/bottom edge); 0.5 is centred.
 */
export type Framing = { zoom: number; x: number; y: number };

export type EditSettings = { colour: Colour; sound: Sound; framing: Framing };

export const DEFAULT_COLOUR: Colour = {
  temperature: 0, exposure: 0, contrast: 0, saturation: 0, blacks: 0, smooth: 0,
  enhance: 0, autoTemperature: 0, autoExposure: 0, autoContrast: 0, autoSaturation: 0, autoBlacks: 0,
};

/** The grade that is applied: the editor's sliders plus Enhance at its strength. */
export function effectiveColour(c: Colour) {
  const k = Math.min(MAX_ENHANCE, Math.max(0, Number.isFinite(c.enhance) ? c.enhance : 0));
  const add = (v: number, a: number) => (Number.isFinite(v) ? v : 0) + k * (Number.isFinite(a) ? a : 0);
  return {
    temperature: add(c.temperature, c.autoTemperature),
    exposure: add(c.exposure, c.autoExposure),
    contrast: add(c.contrast, c.autoContrast),
    saturation: add(c.saturation, c.autoSaturation),
    blacks: add(c.blacks, c.autoBlacks),
  };
}
export const DEFAULT_SOUND: Sound = { level: 0, denoise: true, enhance: 0, tone: 0, pitch: 0, questionPitch: 0, music: null, musicLevel: 0, transitionSound: true };
export const DEFAULT_FRAMING: Framing = { zoom: 1, x: 0.5, y: 0.5 };
export const MAX_ZOOM = 2.5;
export const DEFAULT_BROLL_FRAME: BrollFrame = { scale: 1, x: 0.5, y: 0.5, zoom: 1, focusX: 0.5, focusY: 0.5 };

export function withDefaults(
  s: Partial<{ colour: Partial<Colour>; sound: Partial<Sound>; framing: Partial<Framing> }> | null | undefined,
): EditSettings {
  return { colour: { ...DEFAULT_COLOUR, ...s?.colour }, sound: { ...DEFAULT_SOUND, ...s?.sound }, framing: { ...DEFAULT_FRAMING, ...s?.framing } };
}


/**
 * Fills a W×H frame with the recording, `zoom` times over, cropped at the framing's position. Used by the
 * render and by the preview frame, so the preview shows exactly what the film will.
 */
export function framingChain(f: Framing, W: number, H: number): string {
  const c = framingCrop(f, W, H);
  return `crop=w='${c.w}':h='${c.h}':x='${c.x}':y='${c.y}',scale=${W}:${H}:flags=bicubic`;
}

/** The framing with more done to the picture before it is scaled to the film (a zoom, zooms.ts). */
export function framingChainWith(f: Framing, W: number, H: number, filters: string): string {
  const c = framingCrop(f, W, H);
  return `crop=w='${c.w}':h='${c.h}':x='${c.x}':y='${c.y}',${filters},scale=${W}:${H}:flags=bicubic`;
}

/**
 * The same framing done on the Intel graphics chip (Quick Sync): crop and scale in one step on frames decoded there,
 * then handed back to the processor for the rest of the film. Same crop expressions, so the same picture.
 */
export function framingChainQsv(f: Framing, W: number, H: number): string {
  const c = framingCrop(f, W, H);
  // In vpp_qsv, ow/oh are the scaled output size, not the crop's: spell the crop size out.
  const cx = c.x.replace("ow", `(${c.w})`);
  const cy = c.y.replace("oh", `(${c.h})`);
  return `vpp_qsv=cw='${c.w}':ch='${c.h}':cx='${cx}':cy='${cy}':w=${W}:h=${H}:format=nv12,hwdownload,format=nv12`;
}

/**
 * The part of the recording the film shows (the film's shape, 1/zoom of the side that fills), cut out first and then
 * scaled to the film: the same picture as scaling the whole recording and cropping, with far less scaling work on a
 * 4K recording. FFmpeg expressions in the input's size (iw, ih) and the crop's (ow, oh).
 */
function framingCrop(f: Framing, W: number, H: number) {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, Number.isFinite(f.zoom) ? f.zoom : 1));
  const pos = (v: number) => n(Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.5)));
  return {
    w: `trunc(min(iw/${n(zoom)},${W}*ih/(${H}*${n(zoom)}))/2)*2`,
    h: `trunc(min(ih/${n(zoom)},${H}*iw/(${W}*${n(zoom)}))/2)*2`,
    // On even pixels: the graphics chip cannot start a crop on an odd one, and both paths must show the same picture.
    x: `trunc((iw-ow)*${pos(f.x)}/2)*2`,
    y: `trunc((ih-oh)*${pos(f.y)}/2)*2`,
  };
}

const clamp = (v: number, lo = -1, hi = 1) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : 0));
const n = (v: number) => (Math.round(v * 10000) / 10000).toString();

/**
 * The whole grade as one lutyuv pass (8-bit YUV):
 * exposure scales luma (±1 stop), contrast pivots luma round mid-grey, saturation scales chroma,
 * temperature pushes chroma towards orange (warm) or blue (cool).
 */
/**
 * Skin smoothing: a bilateral filter on brightness only, so skin texture softens while edges (eyes, hair, the
 * outline of the coat) stay sharp and colours are untouched. Empty when smoothing is off. `scale`: picture size
 * relative to the film (the half-size preview passes 0.5, so it looks the same as the film).
 */
export function smoothChain(c: Colour, scale = 1): string | null {
  const s = Math.min(1, Math.max(0, Number.isFinite(c.smooth) ? c.smooth : 0));
  if (s < 0.01) return null;
  return `bilateral=sigmaS=${n((1 + 5 * s) * scale)}:sigmaR=${n(0.02 + 0.08 * s)}:planes=1`;
}

/** Shadows are deepened below this brightness (under the darkest skin in the channel's films, 113). */
export const BLACKS_PIVOT = 112;

/** A brightness after the Blacks curve, as `lutyuv` computes it. */
export const deepen = (y: number, b: number) => (y > 16 && y < BLACKS_PIVOT ? y - (b * (BLACKS_PIVOT - y) * (y - 16)) / (BLACKS_PIVOT - 16) : y);

export function lutyuv(colour: Colour): string | null {
  const c = effectiveColour(colour);
  const e = clamp(c.exposure), k = clamp(c.contrast), s = clamp(c.saturation), t = clamp(c.temperature), b = clamp(c.blacks, 0, 1);
  if (!e && !k && !s && !t && !b) return null;
  const gain = Math.pow(2, e);
  const contrast = 1 + k * 0.5;
  const sat = 1 + s;
  const shift = t * 12;
  const linear = `((val*${n(gain)}-128)*${n(contrast)}+128)`;
  // Blacks: between black (16) and BLACKS_PIVOT a tone comes down by b·(P − y)(y − 16)/(P − 16) (see `deepen`).
  const P = BLACKS_PIVOT;
  const y = b ? `clip(${linear}-${n(b)}*max(0,${P}-${linear})*max(0,${linear}-16)/${P - 16},16,235)` : `clip(${linear},16,235)`;
  const u = `clip((val-128)*${n(sat)}+128-${n(shift)},16,240)`;
  const v = `clip((val-128)*${n(sat)}+128+${n(shift)},16,240)`;
  return `lutyuv=y='${y}':u='${u}':v='${v}'`;
}

/** A b-roll's times set by hand (raw seconds, at least 0.3 s long), or null for the planned times. */
export function readBrollAt(v: unknown): { from: number; to: number } | null {
  const a = v as { from?: unknown; to?: unknown } | null;
  if (!a || typeof a.from !== "number" || typeof a.to !== "number" || !Number.isFinite(a.from) || !Number.isFinite(a.to)) return null;
  const from = Math.max(0, Math.round(a.from * 100) / 100);
  const to = Math.round(a.to * 100) / 100;
  return to - from >= 0.3 ? { from, to } : null;
}
