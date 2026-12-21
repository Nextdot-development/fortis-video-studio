import { refreshHospitals } from "@/lib/brand/hospitals-store";
import { deleteHospital, updateHospital } from "@/lib/brand/manage";

type Ctx = RouteContext<"/api/brand/hospitals/[id]">;

/** Renames a hospital, or changes the words that find it in a planning document. */
export async function PATCH(req: Request, ctx: Ctx) {
  try {
    await updateHospital((await ctx.params).id, (await req.json().catch(() => ({}))) ?? {});
    return Response.json({ hospitals: refreshHospitals() });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 });
  }
}

/** Removes a hospital and its logo and end screens (not while an edit uses it). */
export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    await deleteHospital((await ctx.params).id);
    return Response.json({ hospitals: refreshHospitals() });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 409 });
  }
}
