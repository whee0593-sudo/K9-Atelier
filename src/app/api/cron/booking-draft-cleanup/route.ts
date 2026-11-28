import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { error } = await createAdminClient().from("booking_drafts")
    .delete().is("customer_id", null).lt("expires_at", new Date().toISOString());
  if (error) return NextResponse.json({ error: "Booking drafts could not be cleaned up." }, { status: 503 });
  return NextResponse.json({ cleaned: true });
}
