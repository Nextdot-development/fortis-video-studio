import { listDoctors, readDoctor, saveDoctors, sortDoctors } from "@/lib/brand/doctors";

type Ctx = RouteContext<"/api/brand/doctors/[id]">;

/** Changes a doctor's name, designation or hospital. */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const doctors = await listDoctors();
  if (!doctors.some((d) => d.id === id)) return Response.json({ error: "That doctor is no longer in the list." }, { status: 404 });
  const d = readDoctor(await req.json().catch(() => null));
  if (!d) return Response.json({ error: "Give the doctor's name." }, { status: 400 });
  await saveDoctors(doctors.map((x) => (x.id === id ? { id, ...d } : x)));
  return Response.json({ doctors: sortDoctors(await listDoctors()) });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const doctors = await listDoctors();
  await saveDoctors(doctors.filter((d) => d.id !== id));
  return Response.json({ doctors: sortDoctors(await listDoctors()) });
}
