import { createAdminClient } from "@/lib/supabase/admin";

const HISTORICAL_COUNT = 31_595;
const FIRST_TRACKED_COMPLETION = "2026-10-01T00:00:00-04:00";
const PAGE_SIZE = 500;

export async function getGroomedDogCount() {
  try {
    const client = createAdminClient();
    const completedThrough = new Date().toISOString();
    const dogVisits = new Set<string>();
    let lastId: string | undefined;

    while (true) {
      let query = client
        .from("appointments")
        .select("id, visit_id, pet_id")
        .neq("status", "cancelled")
        .gte("service_ended_at", FIRST_TRACKED_COMPLETION)
        .lte("service_ended_at", completedThrough)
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
      }

      if (data.length < PAGE_SIZE) return HISTORICAL_COUNT + dogVisits.size;
      lastId = data[data.length - 1].id;
    }
  } catch {
    console.error("Could not load the homepage grooming count.");
    return null;
  }
}
