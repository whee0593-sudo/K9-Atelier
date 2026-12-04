import { EMAIL_FONT_FAMILY } from "@/lib/email/typography";
import { business } from "@/lib/business";

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Display size for the landscape wordmark in customer emails. */
export const EMAIL_LOGO_WIDTH = 240;
export const EMAIL_LOGO_HEIGHT = 123;
export const EMAIL_LOGO_SIZE = EMAIL_LOGO_WIDTH;

export function getEmailBrand() {
  const c = business.colors;
  const website = business.brand.website ?? "https://k9atelier.com";
  const logoPath = business.brand.emailLogo || business.brand.logo;
  const logoUrl = `${website.replace(/\/$/, "")}${logoPath}`;

  return {
    c,
    logoUrl,
    brandName: business.brand.name,
    email: business.brand.email,
    website,
  };
}

export function emailLogoImg(options?: {
  width?: number;
  height?: number;
  size?: number;
  className?: string;
  display?: "block" | "inline-block";
}) {
  const { logoUrl, brandName } = getEmailBrand();
  const width = options?.width ?? options?.size ?? EMAIL_LOGO_WIDTH;
  const height =
    options?.height ??
    Math.round((width * EMAIL_LOGO_HEIGHT) / EMAIL_LOGO_WIDTH);
  const display = options?.display ?? "block";
  const classAttr = options?.className
    ? ` class="${escapeHtml(options.className)}"`
    : "";
  const margin = display === "block" ? "margin:0 auto 12px;" : "";
  return `<img${classAttr} src="${escapeHtml(logoUrl)}" width="${width}" height="${height}" alt="${escapeHtml(brandName)}" style="display:${display};width:${width}px;height:${height}px;${margin}border:0;"/>`;
}

export function emailFooterText() {
  const parts = [business.brand.phone ?? business.brand.email];
  if (business.brand.website) parts.push(business.brand.website);
  return parts.join(" | ");
}

type DetailRow = [label: string, value: string];

export function emailDetailTable(rows: DetailRow[]) {
  const { c } = getEmailBrand();
  return rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 0;color:${c.textMuted};width:150px;vertical-align:top;font-size:16px;font-family:${EMAIL_FONT_FAMILY};">${escapeHtml(label)}</td><td style="padding:6px 0;color:${c.text};font-weight:600;font-size:16px;line-height:1.5;font-family:${EMAIL_FONT_FAMILY};">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
}

type NoticeVariant = "info" | "success" | "warning";

export function emailNoticeBox(message: string, variant: NoticeVariant = "info") {
  const { c } = getEmailBrand();
  const styles = {
    info: {
      bg: c.lavenderLight,
      border: c.lavender,
      text: c.text,
    },
    success: {
      bg: "#f4faf5",
      border: "#b8d8be",
      text: c.text,
    },
    warning: {
      bg: "#fdf5f5",
      border: "#e8c4c4",
      text: "#7a3b3b",
    },
  }[variant];

  return `<div style="margin:24px 0;padding:16px 20px;background:${styles.bg};border:1px solid ${styles.border};border-radius:12px;font-family:${EMAIL_FONT_FAMILY};">
    <p style="margin:0;color:${styles.text};font-size:16px;line-height:1.65;font-family:${EMAIL_FONT_FAMILY};">${message}</p>
  </div>`;
}

export function emailSectionTitle(title: string) {
  const { c } = getEmailBrand();
  return `<h3 style="margin:24px 0 8px;color:${c.goldDark};font-size:16px;font-family:${EMAIL_FONT_FAMILY};">${escapeHtml(title)}</h3>`;
}

export function emailParagraph(text: string) {
  const { c } = getEmailBrand();
  return `<p style="margin:0 0 16px;color:${c.text};font-size:16px;line-height:1.65;font-family:${EMAIL_FONT_FAMILY};">${text}</p>`;
}

export function emailButton(href: string, label: string) {
  const { c } = getEmailBrand();
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 8px;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">
    <tr><td style="border-radius:8px;background:${c.goldDark};font-family:${EMAIL_FONT_FAMILY};font-size:16px;">
      <a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 28px;color:#ffffff;font-size:13px;font-weight:600;letter-spacing:0.08em;text-decoration:none;text-transform:uppercase;font-family:${EMAIL_FONT_FAMILY};">${escapeHtml(label)}</a>
    </td></tr>
  </table>`;
}

export type BrandedEmailContent = {
  subject: string;
  headline: string;
  greetingName?: string;
  introHtml: string;
  bodyHtml?: string;
  cta?: { href: string; label: string };
};

export function buildBrandedEmailHtml(content: BrandedEmailContent) {
  const { c, brandName } = getEmailBrand();
  const greetingName = escapeHtml(content.greetingName ?? "there");
  const footerLine = escapeHtml(emailFooterText());

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeHtml(content.subject)}</title>
</head>
<body style="margin:0;padding:0;background:${c.cream};font-family:${EMAIL_FONT_FAMILY};font-size:16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${c.cream};padding:32px 16px;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">
    <tr><td align="center" style="font-family:${EMAIL_FONT_FAMILY};font-size:16px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid ${c.lavender};border-radius:18px;overflow:hidden;box-shadow:0 8px 30px rgba(77,67,72,0.08);font-family:${EMAIL_FONT_FAMILY};font-size:16px;">
        <tr><td style="padding:32px 32px 24px;text-align:center;background:linear-gradient(180deg, ${c.lavenderLight} 0%, #ffffff 100%);font-family:${EMAIL_FONT_FAMILY};font-size:16px;">
          ${emailLogoImg({ display: "inline-block" })}
        </td></tr>
        <tr><td style="padding:32px;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">

          <p style="margin:0 0 16px;color:${c.text};font-size:16px;line-height:1.65;font-family:${EMAIL_FONT_FAMILY};">Hi ${greetingName},</p>
          ${content.introHtml}
          ${content.bodyHtml ?? ""}
          ${content.cta ? emailButton(content.cta.href, content.cta.label) : ""}
          <p style="margin:28px 0 0;color:${c.text};font-size:16px;line-height:1.65;font-family:${EMAIL_FONT_FAMILY};">Warmly,<br/>${escapeHtml(brandName)}</p>
        </td></tr>
        <tr><td style="padding:22px 32px;background:${c.lavenderLight};text-align:center;color:${c.textMuted};font-size:12px;line-height:1.6;font-family:${EMAIL_FONT_FAMILY};">
          <div style="font-weight:600;color:${c.goldDark};letter-spacing:0.06em;font-family:${EMAIL_FONT_FAMILY};">${escapeHtml(brandName)}</div>
          <div style="margin-top:6px;font-family:${EMAIL_FONT_FAMILY};">${footerLine}</div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export function buildBrandedEmail(content: BrandedEmailContent, plainText: string) {
  return {
    subject: content.subject,
    text: plainText,
    html: buildBrandedEmailHtml(content),
  };
}

const STAFF_EMAIL = {
  cream: "#FAF6EF",
  border: "#E8E0D3",
  gold: "#B08D57",
  ink: "#3A3226",
  muted: "#8A8073",
} as const;

export type CustomerLetterDetailRow = {
  label: string;
  value: string;
};

export type CustomerLetterEmailContent = {
  subject: string;
  greetingName: string;
  greeting?: "Hi" | "Dear";
  introParagraph: string;
  detailRows: CustomerLetterDetailRow[];
  estimateNote: string;
  closingParagraph: string;
  cta: { href: string; label: string; variant?: "primary" };
};

function customerLetterDetailRow(label: string, value: string) {
  return `<tr>
    <td style="padding:5px 0;color:${STAFF_EMAIL.muted};font-family:${EMAIL_FONT_FAMILY};font-size:16px;">${escapeHtml(label)}</td>
    <td style="padding:5px 0;text-align:right;color:${STAFF_EMAIL.ink};font-family:${EMAIL_FONT_FAMILY};font-size:16px;">${escapeHtml(value)}</td>
  </tr>`;
}

export function buildCustomerLetterEmailHtml(content: CustomerLetterEmailContent) {
  const ctaStyle = content.cta.variant === "primary"
    ? "border:1px solid #6b596e; background-color:#6b596e; color:#FAF7F2;"
    : `border:1px solid ${STAFF_EMAIL.gold}; color:${STAFF_EMAIL.gold};`;
  const detailsHtml = content.detailRows
    .map(({ label, value }) => customerLetterDetailRow(label, value))
    .join("");
  const footerLine = [
    business.brand.name,
    business.brand.phone,
    "k9atelier.com",
  ]
    .filter(Boolean)
    .join(" · ");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeHtml(content.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${STAFF_EMAIL.cream};font-family:${EMAIL_FONT_FAMILY};font-size:16px;">
  <div style="background-color:${STAFF_EMAIL.cream}; padding:40px 20px; font-family:${EMAIL_FONT_FAMILY};">
    <div style="max-width:480px; margin:0 auto; background-color:#ffffff; border:1px solid ${STAFF_EMAIL.border};font-family:${EMAIL_FONT_FAMILY};">
      <div style="background-color:${STAFF_EMAIL.cream}; padding:32px 32px 20px; text-align:center; border-bottom:1px solid ${STAFF_EMAIL.gold};font-family:${EMAIL_FONT_FAMILY};">
        ${emailLogoImg()}
      </div>
      <div style="padding:28px 32px; color:${STAFF_EMAIL.ink}; font-size:16px; line-height:1.65; background:#ffffff;font-family:${EMAIL_FONT_FAMILY};">
        <p style="margin:0 0 14px;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">${content.greeting === "Hi" ? "Hi" : "Dear"} ${escapeHtml(content.greetingName)},</p>
        <p style="margin:0 0 14px;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">${escapeHtml(content.introParagraph)}</p>
        <div style="padding:14px 0; font-size:16px; margin:18px 0; border-top:1px solid ${STAFF_EMAIL.border}; border-bottom:1px solid ${STAFF_EMAIL.border};font-family:${EMAIL_FONT_FAMILY};">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%; border-collapse:collapse; font-size:16px;font-family:${EMAIL_FONT_FAMILY};">
            ${detailsHtml}
          </table>
        </div>
        <p style="margin:0 0 14px; font-size:12px; color:${STAFF_EMAIL.muted};font-family:${EMAIL_FONT_FAMILY};">${escapeHtml(content.estimateNote)}</p>
        ${content.closingParagraph ? `<p style="margin:0 0 22px;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">${escapeHtml(content.closingParagraph)}</p>` : ""}
        <div style="text-align:center;font-family:${EMAIL_FONT_FAMILY};">
          <a href="${escapeHtml(content.cta.href)}" style="display:inline-block; ${ctaStyle} padding:10px 28px; text-decoration:none; font-size:11px; letter-spacing:2px;font-family:${EMAIL_FONT_FAMILY};">${escapeHtml(content.cta.label)}</a>
        </div>
      </div>
      <div style="background-color:${STAFF_EMAIL.cream}; padding:22px 32px; text-align:center; font-size:11px; color:${STAFF_EMAIL.muted}; letter-spacing:0.5px; font-family:${EMAIL_FONT_FAMILY};">
        ${escapeHtml(footerLine)}
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function buildCustomerLetterEmail(
  content: CustomerLetterEmailContent,
  plainText: string,
) {
  return {
    subject: content.subject,
    text: plainText,
    html: buildCustomerLetterEmailHtml(content),
  };
}

export type CustomerSimpleLetterEmailContent = {
  subject: string;
  greetingName: string;
  salutation?: string;
  bodyParagraphs: string[];
  signOff?: string[];
  cta: { href: string; label: string };
};

export function buildCustomerSimpleLetterEmailHtml(
  content: CustomerSimpleLetterEmailContent,
) {
  const bodyParagraphsHtml = content.bodyParagraphs
    .map((paragraph, index) => {
      const marginBottom =
        index === content.bodyParagraphs.length - 1 ? "22px" : "14px";
      return `<p style="margin:0 0 ${marginBottom};font-family:${EMAIL_FONT_FAMILY};font-size:16px;">${escapeHtml(paragraph)}</p>`;
    })
    .join("");

  return `${customerLetterHeader(content.subject)}
      <div style="padding:28px 32px; color:${STAFF_EMAIL.ink}; font-size:16px; line-height:1.65; background:#ffffff;font-family:${EMAIL_FONT_FAMILY};">
        <p style="margin:0 0 14px;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">${escapeHtml(content.salutation ?? "Dear")} ${escapeHtml(content.greetingName)},</p>
        ${bodyParagraphsHtml}
        ${content.signOff ? `<p style="margin:0 0 22px;">${content.signOff.map(escapeHtml).join("<br>")}</p>` : ""}
        <div style="text-align:center;font-family:${EMAIL_FONT_FAMILY};">
          <a href="${escapeHtml(content.cta.href)}" style="display:inline-block; border:1px solid ${STAFF_EMAIL.gold}; color:${STAFF_EMAIL.gold}; padding:10px 28px; text-decoration:none; font-size:11px; letter-spacing:2px;font-family:${EMAIL_FONT_FAMILY};">${escapeHtml(content.cta.label)}</a>
        </div>
      </div>
      ${customerLetterFooter()}`;
}

export function buildCustomerSimpleLetterEmail(
  content: CustomerSimpleLetterEmailContent,
  plainText: string,
) {
  return {
    subject: content.subject,
    text: plainText,
    html: buildCustomerSimpleLetterEmailHtml(content),
  };
}

export type CustomerFollowUpEmailContent = {
  subject: string;
  greetingName: string;
  introParagraphs: string[];
  cta: { href: string; label: string };
  closingParagraph: string;
  signoffName: string;
  signoffLines: string[];
};

export function buildCustomerFollowUpEmailHtml(
  content: CustomerFollowUpEmailContent,
) {
  const introHtml = content.introParagraphs
    .map(
      (paragraph) =>
        `<p style="margin:0 0 14px;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">${escapeHtml(paragraph)}</p>`,
    )
    .join("");
  const signoffHtml = [content.signoffName, ...content.signoffLines]
    .map((line) => escapeHtml(line))
    .join("<br/>");

  return `${customerLetterHeader(content.subject)}
      <div style="padding:28px 32px; color:${STAFF_EMAIL.ink}; font-size:16px; line-height:1.65; background:#ffffff;font-family:${EMAIL_FONT_FAMILY};">
        <p style="margin:0 0 14px;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">Hi ${escapeHtml(content.greetingName)},</p>
        ${introHtml}
        <div style="text-align:center; margin:8px 0 22px;font-family:${EMAIL_FONT_FAMILY};">
          <a href="${escapeHtml(content.cta.href)}" style="display:inline-block; border:1px solid ${STAFF_EMAIL.gold}; color:${STAFF_EMAIL.gold}; padding:10px 28px; text-decoration:none; font-size:11px; letter-spacing:2px;font-family:${EMAIL_FONT_FAMILY};">${escapeHtml(content.cta.label)}</a>
        </div>
        <p style="margin:0 0 22px;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">${escapeHtml(content.closingParagraph)}</p>
        <p style="margin:0;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">Warmly,<br/>${signoffHtml}</p>
      </div>
      ${customerLetterFooter()}`;
}

export function buildCustomerFollowUpEmail(
  content: CustomerFollowUpEmailContent,
  plainText: string,
) {
  return {
    subject: content.subject,
    text: plainText,
    html: buildCustomerFollowUpEmailHtml(content),
  };
}

export type CustomerVaccinationApprovedEmailContent = {
  subject: string;
  greetingName: string;
  petName: string;
  expirationLabel: string;
  closingParagraph: string;
  bookUrl: string;
  accountUrl: string;
};

export function buildCustomerVaccinationApprovedEmailHtml(
  content: CustomerVaccinationApprovedEmailContent,
) {
  const petName = escapeHtml(content.petName);

  return `${customerLetterHeader(content.subject)}
      <div style="padding:28px 32px; color:${STAFF_EMAIL.ink}; font-size:16px; line-height:1.65; background:#ffffff;font-family:${EMAIL_FONT_FAMILY};">

        <p style="margin:0 0 14px;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">Dear ${escapeHtml(content.greetingName)}, ${petName}&apos;s vaccination record has been reviewed and approved.</p>
        <div style="padding:14px 0; font-size:16px; margin:18px 0; border-top:1px solid ${STAFF_EMAIL.border}; border-bottom:1px solid ${STAFF_EMAIL.border};font-family:${EMAIL_FONT_FAMILY};">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%; border-collapse:collapse; font-size:16px;font-family:${EMAIL_FONT_FAMILY};">
            ${customerLetterDetailRow("Expiration on file", content.expirationLabel)}
          </table>
        </div>
        <p style="margin:0 0 22px;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">${escapeHtml(content.closingParagraph)}</p>
        <div style="text-align:center;font-family:${EMAIL_FONT_FAMILY};">
          <a href="${escapeHtml(content.bookUrl)}" style="display:inline-block; border:1px solid ${STAFF_EMAIL.gold}; color:${STAFF_EMAIL.gold}; padding:10px 28px; text-decoration:none; font-size:11px; letter-spacing:2px;font-family:${EMAIL_FONT_FAMILY};">BOOK AN APPOINTMENT</a>
        </div>
        <p style="margin:18px 0 0; text-align:center; font-size:12px;font-family:${EMAIL_FONT_FAMILY};"><a href="${escapeHtml(content.accountUrl)}" style="color:${STAFF_EMAIL.muted};font-family:${EMAIL_FONT_FAMILY};">View your account</a></p>
      </div>
      ${customerLetterFooter()}`;
}

export function buildCustomerVaccinationApprovedEmail(
  content: CustomerVaccinationApprovedEmailContent,
  plainText: string,
) {
  return {
    subject: content.subject,
    text: plainText,
    html: buildCustomerVaccinationApprovedEmailHtml(content),
  };
}

export type CustomerConfirmedEmailContent = {
  subject: string;
  greetingName: string;
  petName: string;
  detailRows: CustomerLetterDetailRow[];
  estimateNote: string;
  paymentNote?: string | null;
};

function customerLetterHeader(subject: string) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${STAFF_EMAIL.cream};font-family:${EMAIL_FONT_FAMILY};font-size:16px;">
  <div style="background-color:${STAFF_EMAIL.cream}; padding:40px 20px; font-family:${EMAIL_FONT_FAMILY};">
    <div style="max-width:480px; margin:0 auto; background-color:#ffffff; border:1px solid ${STAFF_EMAIL.border};font-family:${EMAIL_FONT_FAMILY};">
      <div style="background-color:${STAFF_EMAIL.cream}; padding:32px 32px 20px; text-align:center; border-bottom:1px solid ${STAFF_EMAIL.gold};font-family:${EMAIL_FONT_FAMILY};">
        ${emailLogoImg()}
      </div>`;
}

function customerLetterFooter() {
  const footerLine = [
    business.brand.name,
    business.brand.phone,
    "k9atelier.com",
  ]
    .filter(Boolean)
    .join(" · ");
  return `<div style="background-color:${STAFF_EMAIL.cream}; padding:22px 32px; text-align:center; font-size:11px; color:${STAFF_EMAIL.muted}; letter-spacing:0.5px; font-family:${EMAIL_FONT_FAMILY};">
        ${escapeHtml(footerLine)}
      </div>
    </div>
  </div>
</body>
</html>`;
}

function customerConfirmedSection(bodyHtml: string) {
  return `<div style="margin:18px 0; padding-top:16px; border-top:1px solid ${STAFF_EMAIL.border};font-family:${EMAIL_FONT_FAMILY};">
        ${bodyHtml}
      </div>`;
}

export function buildCustomerConfirmedEmailHtml(content: CustomerConfirmedEmailContent) {
  const detailsHtml = content.detailRows
    .map(({ label, value }) => customerLetterDetailRow(label, value))
    .join("");
  const petName = escapeHtml(content.petName);

  return `${customerLetterHeader(content.subject)}
      <div style="padding:28px 32px; color:${STAFF_EMAIL.ink}; font-size:16px; line-height:1.65; background:#ffffff;font-family:${EMAIL_FONT_FAMILY};">

        <p style="margin:0 0 14px;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">Dear ${escapeHtml(content.greetingName)}, we look forward to caring for ${petName}.</p>
        <div style="padding:14px 0; font-size:16px; margin:18px 0; border-top:1px solid ${STAFF_EMAIL.border}; border-bottom:1px solid ${STAFF_EMAIL.border};font-family:${EMAIL_FONT_FAMILY};">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%; border-collapse:collapse; font-size:16px;font-family:${EMAIL_FONT_FAMILY};">
            ${detailsHtml}
          </table>
        </div>
        <p style="margin:0 0 18px; font-size:12px; color:${STAFF_EMAIL.muted};font-family:${EMAIL_FONT_FAMILY};">${escapeHtml(content.estimateNote)}</p>
        <p style="margin:18px 0;font-family:${EMAIL_FONT_FAMILY};"><a href="${escapeHtml((business.brand.website ?? "https://k9atelier.com").replace(/\/$/, "") + "/faq#cancellations-rescheduling")}" style="display:inline-block;padding:12px 22px;background:#513562;color:#ffffff;text-decoration:none;border-radius:4px;font-family:${EMAIL_FONT_FAMILY};font-size:14px;">Cancellation Policy</a></p>
        ${customerConfirmedSection(
          `<p style="margin:0; font-size:16px; color:#5A5347;font-family:${EMAIL_FONT_FAMILY};">We do our best to arrive at your scheduled time, and every confirmed appointment will be completed. Because this is a mobile service, arrival time may vary due to weather, traffic, and the appointment before yours. We will text you when we are on the way.</p>`,
        )}
        ${customerConfirmedSection(
          `<p style="margin:0 0 12px;font-size:16px;font-weight:bold;font-family:${EMAIL_FONT_FAMILY};">How should I prepare for my appointment?</p><ul style="margin:0; padding-left:18px; font-size:16px; color:#5A5347;font-family:${EMAIL_FONT_FAMILY};">
          <li style="margin-bottom:6px;font-family:${EMAIL_FONT_FAMILY};">A bathroom break for ${petName} shortly before our arrival is appreciated</li>
          <li style="margin-bottom:6px;font-family:${EMAIL_FONT_FAMILY};">A nearby parking spot for our grooming van is greatly appreciated</li>
          <li>Please let us know in advance of any allergies, sensitivities, or behavioral notes</li>
        </ul>`,
        )}
        ${customerConfirmedSection(
          `<p style="margin:0; font-size:16px; color:#5A5347;font-family:${EMAIL_FONT_FAMILY};">Please reply to this email or reach us at ${escapeHtml(business.brand.phone ?? business.brand.email)} for anything we can help with.</p>`,
        )}
        <p style="margin:22px 0 0;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">Warmly,</p>
        <p style="margin:2px 0 0;font-family:${EMAIL_FONT_FAMILY};font-size:16px;">${escapeHtml(business.brand.name)}</p>
      </div>
      ${customerLetterFooter()}`;
}

export function buildCustomerConfirmedEmail(
  content: CustomerConfirmedEmailContent,
  plainText: string,
) {
  return {
    subject: content.subject,
    text: plainText,
    html: buildCustomerConfirmedEmailHtml(content),
  };
}

export type StaffNotificationRow = {
  label: string;
  value: string;
  valueColor?: string;
};

export type StaffNotificationEmailContent = {
  subject: string;
  introHtml: string;
  rows: StaffNotificationRow[];
  cta: { href: string; label: string };
};

export function buildStaffNotificationEmailHtml(content: StaffNotificationEmailContent) {
  const rowsHtml = content.rows
    .map(
      ({ label, value, valueColor }) =>
        `<tr><td style="padding:6px 0; color:${STAFF_EMAIL.muted}; width:140px;">${escapeHtml(label)}</td><td style="padding:6px 0;${valueColor ? ` color:${valueColor};` : ""}">${escapeHtml(value)}</td></tr>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeHtml(content.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${STAFF_EMAIL.cream};">
  <div style="background-color:${STAFF_EMAIL.cream}; padding:32px 20px; font-family: Georgia, 'Times New Roman', serif;">
    <div style="max-width:520px; margin:0 auto; background-color:#ffffff; border:1px solid ${STAFF_EMAIL.border};">
      <div style="background-color:${STAFF_EMAIL.cream}; padding:20px 32px; border-bottom:2px solid ${STAFF_EMAIL.gold};">
        <span style="font-size:18px; letter-spacing:2px; color:${STAFF_EMAIL.ink};">${escapeHtml(business.brand.wordmark)}</span>
        <span style="float:right; font-size:12px; color:${STAFF_EMAIL.muted}; padding-top:4px;">Staff Notification</span>
      </div>
      <div style="padding:28px 32px; color:${STAFF_EMAIL.ink}; font-size:14px; line-height:1.7;">
        ${content.introHtml}
        <table style="width:100%; border-collapse:collapse; font-size:14px;">
          ${rowsHtml}
        </table>
        <div style="text-align:center; margin-top:24px;">
          <a href="${escapeHtml(content.cta.href)}" style="display:inline-block; background-color:${STAFF_EMAIL.gold}; color:#ffffff; padding:12px 26px; text-decoration:none; font-size:13px; letter-spacing:1px;">${escapeHtml(content.cta.label)}</a>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function buildStaffNotificationEmail(
  content: StaffNotificationEmailContent,
  plainText: string,
) {
  return {
    subject: content.subject,
    text: plainText,
    html: buildStaffNotificationEmailHtml(content),
  };
}
