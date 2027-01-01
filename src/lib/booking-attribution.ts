export const ATTRIBUTION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const ATTRIBUTION_STORAGE_KEY = "k9-booking-attribution-v1";

const channels = {
  google_ads: "Google Ads",
  google_business_profile: "Google Business Profile",
  google_search: "Google (untagged/search)",
  other_paid: "Other paid advertising",
  social: "Social media",
  organic_search: "Other organic search",
  email: "Email",
  referral: "Referral",
  direct: "Direct / untagged",
  tagged_other: "Other tagged traffic",
} as const;
export type AttributionChannel = keyof typeof channels;
export type CustomerKind = "first_recorded" | "returning" | "unknown";
export type BookingAttribution = {
  capturedAt: number;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  content: string | null;
  term: string | null;
  referrerHost: string | null;
  clickIdKind: "gclid" | "gbraid" | "wbraid" | null;
};
export type AdminBookingAttribution = {
  channel: AttributionChannel;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  content?: string | null;
  term?: string | null;
  customerKind: CustomerKind;
};

// Allow only short conventional campaign labels; never retain URLs, emails,
// arbitrary query parameters, or raw advertising click identifiers.
function campaignLabel(value: unknown, maxLength = 100) {
  if (typeof value !== "string") return null;
  const cleaned = value.trim();
  if (!cleaned || cleaned.length > maxLength) return null;
  if (!/^[a-zA-Z0-9._+ -]+$/.test(cleaned)) return null;
  if (/^(?:\+?[\d .-]{7,15})$/.test(cleaned) && /[ .+-]/.test(cleaned)) return null;
  return cleaned;
}
function host(value: unknown) {
  if (typeof value !== "string" || value.length > 253) return null;
  const cleaned = value.toLowerCase().replace(/\.$/, "");
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(cleaned) || !cleaned.includes(".")) return null;
  if (cleaned.split(".").some(label => !label || label.length > 63 || label.startsWith("-") || label.endsWith("-"))) return null;
  return cleaned;
}
function belongsTo(value: string, domain: string) {
  return value === domain || value.endsWith("." + domain);
}
function googleHost(value: string) {
  return /(^|\.)google\.(?:com|[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(value);
}
function socialHost(value: string) {
  return ["facebook.com", "fb.com", "instagram.com", "tiktok.com", "youtube.com",
    "youtu.be", "nextdoor.com", "pinterest.com", "x.com", "twitter.com", "t.co",
    "threads.net", "linkedin.com", "reddit.com"].some(domain => belongsTo(value, domain));
}
export function parseBookingAttribution(value: unknown, now = Date.now()): BookingAttribution | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  const capturedAt = input.capturedAt;
  if (typeof capturedAt !== "number" || !Number.isFinite(capturedAt) ||
    capturedAt > now + 5 * 60 * 1000 || now - capturedAt > ATTRIBUTION_TTL_MS) return null;
  const click = input.clickIdKind;
  const referrerHost = host(input.referrerHost);
  return {
    capturedAt,
    source: campaignLabel(input.source, 64),
    medium: campaignLabel(input.medium, 64),
    campaign: campaignLabel(input.campaign),
    content: campaignLabel(input.content),
    term: campaignLabel(input.term),
    referrerHost: referrerHost && !belongsTo(referrerHost, "k9atelier.com") ? referrerHost : null,
    clickIdKind: click === "gclid" || click === "gbraid" || click === "wbraid" ? click : null,
  };
}

export function attributionFromEntry(url: string, referrer: string, now = Date.now()): BookingAttribution {
  let params = new URLSearchParams();
  let referrerHost: string | null = null;
  try { params = new URL(url).searchParams; } catch { /* invalid URL */ }
  try {
    const ref = new URL(referrer);
    if (ref.protocol === "https:" || ref.protocol === "http:") referrerHost = host(ref.hostname);
  } catch { /* empty or invalid referrer */ }
  const clickIdKind = (["gclid", "gbraid", "wbraid"] as const).find(key => {
    const value = params.get(key);
    return value && /^[A-Za-z0-9_-]{4,256}$/.test(value);
  }) ?? null;
  return parseBookingAttribution({
    capturedAt: now,
    source: params.get("utm_source"),
    medium: params.get("utm_medium"),
    campaign: params.get("utm_campaign"),
    content: params.get("utm_content"),
    term: params.get("utm_term"),
    referrerHost,
    clickIdKind,
  }, now)!;
}

export function classifyAttribution(value: BookingAttribution): AttributionChannel {
  const source = (value.source ?? "").toLowerCase().replace(/ /g, "_");
  const medium = (value.medium ?? "").toLowerCase().replace(/ /g, "_");
  const campaign = (value.campaign ?? "").toLowerCase();
  const ref = value.referrerHost ?? "";
  const google = source === "google" || source === "google_ads" || source === "googleads" || (!source && googleHost(ref));
  const paid = /^(cpc|ppc|paid|paid_search|paid_social|paidsearch|paidsocial|display|cpm)$/.test(medium);
  if (value.clickIdKind || (google && paid) || source === "google_ads" || source === "googleads") return "google_ads";
  if (["gbp", "gmb", "google_business_profile", "google_maps", "google_my_business"].includes(source) ||
    (source === "google" && /^(gbp|gmb|google_business_profile|google_maps)(?:[-_ ]|$)/.test(campaign)) ||
    (googleHost(ref) && ref.startsWith("maps.google."))) return "google_business_profile";
  if (paid) return "other_paid";
  if (medium === "email") return "email";
  if (/^(social|social_media|organic_social|social-network|social_network)$/.test(medium) ||
    ["facebook", "instagram", "tiktok", "youtube", "nextdoor", "pinterest", "linkedin", "reddit", "twitter", "x", "threads"].includes(source) ||
    socialHost(ref)) return "social";
  if (google) return "google_search";
  if (medium === "organic" || ["bing", "duckduckgo", "yahoo", "brave", "ecosia"].includes(source) ||
    ["bing.com", "duckduckgo.com", "search.yahoo.com", "search.brave.com", "ecosia.org"].some(domain => belongsTo(ref, domain))) return "organic_search";
  if (medium === "referral" || ref) return "referral";
  if (source || medium || campaign) return "tagged_other";
  return "direct";
}
export function chooseAttribution(entry: BookingAttribution, previous: BookingAttribution | null) {
  // A later direct/internal page does not erase a known external source.
  return classifyAttribution(entry) === "direct" && previous ? previous : entry;
}

const knownGoogleCampaignNames: Record<string, string> = {
  "24180715154": "Mobile Grooming",
  "24220230911": "Premium Communities",
  "24166127269": "Best in Show Grooming",
};

export function adminAttributionLabel(attribution: AdminBookingAttribution | null | undefined, staffCreated = false) {
  if (!attribution) return staffCreated ? "Staff-created · source not recorded" : "Not recorded";
  const parts: string[] = [channels[attribution.channel] ?? "Unknown source"];
  if (attribution.source && !["google", "google_ads", "googleads", "gbp", "gmb"].includes(attribution.source.toLowerCase())) {
    parts.push(attribution.source);
  }
  if (attribution.campaign) {
    const name = attribution.channel === "google_ads" ? knownGoogleCampaignNames[attribution.campaign] : undefined;
    parts.push("Campaign: " + (name ? name + " (" + attribution.campaign + ")" : attribution.campaign));
  }
  if (attribution.content) parts.push((attribution.channel === "google_ads" ? "Ad: " : "Link: ") + attribution.content);
  if (attribution.term) parts.push("Keyword: " + attribution.term);
  if (attribution.customerKind === "first_recorded") parts.push("First recorded booking");
  if (attribution.customerKind === "returning") parts.push("Returning customer");
  return parts.join(" · ");
}
