import { business } from "@/lib/business";
import { siteUrl } from "@/lib/email/site-url";
import { buildBrandedEmail, escapeHtml } from "@/lib/email/layout";

export const REMINDER_PET_SELECT = "id, customer_id, name, date_of_birth, rabies_status, rabies_expiration_date, pet_vaccination_records ( expiration_date, verification_status, created_at )";

export type ReminderProfile = {
  id: string; first_name: string | null; email: string | null;
  phone: string | null; birthday: string | null;
};
export type ReminderPet = {
  id: string; customer_id: string; name: string; date_of_birth: string | null;
  rabies_status: string | null; rabies_expiration_date: string | null;
  pet_vaccination_records?: Array<{
    expiration_date: string | null; verification_status: string; created_at: string;
  }>;
};
export type LifecycleReminder = {
  type: "pet_birthday" | "owner_birthday" | "vaccination_due";
  eventDate: string; profile: ReminderProfile; pet?: ReminderPet; petNames: string;
};

/** Celebrate February 29 birthdays on February 28 in non-leap years. */
export function birthdayOccursOn(birthday: string | null, date: string) {
  if (!birthday || birthday > date) return false;
  const monthDay = birthday.slice(5);
  if (monthDay === date.slice(5)) return true;
  const year = Number(date.slice(0, 4));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return monthDay === "02-29" && !leap && date.slice(5) === "02-28";
}

/** The profile date is authoritative; legacy uploads are a fallback. */
export function vaccinationDueDate(pet: ReminderPet): string | null {
  if (pet.rabies_status === "medical_exemption") return null;
  if (pet.rabies_expiration_date) return pet.rabies_expiration_date;
  const records = (pet.pet_vaccination_records ?? [])
    .filter((r) => r.verification_status !== "rejected")
    .slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
  return records[0]?.expiration_date ?? null;
}

export function lifecycleCandidates(profiles: ReminderProfile[], pets: ReminderPet[], today: string) {
  const [year, month, day] = today.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const nextLastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  // On the last day, include dates that have no matching day this month.
  const eventDates: string[] = [];
  const through = day === lastDay ? nextLastDay : Math.min(day, nextLastDay);
  for (let d = day; d <= through; d++) {
    eventDates.push(new Date(Date.UTC(year, month, d)).toISOString().slice(0, 10));
  }
  const candidates: LifecycleReminder[] = [];
  const byOwner = new Map<string, ReminderPet[]>();
  for (const pet of pets) byOwner.set(pet.customer_id, [...(byOwner.get(pet.customer_id) ?? []), pet]);
  for (const profile of profiles) {
    const ownerPets = byOwner.get(profile.id) ?? [];
    const petNames = ownerPets.map((p) => p.name).join(", ");
    if (birthdayOccursOn(profile.birthday, today)) {
      candidates.push({ type: "owner_birthday", eventDate: today, profile, petNames });
    }
    for (const pet of ownerPets) {
      const birthday = eventDates.find(date => birthdayOccursOn(pet.date_of_birth, date));
      if (birthday) {
        candidates.push({ type: "pet_birthday", eventDate: birthday, profile, pet, petNames });
      }
      const vaccineDate = vaccinationDueDate(pet);
      if (vaccineDate && eventDates.includes(vaccineDate)) {
        candidates.push({ type: "vaccination_due", eventDate: vaccineDate, profile, pet, petNames });
      }
    }
  }
  return candidates;
}

export function reminderKey(reminder: LifecycleReminder, channel: "sms" | "email") {
  return ["lifecycle", reminder.type, reminder.profile.id, reminder.pet?.id ?? "owner", reminder.eventDate, channel].join("|");
}

export function displayReminderDate(date: string) {
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${date}T12:00:00Z`));
}

export function buildLifecycleCopy(reminder: LifecycleReminder) {
  const owner = reminder.profile.first_name?.trim() || "there";
  const pet = reminder.pet?.name ?? "your pet";
  const brand = business.brand.name;
  const date = displayReminderDate(reminder.eventDate);
  const booking = siteUrl("/book");
  let sms: string;
  let subject: string;
  let paragraphs: string[];
  if (reminder.type === "pet_birthday") {
    sms = `Hi ${owner}, ${pet}’s birthday is coming up in one month. 🎉 We’d love to help them celebrate with a fresh groom and a birthday gift pack! Book here: ${booking}. — ${brand}`;
    subject = `${pet}’s birthday is coming up! 🎂`;
    paragraphs = [
      `${pet}’s birthday is just one month away on ${date}! We’d love to help them look and feel their best for their special day. We also have a special birthday gift pack ready just for ${pet}! 💜`,
      `Schedule a birthday groom here: ${booking}`, brand,
    ];
  } else if (reminder.type === "owner_birthday") {
    sms = `Happy Birthday, ${owner}! 🎉 Wishing you a wonderful day filled with happiness and love! — Your friends at ${brand}`;
    subject = `Happy Birthday, ${owner}! 🎉`;
    paragraphs = [
      `Happy Birthday from all of us at ${brand}!`,
      reminder.petNames
        ? `Wishing you a wonderful day and a happy year ahead, with plenty of special moments with ${reminder.petNames}.`
        : "Wishing you a wonderful day and a happy year ahead!",
      `Warm wishes,\nThe ${brand} Team`,
    ];
  } else {
    sms = `Hi ${owner}, our records show ${pet}’s Rabies vaccination is due on ${date}. Please email the updated vaccination record to ${business.brand.email} once available. Thank you! — ${brand}`;
    subject = `Vaccination reminder for ${pet} — due ${date}`;
    paragraphs = [
      `This is a friendly reminder that, according to our records, ${pet}’s Rabies vaccination is due on ${date}.`,
      `Please check with your veterinarian about the next vaccination. If ${pet} has already received it, please email the updated record to ${business.brand.email} so we can update our records.`,
      `Thank you for helping us keep ${pet}’s information up to date!`, brand,
    ];
  }
  const text = [`Hi ${owner},`, ...paragraphs].join("\n\n");
  const email = buildBrandedEmail({
    subject, headline: subject, greetingName: owner,
    introHtml: paragraphs.map((p) => `<p>${escapeHtml(p).replaceAll("\n", "<br/>")}</p>`).join(""),
    ...(reminder.type === "pet_birthday" ? { cta: { href: booking, label: "Book a birthday groom" } } : {}),
  }, text);
  return { sms, email };
}

export function vaccineDueNote(pets: ReminderPet[], today: string) {
  return pets.flatMap((pet) => {
    const due = vaccinationDueDate(pet);
    return due && due < today
      ? [`VACCINE DUE — ${pet.name}: Rabies, due ${displayReminderDate(due)}. Updated vaccination record not received.`]
      : [];
  }).join("\n");
}
