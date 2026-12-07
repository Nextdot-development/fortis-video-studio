import type { DocContent, Run } from "./types";

/** Pasted text: one line per line, tabs split table cells, **double stars** mark bold. */
export function readText(text: string): DocContent {
  const links: DocContent["links"] = [];
  const lines = text.split(/\r?\n/).map((line) => ({
    cells: line
      .split("\t")
      .map((cell): Run[] => cell.split("**").map((part, i) => ({ text: part, bold: i % 2 === 1 })).filter((r) => r.text))
      .filter((cell) => cell.some((r) => r.text.trim())),
  }));
  for (const m of text.matchAll(/https?:\/\/[^\s)]+/g)) links.push({ label: m[0], url: m[0] });
  return { lines: lines.filter((l) => l.cells.length), links };
}
