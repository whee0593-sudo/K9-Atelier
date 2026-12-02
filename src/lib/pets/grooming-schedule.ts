export const FREQUENCIES = [2, 4, 6] as const;
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"] as const;
export const TIME_WINDOWS = [
  ["morning", "Morning (9 AM–12 PM)"],
  ["afternoon", "Afternoon (12–5 PM)"],
  ["either", "Either works for me"],
] as const;

export type GroomingSchedule = {
  frequency: (typeof FREQUENCIES)[number] | "other";
  customFrequency?: string;
  weekdays: Array<(typeof WEEKDAYS)[number] | "any">;
  time: (typeof TIME_WINDOWS)[number][0];
};

export function isGroomingSchedule(value: unknown): value is GroomingSchedule {
  if (!value || typeof value !== "object") return false;
  const { frequency, customFrequency, weekdays, time } = value as GroomingSchedule;
  const validFrequency = frequency === "other"
    ? typeof customFrequency === "string" && customFrequency.trim().length > 0
    : FREQUENCIES.includes(frequency) && customFrequency === undefined;
  return validFrequency
    && TIME_WINDOWS.some(([id]) => id === time)
    && Array.isArray(weekdays)
    && weekdays.length > 0
    && new Set(weekdays).size === weekdays.length
    && (weekdays.includes("any")
      ? weekdays.length === 1
      : weekdays.every((day) => day !== "any" && WEEKDAYS.includes(day)));
}
