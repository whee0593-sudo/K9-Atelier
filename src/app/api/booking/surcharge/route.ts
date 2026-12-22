import { NextResponse } from "next/server";
import { readActiveSurchargeRate } from "@/lib/charges/surcharge-settings";
export const dynamic = "force-dynamic";
export async function GET() {
  return NextResponse.json({ rateBasisPoints: await readActiveSurchargeRate() }, { headers: { "Cache-Control": "no-store" } });
}
