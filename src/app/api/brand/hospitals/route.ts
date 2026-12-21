import { refreshHospitals } from "@/lib/brand/hospitals-store";
import { addHospital } from "@/lib/brand/manage";

/** The hospitals films are made for (the Brand page changes them). */
export async function GET() {
  return Response.json({ hospitals: refreshHospitals() });
}

/** Adds a hospital (`{ name, short, aliases, logoOnEndScreen }`); its logo and end screens are added next. */
export async function POST(req: Request) {
  try {
    const hospital = await addHospital((await req.json().catch(() => ({}))) ?? {});
    return Response.json({ hospital, hospitals: refreshHospitals() });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 });
  }
}
