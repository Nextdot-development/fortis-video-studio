import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { readPlan } from "@/lib/plan";
import { driveId, googleDownloadUrl } from "@/lib/plan/google";
import { readHtml } from "@/lib/plan/read-html";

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

  it("finds Drive file and folder ids", () => {
    expect(driveId("https://drive.google.com/drive/folders/1GYk-LN?usp=drive_link")).toEqual({ id: "1GYk-LN", folder: true });
    expect(driveId("https://drive.google.com/file/d/17zf/view")).toEqual({ id: "17zf", folder: false });
    expect(driveId("https://canva.link/abc")).toBeNull();
  });

  it("rejects links that are not Google", async () => {
    await expect(readPlan({ url: "https://example.com/x" })).rejects.toThrow("Not a Google Docs or Google Drive link.");
  });
});
