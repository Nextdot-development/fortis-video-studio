import { readFile } from "node:fs/promises";
import { getDocumentProxy } from "unpdf";
const pdf = await getDocumentProxy(new Uint8Array(await readFile(process.argv[2])), { fontExtraProperties: true });
const page = await pdf.getPage(1);
await page.getOperatorList();
const tc = await page.getTextContent();
for (const n of new Set(tc.items.map((i) => i.fontName))) {
  const f = page.commonObjs.get(n);
  console.log(n, { name: f.name, bold: f.bold, black: f.black, fallback: f.fallbackName, loaded: f.loadedName, css: f.cssFontInfo, sys: f.systemFontInfo }, "styles:", tc.styles[n]);
}
