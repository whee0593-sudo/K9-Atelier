import { createHash, createHmac, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { clientIp, consumeRateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const cookieName = "__Host-k9-booking-draft";
const maxBytes = 48 * 1024;
const draftKeys = new Set(["dog", "selectedDog", "pendingDogs", "dogs", "service", "serviceConfirmed",
  "careConfirmed", "addOns", "options", "goals", "address", "schedule", "owner", "referralCode"]);
const forbiddenKey = /password|secret|cardnumber|verificationcode|cvc|cvv|paymentmethod|fingerprint/i;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin ||
      request.headers.get("sec-fetch-site") === "cross-site" ||
      !request.headers.get("content-type")?.startsWith("application/json")) {
    return json({ error: "Invalid request." }, 403);
  }
  const reader = request.body?.getReader();
  if (!reader) return json({ error: "Invalid request." }, 400);
  let size = 0;
  let raw = "";
  const decoder = new TextDecoder();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return json({ error: "Draft is too large." }, 413);
    }
    raw += decoder.decode(value, { stream: true });
  }
  let body: { fields?: Record<string, unknown>; completed?: true; bindAccount?: true; revision?: number };
  try {
    body = JSON.parse(raw + decoder.decode(), (key, value) => {
      if (forbiddenKey.test(key)) throw new Error("Sensitive field");
      return value;
    });
    if (!body || Array.isArray(body) || typeof body !== "object" ||
        (body.fields !== undefined && (!body.fields || Array.isArray(body.fields) ||
          typeof body.fields !== "object" || Object.keys(body.fields).some(key => !draftKeys.has(key))))) {
      return json({ error: "Invalid draft." }, 400);
    }
  } catch {
    return json({ error: "Invalid draft." }, 400);
  }

  try {
    const admin = createAdminClient();
    const auth = await createClient();
    const { data: { user } } = await auth.auth.getUser();
    const customerId = user?.email_confirmed_at ? user.id : null;
    const cookie = request.cookies.get(cookieName)?.value;
    const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
    const now = new Date().toISOString();

    if (cookie && /^[a-f0-9]{64}$/.test(cookie)) {
      const hash = tokenHash(cookie);
      const { data: existing, error } = await admin.from("booking_drafts")
        .select("fields,customer_id,completed_at,revision").eq("token_hash", hash).gt("expires_at", now).maybeSingle();
      if (error) throw error;
      if (existing && !existing.completed_at && (!existing.customer_id || existing.customer_id === customerId)) {
        if (!body.fields && body.completed !== true) {
          return json({ fields: existing.fields, revision: existing.revision });
        }
        if (body.revision !== existing.revision) return json({ error: "This draft changed in another tab." }, 409);
        const owner = body.fields?.owner as { email?: unknown } | null | undefined;
        const matchingEmail = typeof owner?.email === "string" &&
          owner.email.trim().toLowerCase() === user?.email?.toLowerCase();
        let update = admin.from("booking_drafts").update({
          ...(body.fields ? { fields: body.fields } : {}),
          ...(body.completed === true ? { completed_at: now } : {}),
          customer_id: existing.customer_id ?? (body.bindAccount === true && matchingEmail ? customerId : null),
          updated_at: now,
          revision: existing.revision + 1,
        }).eq("token_hash", hash).eq("revision", existing.revision).gt("expires_at", now).is("completed_at", null);
        update = existing.customer_id ? update.eq("customer_id", existing.customer_id) : update.is("customer_id", null);
        const { data, error: saveError } = await update.select("revision").maybeSingle();
        if (saveError) throw saveError;
        if (!data) return json({ error: "Please reopen the booking form." }, 409);
        return json({ revision: data.revision });
      }
    }
    if (body.completed === true) return json({});
    if (body.fields) return json({ error: "Please reopen the booking form." }, 409);

    if (!consumeRateLimit({ key: `booking-draft:${clientIp(request)}`, limit: 30, windowMs: 3600000 }).ok) {
      return json({ error: "Please try again later." }, 429);
    }
    const token = randomBytes(32).toString("hex");
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret) throw new Error("Missing booking draft configuration");
    const originHash = createHmac("sha256", secret).update(clientIp(request)).digest("hex");
    const { data, error } = await admin.rpc("open_booking_draft", {
      p_token_hash: tokenHash(token), p_origin_hash: originHash, p_customer_id: customerId,
    });
    if (error) throw error;
    if (data !== true) return json({ error: "Please try again later." }, 429);
    const response = json({ fields: {}, revision: 0 });
    response.cookies.set(cookieName, token, { httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: 2592000 });
    return response;
  } catch {
    return json({ error: "Booking draft could not be saved." }, 503);
  }
}
