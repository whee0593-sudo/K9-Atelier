import type { createAdminClient } from "@/lib/supabase/admin";
import type { StaffSmsInboxItem } from "./inbox-copy";

// Automated customer texts are already retained in the communication log.
// Unspecified sends include internal staff notifications.
export async function listArchivedCustomerSms(
  admin: ReturnType<typeof createAdminClient>,
  snapshot: string,
): Promise<StaffSmsInboxItem[] | null> {
  const archive: StaffSmsInboxItem[] = [];
  const providerIds = new Set<string>();
  const pageSize = 250;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin.from("communication_logs")
      .select("id, customer_id, recipient, body_text, provider_message_id, provider_called_at, accepted_at, created_at")
      .eq("channel", "sms")
      .eq("audience", "customer")
      .eq("provider", "twilio")
      .neq("notification_type", "unspecified")
      .not("provider_message_id", "is", null)
      .lte("created_at", snapshot)
      .order("created_at")
      .order("id")
      .range(offset, offset + pageSize - 1);

    if (error) {
      console.error("listArchivedCustomerSms failed:", error.message);
      return null;
    }

    for (const row of data) {
      const body = row.body_text?.trim();
      if (!body || providerIds.has(row.provider_message_id)) continue;
      providerIds.add(row.provider_message_id);
      archive.push({
        id: `log-${row.id}`,
        direction: "outbound",
        customerId: row.customer_id,
        customerName: "Unknown",
        petNames: "",
        phone: row.recipient,
        body,
        mediaUrls: [],
        createdAt: row.provider_called_at ?? row.accepted_at ?? row.created_at,
      });
    }
    if (data.length < pageSize) return archive;
  }
}
