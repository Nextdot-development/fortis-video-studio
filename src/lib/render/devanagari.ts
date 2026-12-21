import { readFileSync } from "node:fs";
import * as hb from "harfbuzzjs";
import opentype from "opentype.js";
import { devanagariFontFile } from "./fonts";

/**
 * Hindi and Marathi text as outlines (2026-12-16). Their letters join, stack and change places (क + ् + ष → क्ष, the i of
 * कि before its letter), which needs a text shaper: HarfBuzz (WebAssembly, on this computer). Poppins, the brand's font, has
 * the whole script; a style in another font takes the Poppins of the same weight.
 */
const fonts = new Map<string, { font: hb.Font; upem: number }>();

function shaper(weight: number) {
  const file = devanagariFontFile(weight);
  let f = fonts.get(file);
  if (!f) {
    const data = readFileSync(file);
    const face = new hb.Face(new hb.Blob(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer));
    f = { font: new hb.Font(face), upem: face.upem };
    fonts.set(file, f);
  }
  return f;
}

/** A run of Devanagari set at (x, y): its outline and how far it goes. `weight`: 400 regular … 800 extra bold. */
export function shapeDevanagari(text: string, weight: number, x: number, y: number, size: number): { path: opentype.Path; advance: number } {
  const { font, upem } = shaper(weight);
  const k = size / upem;
  const buffer = new hb.Buffer();
  buffer.addText(text);
  buffer.guessSegmentProperties();
  hb.shape(font, buffer);
  const path = new opentype.Path();
  const positions = buffer.getGlyphPositions();
  let cx = x;
  buffer.getGlyphInfos().forEach((g, i) => {
    const p = positions[i];
    const ox = cx + p.xOffset * k, oy = y - p.yOffset * k;
    for (const { type, values: v } of font.glyphToJson(g.codepoint)) {
      const X = (n: number) => ox + v[n] * k;
      const Y = (n: number) => oy - v[n] * k;
      if (type === "M") path.moveTo(X(0), Y(1));
      else if (type === "L") path.lineTo(X(0), Y(1));
      else if (type === "Q") path.quadraticCurveTo(X(0), Y(1), X(2), Y(3));
      else if (type === "C") path.curveTo(X(0), Y(1), X(2), Y(3), X(4), Y(5));
      else if (type === "Z") path.close();
    }
    cx += p.xAdvance * k;
  });
  return { path, advance: cx - x };
}
