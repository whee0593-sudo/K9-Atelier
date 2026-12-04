import { businessDayUtcRange, todayInBusinessTimezone, yesterdayInBusinessTimezone } from "@/lib/sms/schedule";
import { createAdminClient } from "@/lib/supabase/admin";

const HISTORICAL_COUNT = 31_595;
const FIRST_TRACKED_COMPLETION = "2026-10-01T00:00:00-04:00";
const PAGE_SIZE = 500;

export async function getGroomedDogCount(now = new Date()) {
  const day = todayInBusinessTimezone(now);
  const { start, end } = businessDayUtcRange(day);
  const previousStart = Date.parse(businessDayUtcRange(yesterdayInBusinessTimezone(now)).start);
  try {
    const client = createAdminClient();
    const previousDogVisits = new Set<string>();
    const dogVisits = new Set<string>();
    let lastId: string | undefined;

    while (true) {
      let query = client
        .from("appointments")
        .select("id, visit_id, pet_id, service_ended_at")
        .neq("status", "cancelled")
        .gte("service_ended_at", FIRST_TRACKED_COMPLETION)
        .lt("service_ended_at", start)
        .order("id")
        .limit(PAGE_SIZE);
      if (lastId) query = query.gt("id", lastId);
      const { data, error } = await query;
      if (error) throw error;

      for (const appointment of data) {
        const key = appointment.visit_id && appointment.pet_id
          ? `${appointment.visit_id}:${appointment.pet_id}`
          : appointment.id;
        dogVisits.add(key);
        if (Date.parse(appointment.service_ended_at) < previousStart) previousDogVisits.add(key);
      }

      if (data.length < PAGE_SIZE) {
        return {
          day,
          count: HISTORICAL_COUNT + dogVisits.size,
          previousCount: HISTORICAL_COUNT + previousDogVisits.size,
          nextUpdateAt: Date.parse(end),
        };
      }
      lastId = data[data.length - 1].id;
    }
  } catch {
    console.error("Could not load the homepage grooming count.");
    return null;
  }
}

export type GroomedDogCount = NonNullable<Awaited<ReturnType<typeof getGroomedDogCount>>>;
