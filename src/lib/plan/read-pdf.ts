import { getDocumentProxy } from "unpdf";
import type { DocContent, DocLine, DocLink, Run } from "./types";

type Item = { x: number; y: number; w: number; text: string; bold: boolean };

const BOLD_FONT = /bold|black|heavy|semibold|demi/i;
const SAME_LINE = 2.5;
const CELL_GAP = 6;

export async function readPdf(data: Uint8Array): Promise<DocContent> {
  const pdf = await getDocumentProxy(data, { fontExtraProperties: true });
  const lines: DocLine[] = [];
  const links: DocLink[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    await page.getOperatorList();
    const content = await page.getTextContent();
    const items: Item[] = [];
    for (const it of content.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      let font = "";
      try {
        font = (page.commonObjs.get(it.fontName) as { name?: string })?.name ?? "";
      } catch {}
      items.push({ x: it.transform[4], y: it.transform[5], w: it.width, text: it.str, bold: BOLD_FONT.test(font) });
    }

    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const rows: Item[][] = [];
    for (const it of items) {
      const row = rows.at(-1);
      if (row && Math.abs(row[0].y - it.y) <= SAME_LINE) row.push(it);
      else rows.push([it]);
    }
    for (const row of rows) lines.push(toLine(row.sort((a, b) => a.x - b.x)));

    for (const a of (await page.getAnnotations()) as { subtype?: string; url?: string; rect?: number[] }[]) {
      if (a.subtype !== "Link" || !a.url || !a.rect) continue;
      const [x1, y1, x2, y2] = a.rect;
      const label = items
        .filter((i) => i.x + 1 >= x1 && i.x < x2 && i.y + 1 >= y1 && i.y <= y2)
        .map((i) => i.text)
        .join(" ")
        .trim();
      links.push({ label: label || a.url, url: a.url });
    }
  }
  return { lines: lines.filter((l) => l.cells.length), links };
}

function toLine(row: Item[]): DocLine {
  const cells: Run[][] = [];
  let prevEnd = -Infinity;
  for (const it of row) {
    const gap = it.x - prevEnd;
    if (gap > CELL_GAP || !cells.length) cells.push([]);
    const cell = cells.at(-1)!;
    const last = cell.at(-1);
    const needsSpace = last && gap > 1 && !/\s$/.test(last.text) && !/^[\s.,;:!?)]/.test(it.text);
    cell.push({ text: needsSpace ? ` ${it.text}` : it.text, bold: it.bold });
    prevEnd = it.x + it.w;
  }
  return { cells: cells.filter((c) => c.some((r) => r.text.trim())) };
}
