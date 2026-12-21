import { refreshHospitals } from "@/lib/brand/hospitals-store";
import { googleDownloadUrl, googleSheet, sheetUrl } from "./google";
import { parsePlan } from "./parse";
import { readHtml } from "./read-html";
import { readPdf } from "./read-pdf";
import { readText } from "./read-text";
import { isWorkbook, readXlsx } from "./read-xlsx";
import type { DocContent, Plan } from "./types";

export type PlanSource = { file: Uint8Array; name?: string } | { text: string } | { url: string };

export class PlanReadError extends Error {}

const isPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b; // PK (DOCX, XLSX)

/** `tabText`: the text of the tab a Google Sheets link points to, for a workbook with several. */
async function readFile(file: Uint8Array, name = "", tabText?: () => Promise<string | null>): Promise<DocContent> {
  if (isPdf(file)) return readPdf(file);
  if (isZip(file)) {
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(file);
    if (isWorkbook(zip)) return readXlsx(zip, tabText);
    const mammoth = await import("mammoth");
    const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(file) });
    return readHtml(value);
  }
  if (/\.(txt|md)$/i.test(name) || !file.includes(0)) {
    const text = new TextDecoder().decode(file);
    return /<html|<table|<p[ >]/i.test(text) ? readHtml(text) : readText(text);
  }
  throw new PlanReadError("Unsupported file: use PDF, Word (.docx), Excel (.xlsx) or plain text.");
}

export async function readDocument(source: PlanSource): Promise<DocContent> {
  if ("text" in source) return readText(source.text);
  if ("file" in source) return readFile(source.file, source.name);
  const url = googleDownloadUrl(source.url);
  if (!url) throw new PlanReadError("Not a Google Docs, Google Sheets or Google Drive link.");
  const res = await fetch(url, { redirect: "follow" });
  const body = new Uint8Array(await res.arrayBuffer());
  if (!res.ok || /^\s*<!doctype html/i.test(new TextDecoder().decode(body.slice(0, 200)))) {
    throw new PlanReadError("Could not download the document. Share it as “Anyone with the link can view”.");
  }
  const sheet = googleSheet(source.url);
  return readFile(body, "", async () => {
    if (!sheet?.gid) return null;
    const csv = await fetch(sheetUrl(sheet, "csv")).catch(() => null);
    return csv?.ok ? csv.text() : null;
  });
}

export async function readPlan(source: PlanSource): Promise<Plan> {
  // Hospitals added on the Brand page are found in the document too.
  refreshHospitals();
  return parsePlan(await readDocument(source));
}

export { parsePlan } from "./parse";
export * from "./types";
