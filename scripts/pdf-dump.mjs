import { readFile } from "node:fs/promises";
import { getDocumentProxy } from "unpdf";

const pdf = await getDocumentProxy(new Uint8Array(await readFile(process.argv[2])));
for (let p = 1; p <= pdf.numPages; p++) {
  const page = await pdf.getPage(p);
  await page.getOperatorList();
  const tc = await page.getTextContent();
  for (const it of tc.items) {
    if (!("str" in it) || !it.str.trim()) continue;
    let font = it.fontName;
    try { font = page.commonObjs.get(it.fontName)?.name ?? font; } catch {}
    console.log(p, Math.round(it.transform[4]), Math.round(it.transform[5]), font, JSON.stringify(it.str));
  }
}
