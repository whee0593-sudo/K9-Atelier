import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail, isEmailConfigured } from "@/lib/email/resend";
import { sendSms, isSmsConfigured } from "@/lib/sms/twilio";
import { todayInBusinessTimezone } from "@/lib/sms/schedule";
import { hasSupabaseAdminConfig } from "@/lib/supabase/env";
import { REMINDER_PET_SELECT, buildLifecycleCopy, lifecycleCandidates, reminderKey, type ReminderPet, type ReminderProfile } from "./lifecycle";

export async function runLifecycleReminders(dryRun = false) {
  if (!hasSupabaseAdminConfig()) throw new Error("Supabase admin is not configured");
  const admin = createAdminClient();
  const profiles: ReminderProfile[] = [];
  const pets: ReminderPet[] = [];
  // Explicit pagination avoids silently dropping customers beyond the REST row limit.
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await admin.from("profiles")
      .select("id, first_name, email, phone, birthday").order("id").range(offset, offset + 499);
    if (error) throw new Error(`Reminder profiles lookup failed: ${error.message}`);
    profiles.push(...(data ?? []));
    if ((data?.length ?? 0) < 500) break;
  }
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await admin.from("pets").select(REMINDER_PET_SELECT)
      .is("archived_at", null).order("id").range(offset, offset + 499);
    if (error) throw new Error(`Reminder pets lookup failed: ${error.message}`);
    pets.push(...(data ?? []) as unknown as ReminderPet[]);
    if ((data?.length ?? 0) < 500) break;
  }
  const today = todayInBusinessTimezone();
  const candidates = lifecycleCandidates(profiles, pets, today);
  const result = { today, dryRun, candidates: candidates.length,
    configured: { sms: isSmsConfigured(), email: isEmailConfigured() },
    accepted: 0, duplicate: 0, failed: 0, skipped: 0, uncertain: 0 };
  if (dryRun) return result;
  for (const reminder of candidates) {
    const copy = buildLifecycleCopy(reminder);
    for (const channel of ["sms", "email"] as const) {
      const communication = {
        notificationType: reminder.type, audience: "customer" as const,
        customerId: reminder.profile.id, petIds: reminder.pet ? [reminder.pet.id] : [],
        idempotencyKey: reminderKey(reminder, channel),
      };
      try {
        const outcome = channel === "sms"
          ? await sendSms({ to: reminder.profile.phone ?? "", body: copy.sms, communication })
          : await sendEmail({ to: reminder.profile.email ?? "", ...copy.email, communication });
        result[outcome.status] += 1;
      } catch (error) {
        console.error("Lifecycle reminder failed", reminder.type, channel, error instanceof Error ? error.message : "unknown error");
        result.failed += 1;
      }
    }
  }
  return result;
}
