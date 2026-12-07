import { brandInfo } from "@/lib/brand/info";

export async function GET() {
  try {
    return Response.json(await brandInfo());
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 503 });
  }
}
