import { NextResponse } from "next/server";
import { runLifecycleReminders } from "@/lib/reminders/send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await runLifecycleReminders(new URL(request.url).searchParams.get("dryRun") === "1"));
  } catch (error) {
    console.error("Lifecycle reminder lookup failed", error);
    return NextResponse.json({ error: "Reminder lookup failed" }, { status: 500 });
  }
}
