export function formatPetAndOwnerLabel(input: {
  firstName: string;
  petNames: string[];
}) {
  const pets = input.petNames.filter(Boolean);
  if (pets.length === 0) return input.firstName;
  return `${pets.join(" & ")} · ${input.firstName}`;
}

export function formatPetAndOwnerFullLabel(input: {
  ownerName: string;
  petNames: string[];
}) {
  const pets = input.petNames.filter(Boolean);
  const owner = input.ownerName.trim() || "Unknown";
  if (pets.length === 0) return owner;
  return `${pets.join(" & ")} ${owner}`;
}

export type StaffSmsInboxItem = {
  id: string;
  customerId?: string | null;
  direction: "inbound" | "outbound";
  customerName: string;
  petNames: string;
  phone: string;
  body: string;
  mediaUrls: string[];
  createdAt: string;
};

export function inboundMediaUrls(params: Record<string, string>) {
  const urls: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const url = params[`MediaUrl${i}`]?.trim();
    if (url) urls.push(url);
  }
  return urls;
}

/** Staff browser loads Twilio MMS through the authenticated proxy. */
export function staffSmsMediaProxyPath(mediaUrl: string) {
  return `/api/admin/messages/media?url=${encodeURIComponent(mediaUrl)}`;
}

export function inboundReplyTextForStaff(input: {
  body: string;
  mediaCount: number;
}) {
  const text = input.body.trim();
  const photos =
    input.mediaCount <= 0
      ? ""
      : input.mediaCount === 1
        ? "Photo"
        : `${input.mediaCount} photos`;
  if (text && photos) return `${text}\n\n[${photos} attached]`;
  return text || photos;
}

export function buildStaffInboundForwardSms(input: {
  ownerName: string;
  petNames: string[];
  body: string;
  phone: string;
  mediaCount?: number;
}) {
  const label = formatPetAndOwnerFullLabel({
    ownerName: input.ownerName,
    petNames: input.petNames,
  });
  const body = input.body.trim();
  const text = (input.mediaCount ?? 0) > 0
    ? [body, "*Photo*"].filter(Boolean).join("\n\n")
    : body;
  return `K9 ATELIER reply from ${label} ${input.phone}:\n\n${text}`;
}
