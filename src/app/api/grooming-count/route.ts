import { getGroomedDogCount } from "@/lib/server/groomed-dog-count";

export const dynamic = "force-dynamic";

export async function GET() {
  const summary = await getGroomedDogCount();
  return Response.json(summary, {
    status: summary ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
