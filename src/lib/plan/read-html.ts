import type { DocContent, DocLine, Run } from "./types";

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", middot: "·",
};

export function decode(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === "#") return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}

/**
 * Reads the simple HTML that mammoth (DOCX) and Google Docs produce: paragraphs, tables, lists,
 * bold and links. Each table row is one line; each paragraph inside a cell is one cell.
 */
export function readHtml(html: string): DocContent {
  const lines: DocLine[] = [];
  const links: DocContent["links"] = [];
  let row: Run[][] | null = null;
  let cell: Run[] = [];
  let bold = 0;
  let link: { url: string; text: string } | null = null;

  const flushCell = () => {
    if (cell.some((r) => r.text.trim())) (row ?? (lines.push({ cells: [] }), lines.at(-1)!.cells)).push(cell);
    cell = [];
  };

  const re = /<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi;
  for (let m: RegExpExecArray | null; (m = re.exec(html)); ) {
    if (m[4] !== undefined) {
      const text = decode(m[4]);
      cell.push({ text, bold: bold > 0 });
      if (link) link.text += text;
      continue;
    }
    const [closing, tag, attrs] = [m[1] === "/", m[2].toLowerCase(), m[3]];
    if (tag === "strong" || tag === "b") bold += closing ? -1 : 1;
    else if (tag === "a") {
      if (!closing) link = { url: decode(/href="([^"]*)"/i.exec(attrs)?.[1] ?? ""), text: "" };
      else if (link) {
        if (link.url && !link.url.startsWith("#")) links.push({ label: link.text.trim() || link.url, url: link.url });
        link = null;
      }
    } else if (tag === "tr") {
      if (closing) {
        flushCell();
        if (row?.length) lines.push({ cells: row });
        row = null;
      } else row = [];
    } else if (tag === "li" && !closing) cell.push({ text: "• ", bold: false });
    else if (/^(p|h[1-6]|li|td|th|br|div)$/.test(tag) && (closing || tag === "br")) flushCell();
  }
  flushCell();
  return { lines: lines.filter((l) => l.cells.length), links };
}
