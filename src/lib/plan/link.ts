import { completeFromDoctors, listDoctors } from "@/lib/brand/doctors";
import { tributeLines } from "@/lib/plan/tribute";
import { parsePlan, readDocument, type PlanSource } from "@/lib/plan";
import type { Plan } from "@/lib/plan/types";

/** A planning document read as New edit reads it: a doctor it names but leaves incomplete is completed from the Doctors list. */
export async function readPlanFrom(source: PlanSource): Promise<Plan & { tribute: ReturnType<typeof tributeLines> }> {
  const doc = await readDocument(source);
  const text = doc.lines.map((l) => l.cells.map((c) => c.map((r) => r.text).join("")).join(" ")).join("\n");
  const plan = completeFromDoctors(parsePlan(doc), text, await listDoctors().catch(() => []));
  return { ...plan, tribute: tributeLines(doc) };
}

export const readPlanLink = (url: string) => readPlanFrom({ url });
