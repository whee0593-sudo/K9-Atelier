import { createAdminClient } from "@/lib/supabase/admin";
import { hasSupabaseAdminConfig } from "@/lib/supabase/env";
import { getStaffSession } from "@/lib/staff/auth";
import {
  lookupCustomerByPhone,
  type CustomerByPhone,
} from "@/lib/sms/customer-by-phone";
import {
  buildStaffInboundForwardSms,
  type StaffSmsInboxItem,
} from "@/lib/sms/inbox-copy";
import { normalizePhoneToE164, phonesMatch } from "@/lib/sms/phone";
import { rememberStaffReplyTarget } from "@/lib/sms/staff-reply-target";
import { isCommunicationAccepted } from "@/lib/communications/result";
import { isSmsConfigured, sendSms } from "@/lib/sms/twilio";
import { getStaffVoicePhone } from "@/lib/voice/config";
import { listArchivedCustomerSms } from "@/lib/sms/inbox-archive";

export type { StaffSmsInboxItem };

export function isStaffPhone(from: string) {
  return phonesMatch(from, getStaffVoicePhone());
}

function normalizeMediaUrls(mediaUrls?: string[] | null) {
  return (mediaUrls ?? []).map((url) => url.trim()).filter(Boolean).slice(0, 10);
}

export async function recordCustomerSms(input: {
  direction: "inbound" | "outbound";
  phone: string;
  body: string;
  customer?: CustomerByPhone | null;
  customerId?: string | null;
  customerName?: string | null;
  petNames?: string[] | string | null;
  mediaUrls?: string[] | null;
}) {
  if (!hasSupabaseAdminConfig()) return;
  const mediaUrls = normalizeMediaUrls(input.mediaUrls);
  const body = input.body.trim();
  if (!body && mediaUrls.length === 0) return;

  const petNames = Array.isArray(input.petNames)
    ? input.petNames.filter(Boolean).join(", ")
    : (input.petNames ?? input.customer?.petNames.join(", ") ?? "");

  const admin = createAdminClient();
  const { error } = await admin.from("customer_sms_messages").insert({
    direction: input.direction,
    phone: normalizePhoneToE164(input.phone) ?? input.phone,
    body: body || (mediaUrls.length === 1 ? "Photo" : `${mediaUrls.length} photos`),
    customer_id: input.customer?.customerId ?? input.customerId ?? null,
    customer_name: input.customer?.name ?? input.customerName ?? null,
    pet_names: petNames || null,
    media_urls: mediaUrls,
  });

  if (error) {
    console.error("recordCustomerSms failed:", error.message);
  }
}

export async function forwardInboundSmsToStaff(input: {
  from: string;
  body: string;
  customer?: CustomerByPhone | null;
  mediaUrls?: string[];
}) {
  const staffPhone = getStaffVoicePhone();
  if (!staffPhone || !isSmsConfigured()) return false;
  if (isStaffPhone(input.from)) return false;

  const mediaUrls = normalizeMediaUrls(input.mediaUrls);
  if (!input.body.trim() && mediaUrls.length === 0) return false;

  const customer = input.customer ?? (await lookupCustomerByPhone(input.from));
  const customerPhone = normalizePhoneToE164(input.from) ?? input.from;
  const sent = isCommunicationAccepted(await sendSms({
    to: staffPhone,
    body: buildStaffInboundForwardSms({
      ownerName: customer?.name ?? "Unknown",
      petNames: customer?.petNames ?? [],
      body: input.body,
      phone: customerPhone,
      mediaCount: mediaUrls.length,
    }),
  }));
  if (sent) {
    await rememberStaffReplyTarget({
      customerPhone,
      customerName: customer?.name ?? null,
      petNames: customer?.petNames ?? [],
    });
  }
  return sent;
}

export async function listStaffSmsInbox(): Promise<
  | { inbox: StaffSmsInboxItem[] }
  | { error: "unauthenticated" | "forbidden" | "server" }
> {
  const session = await getStaffSession();
  if ("error" in session) return session;
  if (!hasSupabaseAdminConfig()) return { inbox: [] };

  const admin = createAdminClient();
  const inbox: StaffSmsInboxItem[] = [];
  const snapshot = new Date().toISOString();
  const archive = await listArchivedCustomerSms(admin, snapshot);
  if (!archive) return { error: "server" };
  const pageSize = 250;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin
      .from("customer_sms_messages")
      .select(
        "id, direction, phone, body, customer_id, customer_name, pet_names, media_urls, created_at",
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .lte("created_at", snapshot)
      .range(offset, offset + pageSize - 1);

    if (error) {
      console.error("listStaffSmsInbox failed:", error.message);
      return { error: "server" };
    }

    for (const row of data) {
      inbox.push({
        id: row.id as string,
        customerId: row.customer_id as string | null,
        direction: row.direction === "outbound" ? "outbound" : "inbound",
        customerName: (row.customer_name as string | null)?.trim() || "Unknown",
        petNames: (row.pet_names as string | null)?.trim() || "",
        phone: row.phone as string,
        body: row.body as string,
        mediaUrls: Array.isArray(row.media_urls)
          ? (row.media_urls as string[]).filter(Boolean)
          : [],
        createdAt: row.created_at as string,
      });
    }
    if (data.length < pageSize) break;
  }
  const outboundTimes = new Map<string, number[]>();
  function matchingKey(item: StaffSmsInboxItem) {
    return JSON.stringify([normalizePhoneToE164(item.phone) ?? item.phone, item.body.trim()]);
  }
  for (const item of inbox) {
    if (item.direction !== "outbound") continue;
    const key = matchingKey(item);
    const times = outboundTimes.get(key) ?? [];
    times.push(Date.parse(item.createdAt));
    outboundTimes.set(key, times);
  }
  for (const item of archive) {
    if (isStaffPhone(item.phone)) continue;
    const times = outboundTimes.get(matchingKey(item)) ?? [];
    const sentAt = Date.parse(item.createdAt);
    const match = times.findIndex((time) => Math.abs(time - sentAt) <= 15 * 60_000);
    if (match === -1) inbox.push(item);
    else times.splice(match, 1);
  }
  inbox.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return { inbox };
}
