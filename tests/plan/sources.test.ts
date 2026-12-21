import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { readPlan } from "@/lib/plan";
import { driveId, googleDownloadUrl, googleSheet } from "@/lib/plan/google";
import { readHtml } from "@/lib/plan/read-html";
import { readXlsx, shownNumber } from "@/lib/plan/read-xlsx";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const p = (...runs: [string, boolean?][]) =>
  `<w:p>${runs.map(([t, b]) => `<w:r>${b ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${t}</w:t></w:r>`).join("")}</w:p>`;
const cell = (x: string) => `<w:tc>${x}</w:tc>`;

async function docx(body: string): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file("word/_rels/document.xml.rels", `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://drive.google.com/file/d/RAW123/view" TargetMode="External"/></Relationships>`);
  zip.file("word/document.xml", `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`);
  return zip.generateAsync({ type: "uint8array" });
}

describe("DOCX", () => {
  it("reads a planning table with bold and a Raw File link", async () => {
    const body =
      `<w:p><w:hyperlink r:id="rId5"><w:r><w:t>Raw File</w:t></w:r></w:hyperlink></w:p>` +
      `<w:tbl>` +
      `<w:tr>${cell(p(["0:04 – 0:05"]))}${cell(p(["What Is "], ["White Coat", true], [" Hypertension?"]))}${cell(p([""]))}</w:tr>` +
      `<w:tr>${cell(p(["0:06 – 0:08"]))}${cell(p(["Cut This part"]))}${cell(p([""]))}</w:tr>` +
      `<w:tr>${cell(p(["0:09 – 0:12"]))}${cell(p(["Blood Pressure Reading"]))}${cell(p(["Slide 1"]))}</w:tr>` +
      `</w:tbl>` +
      p(["Dr Vivek Mahajan"]) + p(["Consultant - Interventional Cardiology"]) + p(["Reg. No. - 2004031683"]) + p(["Fortis Hospital, Kalyan"]);
    const plan = await readPlan({ file: await docx(body), name: "plan.docx" });
    expect(plan.blocks.map((b) => [b.from, b.to, b.text, b.keywords, b.slides.map((s) => s.number)])).toEqual([
      [4, 5, "What Is White Coat Hypertension?", ["White Coat"], []],
      [9, 12, "Blood Pressure Reading", [], [1]],
    ]);
    expect(plan.cuts).toEqual([{ from: 6, to: 8 }]);
    expect(plan.speaker).toEqual({
      name: "Dr Vivek Mahajan",
      designation: "Consultant - Interventional Cardiology",
      regNo: "2004031683",
      organisation: "Fortis Hospital, Kalyan",
    });
    expect(plan.links).toEqual([{ label: "Raw File", url: "https://drive.google.com/file/d/RAW123/view", kind: "raw" }]);
    expect(plan.problems).toEqual([]);
  });
});

describe("HTML (Google Docs export)", () => {
  it("reads paragraphs, lists, entities and links", () => {
    const doc = readHtml('<p>0:01 &ndash; 0:05</p><p>Heading &amp; more</p><ul><li>One</li></ul><p><a href="https://x.y/z">B-roll</a></p>');
    expect(doc.lines.map((l) => l.cells.map((c) => c.map((r) => r.text).join("")))).toEqual([
      ["0:01 – 0:05"],
      ["Heading & more"],
      ["• One"],
      ["B-roll"],
    ]);
    expect(doc.links).toEqual([{ label: "B-roll", url: "https://x.y/z" }]);
  });
});

/** A workbook as Google Sheets exports it. Style 1 is bold, style 2 a time of day. */
function xlsx(sheets: { rows: string; links?: [string, string][]; hidden?: boolean }[], strings: string[] = []) {
  const zip = new JSZip();
  zip.file("xl/workbook.xml", `<workbook><sheets>${sheets.map((s, i) => `<sheet state="${s.hidden ? "hidden" : "visible"}" name="T${i}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`);
  zip.file("xl/_rels/workbook.xml.rels", `<Relationships>${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`);
  zip.file("xl/sharedStrings.xml", `<sst>${strings.map((s) => `<si>${s}</si>`).join("")}</sst>`);
  zip.file("xl/styles.xml", `<styleSheet><fonts count="2"><font/><font><b/></font></fonts><cellXfs><xf fontId="0" numFmtId="0"/><xf fontId="1" numFmtId="0"><alignment/></xf><xf fontId="0" numFmtId="20"/></cellXfs></styleSheet>`);
  sheets.forEach((s, i) => {
    zip.file(`xl/worksheets/sheet${i + 1}.xml`, `<worksheet><cols><col min="1"/></cols><sheetData>${s.rows}</sheetData><hyperlinks>${(s.links ?? []).map(([ref], k) => `<hyperlink r:id="rId${k + 1}" ref="${ref}"/>`).join("")}</hyperlinks></worksheet>`);
    zip.file(`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, `<Relationships>${(s.links ?? []).map(([, url], k) => `<Relationship Id="rId${k + 1}" Target="${url}" TargetMode="External"/>`).join("")}</Relationships>`);
  });
  return zip;
}
const s = (ref: string, text: string, style = 0) => `<c r="${ref}" s="${style}" t="inlineStr"><is><t>${text}</t></is></c>`;

describe("Google Sheets and Excel", () => {
  it("reads a planning sheet: bold words, links, slides, cuts, times in any column and the doctor", async () => {
    const zip = xlsx(
      [
        {
          rows:
            `<row r="1">${s("A1", "Sr No", 1)}${s("B1", "Timestamp", 1)}${s("C1", "OST", 1)}${s("D1", "B-roll", 1)}${s("E1", "Raw file")}</row>` +
            `<row r="2"><c r="A2"><v>1</v></c>${s("B2", "0:04 – 0:05")}<c r="C2" t="s"><v>0</v></c><c r="D2" s="1"/></row>` +
            `<row r="3"><c r="A3"><v>2</v></c>${s("B3", "0:06 - 0:08")}${s("C3", "Cut this part")}</row>` +
            `<row r="4"><c r="A4"><v>3</v></c><c r="B4" s="2"><v>0.00625</v></c>${s("C4", "Salt &amp; Pressure")}${s("D4", "Slide 1")}</row>` +
            `<row r="5"/><row r="6">${s("A6", "Dr Vivek Mahajan\nConsultant - Cardiology\nFortis Hospital, Kalyan")}</row>`,
          links: [["E1", "https://drive.google.com/file/d/RAW/view"], ["D4", "https://drive.google.com/file/d/PIC/view"]],
        },
      ],
      [`<r><t xml:space="preserve">What Is </t></r><r><rPr><b/></rPr><t>White Coat</t></r><r><rPr><sz val="10"/></rPr><t xml:space="preserve"> Hypertension?</t></r>`],
    );
    const plan = await readPlan({ file: await zip.generateAsync({ type: "uint8array" }), name: "plan.xlsx" });
    expect(plan.blocks.map((b) => [b.from, b.to, b.text, b.keywords, b.slides.map((x) => x.number)])).toEqual([
      [4, 5, "What Is White Coat Hypertension?", ["White Coat"], []],
      [9, null, "Salt & Pressure", [], [1]],
    ]);
    expect(plan.title).toBeNull();
    expect(plan.cuts).toEqual([{ from: 6, to: 8 }]);
    expect(plan.speaker).toMatchObject({ name: "Dr Vivek Mahajan", designation: "Consultant - Cardiology", organisation: "Fortis Hospital, Kalyan" });
    expect(plan.links.map((l) => [l.kind, l.url])).toEqual([["raw", "https://drive.google.com/file/d/RAW/view"], ["broll", "https://drive.google.com/file/d/PIC/view"]]);
    expect(plan.problems).toEqual([]);
  });

  it("reads the tab the link points to, else the first one shown", async () => {
    const zip = xlsx([
      { rows: `<row r="1">${s("A1", "Hidden")}</row>`, hidden: true },
      { rows: `<row r="1">${s("A1", "0:01-0:03")}${s("B1", "First video")}</row>` },
      { rows: `<row r="1">${s("A1", "0:01-0:03")}${s("B1", "Second video")}</row>` },
    ]);
    const text = async (wanted: string | null) => (await readXlsx(zip, async () => wanted)).lines[0].cells[1][0].text;
    expect(await text(null)).toBe("First video");
    expect(await text("0:01-0:03,Second video")).toBe("Second video");
  });

  it("writes times back as they were typed", () => {
    expect(shownNumber(5 / 1440, "h:mm")).toBe("0:05");
    expect(shownNumber(65 / 1440, "h:mm am/pm")).toBe("1:05");
    expect(shownNumber(65 / 86400, "mm:ss")).toBe("1:05");
    expect(shownNumber(12, "")).toBe("12");
    expect(shownNumber(12, "#,##0")).toBe("12");
  });
});

describe("pasted text", () => {
  it("parses directly", async () => {
    const plan = await readPlan({ text: "0:01-0:03\tHello There\nDr A B\nFortis Hospital, Mulund" });
    expect(plan.blocks[0].text).toBe("Hello There");
    expect(plan.hospital).toBe("mulund");
  });
});

describe("Google links", () => {
  it("turns share links into download links", () => {
    expect(googleDownloadUrl("https://docs.google.com/document/d/AbC_1-x/edit?usp=sharing")).toBe(
      "https://docs.google.com/document/d/AbC_1-x/export?format=docx",
    );
    expect(googleDownloadUrl("https://drive.google.com/file/d/F1le/view?usp=drive_link")).toBe(
      "https://drive.google.com/uc?export=download&id=F1le",
    );
    expect(googleDownloadUrl("https://drive.google.com/open?id=Q9")).toBe("https://drive.google.com/uc?export=download&id=Q9");
    expect(googleDownloadUrl("https://example.com/doc")).toBeNull();
  });

  it("turns Google Sheets links into the tab they point to", () => {
    const d = "https://docs.google.com/spreadsheets/d";
    expect(googleDownloadUrl(`${d}/S_1-x/edit?usp=sharing`)).toBe(`${d}/S_1-x/export?format=xlsx`);
    expect(googleDownloadUrl(`${d}/S_1-x/edit?gid=0#gid=42`)).toBe(`${d}/S_1-x/export?format=xlsx&gid=42`);
    expect(googleDownloadUrl("https://docs.google.com/spreadsheets/u/1/d/S1/edit?gid=7")).toBe(`${d}/S1/export?format=xlsx&gid=7`);
    expect(googleDownloadUrl(`${d}/e/2PACX-a/pubhtml?gid=3&single=true`)).toBe(`${d}/e/2PACX-a/pub?output=xlsx&gid=3`);
    expect(googleSheet("https://example.com/spreadsheets/d/S1/edit")).toBeNull();
  });

  it("finds Drive file and folder ids", () => {
    expect(driveId("https://drive.google.com/drive/folders/1GYk-LN?usp=drive_link")).toEqual({ id: "1GYk-LN", folder: true });
    expect(driveId("https://drive.google.com/file/d/17zf/view")).toEqual({ id: "17zf", folder: false });
    expect(driveId("https://canva.link/abc")).toBeNull();
  });

  it("rejects links that are not Google", async () => {
    await expect(readPlan({ url: "https://example.com/x" })).rejects.toThrow("Not a Google Docs, Google Sheets or Google Drive link.");
  });
});
