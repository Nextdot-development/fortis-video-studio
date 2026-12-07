import { PlanReadError, readPlan, type PlanSource } from "@/lib/plan";

/** Reads a planning document: multipart `file`, or JSON `{ text }` / `{ url }`. */
export async function POST(req: Request) {
  let source: PlanSource;
  let label: string;
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) return Response.json({ error: "No file" }, { status: 400 });
    source = { file: new Uint8Array(await file.arrayBuffer()), name: file.name };
    label = file.name;
  } else {
    const body = (await req.json().catch(() => ({}))) as { text?: string; url?: string };
    if (body.url) [source, label] = [{ url: body.url }, body.url];
    else if (body.text?.trim()) [source, label] = [{ text: body.text }, "Pasted text"];
    else return Response.json({ error: "Give a file, text or a Google Docs link." }, { status: 400 });
  }
  try {
    return Response.json({ plan: await readPlan(source), source: label });
  } catch (err) {
    const message = err instanceof PlanReadError ? err.message : "Could not read this document.";
    return Response.json({ error: message }, { status: 422 });
  }
}
