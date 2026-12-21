import type JSZip from "jszip";
import { decode } from "./read-html";
import { CLIP_TIME } from "./parse";
import { DASH, TIME } from "./time";
import type { DocContent, DocLine, Run } from "./types";

/** A workbook (a Google Sheets export, or an Excel file)? A Word document is a zip too. */
export const isWorkbook = (zip: JSZip) => !!zip.file("xl/workbook.xml");

const attr = (s: string, name: string) => {
  const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(s);
  return m ? decode(m[1]) : null;
};
const isBold = (xml: string) => /<b(?:\s+val="(?:1|true)")?\s*\/>/.test(xml);

/** The runs of a shared or inline string; a run without its own style takes the cell's. */
function richText(xml: string): { text: string; bold: boolean | null }[] {
  const t = (s: string) => [...s.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => decode(m[1] ?? "")).join("");
  const body = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  const runs = [...body.matchAll(/<r>([\s\S]*?)<\/r>/g)].map((m) => ({ text: t(m[1]), bold: /<rPr>/.test(m[1]) ? isBold(m[1]) : null }));
  return runs.length ? runs : [{ text: t(body), bold: null }];
}

/** Excel's own date and time formats, by number. */
const BUILT_IN: Record<number, string> = { 14: "d/m/yy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm", 19: "h:mm:ss", 20: "h:mm", 21: "h:mm:ss", 22: "d/m/yy", 45: "mm:ss", 46: "[h]:mm:ss", 47: "mm:ss" };

/**
 * A number as the sheet shows it. A time typed alone ("0:05") is turned by the sheet into a time of day, kept as a part
 * of a day: it is written back as it was typed.
 */
export function shownNumber(v: number, format: string): string {
  const f = format.replace(/"[^"]*"|\\./g, "").toLowerCase();
  const two = (n: number) => String(n).padStart(2, "0");
  if (/[yd]/.test(f.replace(/\[(?![hms]+\])[^\]]*\]/g, ""))) {
    const d = new Date(Math.round((v - 25569) * 86400000));
    return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
  }
  if (!/[hs]/.test(f.replace(/\[(?![hms]+\])[^\]]*\]/g, "")) || !/:/.test(f)) return String(v);
  const s = Math.round(v * 86400);
  if (!f.includes("h")) return `${Math.floor(s / 60)}:${two(s % 60)}`;
  const hm = `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}`;
  return f.includes("s") ? `${hm}:${two(s % 60)}` : hm;
}

/** A cell's lines, each one cell of the document (as the paragraphs of a table cell in Word are). */
function splitLines(runs: Run[]): Run[][] {
  const out: Run[][] = [[]];
  for (const r of runs)
    for (const [i, text] of r.text.split(/\r?\n/).entries()) {
      if (i) out.push([]);
      if (text) out.at(-1)!.push({ ...r, text });
    }
  return out.filter((c) => c.some((r) => r.text.trim()));
}

/** The heading of a column of row numbers: never the document's title. */
const NUMBER_HEADING = /^(?:#|no\.?|(?:s|sr|sl|serial)\.?\s*(?:no|number|#)\.?)$/i;
const textOf = (cell: Run[]) => cell.map((r) => r.text).join("").trim();
const STARTS_WITH_TIME = new RegExp(String.raw`^[\[(]?\s*${TIME}(?:${DASH}${TIME})?\s*[\])]?\.?(?:\s|$)`);

/** The row's time first, whatever column it is in (the text belongs to it); row numbers before it are dropped. */
function timeFirst(cells: Run[][]): Run[][] {
  const at = cells.findIndex((c) => STARTS_WITH_TIME.test(textOf(c).replace(CLIP_TIME, "")));
  if (at <= 0) return cells;
  return [cells[at], ...cells.slice(0, at).filter((c) => !/^\d+[.)]?$/.test(textOf(c))), ...cells.slice(at + 1)];
}

/**
 * Reads one tab of a workbook: a row is one line, its cells the line's cells; bold words and links are kept. `matching`:
 * the wanted tab's text, when the workbook has several; else the first visible tab with anything on it.
 */
export async function readXlsx(zip: JSZip, matching?: () => Promise<string | null>): Promise<DocContent> {
  const read = async (name: string) => (await zip.file(name)?.async("string")) ?? "";
  const rels = async (name: string) => {
    const out = new Map<string, string>();
    for (const m of (await read(name)).matchAll(/<Relationship\b([^>]*)>/g)) out.set(attr(m[1], "Id") ?? "", attr(m[1], "Target") ?? "");
    return out;
  };
  const strings = [...(await read("xl/sharedStrings.xml")).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => richText(m[1]));
  const styles = await read("xl/styles.xml");
  const formats = new Map([...styles.matchAll(/<numFmt\b([^>]*)>/g)].map((m) => [Number(attr(m[1], "numFmtId")), attr(m[1], "formatCode") ?? ""]));
  const fonts = [...(/<fonts\b[^>]*>([\s\S]*?)<\/fonts>/.exec(styles)?.[1] ?? "").matchAll(/<font\s*\/>|<font>([\s\S]*?)<\/font>/g)].map((m) => isBold(m[1] ?? ""));
  const looks = [...(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? "").matchAll(/<xf\b([^>]*)>/g)].map((m) => {
    const id = Number(attr(m[1], "numFmtId") ?? 0);
    return { bold: fonts[Number(attr(m[1], "fontId") ?? 0)] ?? false, format: formats.get(id) ?? BUILT_IN[id] ?? "" };
  });

  const book = await rels("xl/_rels/workbook.xml.rels");
  const files = [...(await read("xl/workbook.xml")).matchAll(/<sheet\b([^>]*)>/g)]
    .filter((m) => !/hidden/i.test(attr(m[1], "state") ?? ""))
    .map((m) => (book.get(attr(m[1], "r:id") ?? "") ?? "").replace(/^\/?(?:xl\/)?/, "xl/"));

  const tab = async (file: string): Promise<DocContent> => {
    const xml = await read(file);
    const targets = await rels(file.replace(/([^/]+)$/, "_rels/$1.rels"));
    const linked = new Map<string, string>();
    for (const m of xml.matchAll(/<hyperlink\b([^>]*)>/g)) {
      const url = targets.get(attr(m[1], "r:id") ?? "");
      if (url) linked.set((attr(m[1], "ref") ?? "").split(":")[0], url);
    }
    const lines: DocLine[] = [];
    const links: DocContent["links"] = [];
    for (const row of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const cells: Run[][] = [];
      for (const c of (row[1] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const body = c[2] ?? "";
        const look = looks[Number(attr(c[1], "s") ?? 0)] ?? { bold: false, format: "" };
        const type = attr(c[1], "t") ?? "n";
        const v = decode(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "");
        let rich: ReturnType<typeof richText> = [];
        if (type === "s") rich = strings[Number(v)] ?? [];
        else if (type === "inlineStr") rich = richText(body);
        else if (type === "str") rich = [{ text: v, bold: null }];
        else if (type === "n" && v !== "") rich = [{ text: shownNumber(Number(v), look.format), bold: null }];
        const runs = rich.map((r) => ({ text: r.text, bold: r.bold ?? look.bold }));
        const text = runs.map((r) => r.text).join("").replace(/\s+/g, " ").trim();
        const formula = /^HYPERLINK\(\s*"([^"]+)"/i.exec(decode(/<f\b[^>]*>([\s\S]*?)<\/f>/.exec(body)?.[1] ?? ""))?.[1];
        const url = linked.get(attr(c[1], "r") ?? "") ?? formula;
        if (url && /^https?:/i.test(url)) {
          // The parser leaves out text that is only a link's label; "Slide 2" linked to its picture is still the slide.
          links.push({ label: /^(?:slide|b[\s-]?roll)s?\b.*\d/i.test(text) ? `B-roll: ${text}` : text || url, url });
        }
        if (!NUMBER_HEADING.test(text)) cells.push(...splitLines(runs));
      }
      if (cells.length) lines.push({ cells: timeFirst(cells) });
    }
    return { lines, links };
  };

  const tabs = (await Promise.all(files.map(tab))).filter((t) => t.lines.length);
  const wanted = tabs.length > 1 ? await matching?.() : null;
  if (wanted) {
    const squash = (s: string) => s.replace(/""/g, '"').replace(/\s+/g, "");
    const all = squash(wanted);
    // How much of the wanted tab's text each tab holds, less what it has that the wanted tab does not.
    const score = (t: DocContent) =>
      t.lines.flatMap((l) => l.cells).reduce((n, c) => {
        const s = squash(textOf(c));
        return n + (all.includes(s) ? s.length : -s.length);
      }, 0);
    tabs.sort((a, b) => score(b) - score(a));
  }
  return tabs[0] ?? { lines: [], links: [] };
}
