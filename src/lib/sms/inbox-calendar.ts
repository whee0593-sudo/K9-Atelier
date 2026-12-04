import type { StaffSmsInboxItem } from "./inbox-copy";
import type { StaffSmsRecipient } from "./staff-compose-copy";

export const SMS_TIME_ZONE = "America/New_York";
const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: SMS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function smsDay(timestamp: Date | string) {
  return dayFormatter.format(new Date(timestamp));
}

export function smsMonthDays(year: number, month: number) {
  return {
    leading: new Date(Date.UTC(year, month, 1)).getUTCDay(),
    count: new Date(Date.UTC(year, month + 1, 0)).getUTCDate(),
  };
}

function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export function matchesInboxSearch(
  message: StaffSmsInboxItem,
  recipient: StaffSmsRecipient | undefined,
  query: string,
) {
  const needle = normalize(query);
  if (!needle) return true;

  const words = needle.split(/\s+/);
  const body = normalize(message.body);
  if (words.some((word) => body.includes(word))) return true;

  const digits = needle.replace(/\D/g, "");
  if (digits && /^[+\d().\s-]+$/.test(needle)) {
    return [message.phone, recipient?.phone ?? ""].some((phone) =>
      phone.replace(/\D/g, "").includes(digits),
    );
  }
  const fields = [
    message.customerName,
    message.petNames,
    recipient?.name,
    recipient?.email,
    ...(recipient?.petNames ?? []),
  ].filter(Boolean).join(" ");
  const searchable = normalize(fields);
  return words.every((word) => searchable.includes(word));
}
