import { POLICY_SURCHARGE_TERMS } from "@/lib/charges/policy-surcharge-terms";
import Link from "next/link";
import { PageShell } from "@/components/luxury/PageShell";
import { business } from "@/lib/business";
import { absoluteSiteUrl } from "@/lib/service-page";

export const metadata = {
  alternates: { canonical: absoluteSiteUrl("/terms") },
  title: "Terms & Conditions · K9 Atelier",
  description:
    "Website and SMS program terms for K9 Atelier Private Mobile Pet Spa appointments.",
};

const lastUpdated = "October 5, 2026";

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border border-gray-line/80 bg-ivory p-6 md:p-8">
      <h2 className="font-body text-sm font-medium uppercase tracking-[0.12em] text-ink">
        {title}
      </h2>
      <div className="font-body mt-4 space-y-3 text-base leading-relaxed text-ink">
        {children}
      </div>
    </section>
  );
}

export default function TermsPage() {
  const { brand } = business;

  return (
    <PageShell
      eyebrow="Legal"
      title="Terms & Conditions"
      intro={`Last updated ${lastUpdated}. These terms cover use of k9atelier.com and the K9 Atelier appointment text-message program.`}
    >
      <div className="mx-auto grid max-w-3xl gap-4">
        <Section title="The atelier">
          <p>
            K9 Atelier is a Private Mobile Pet Spa serving clients by appointment in
            the Palm Beach, Florida area. Booking, payment, cancellation, and
            service policies published on this website apply to appointments.
          </p>
        </Section>

        <Section title="SMS program">
          <p>
            By checking the SMS consent box and providing your mobile number at{" "}
            <a
              href="https://k9atelier.com/book"
              className="underline decoration-champagne underline-offset-4 hover:text-deep-lavender"
            >
              k9atelier.com/book
            </a>
            , you agree to receive recurring, appointment-related text messages
            from K9 Atelier at the number you provide. Messages may include
            appointment request received, confirmation, decline, a confirmation
            request a few days before the visit, and on-the-way arrival notices.
          </p>
          <p>
            <strong>Message frequency varies</strong> and is tied to a booked
            appointment. You can typically expect a few messages per visit.
          </p>
          <p>
            <strong>Message and data rates may apply.</strong> Carriers are not
            liable for delayed or undelivered messages.
          </p>
          <p>
            Consent is not sold or shared for third-party marketing. See our{" "}
            <Link
              href="/privacy"
              className="underline decoration-champagne underline-offset-4 hover:text-deep-lavender"
            >
              Privacy Policy
            </Link>{" "}
            for how mobile numbers are used.
          </p>
        </Section>

        <Section title="Opt out and help">
          <p>
            Reply <strong>STOP</strong> to cancel SMS at any time. After you
            opt out, we will send a confirmation and will not text that number
            unless you opt in again. Reply <strong>HELP</strong> for help, or
            email{" "}
            <a
              href={`mailto:${brand.email}`}
              className="underline decoration-champagne underline-offset-4 hover:text-deep-lavender"
            >
              {brand.email}
            </a>
            {brand.phone ? ` or call ${brand.phone}` : ""}.
          </p>
        </Section>

        <Section title="Website">
          <p>
            Content on this site is for information about K9 Atelier services.
            Prices shown are estimates and may change based on your dog&apos;s
            condition on the day of service, as disclosed at booking. You are
            responsible for providing accurate account, pet, and address
            information.
          </p>
        </Section>

        <Section title="Arrival time">
          <p>
            We do our best to arrive at your scheduled time, and every confirmed
            appointment will be completed.
          </p>
          <p>
            Because this is a mobile service, arrival time may vary due to
            weather, traffic, and the appointment before yours. We will text you
            when we are on the way. Thank you for understanding.
          </p>
        </Section>

        <Section title="Appointments and payment">
          <p>
            A valid payment method is required before you can reserve an
            appointment. You are not charged when you book. Cash, Zelle, or debit card payments are preferred upon completion of your service. Two or more calendar days before: No fee. One
            calendar day before: 50% of the applicable booking total. On the day
            of the appointment: 100%. No-Show: Groomer arrives, attempts
            contact, no response within 15 minutes: 100%. The same policy is on
            our{" "}
            <Link
              href="/faq"
              className="underline decoration-champagne underline-offset-4 hover:text-deep-lavender"
            >
              FAQ
            </Link>
            .
          </p>
        </Section>

        <Section title="Credit card surcharge and saved-card authorization">
          <p id="saved-card-authorization" className="scroll-mt-32">{POLICY_SURCHARGE_TERMS}</p>
        </Section>

        <Section title="Contact">
          <p>
            {brand.name} · {brand.email}
            {brand.phone ? ` · ${brand.phone}` : ""} ·{" "}
            <a
              href="https://k9atelier.com"
              className="underline decoration-champagne underline-offset-4 hover:text-deep-lavender"
            >
              k9atelier.com
            </a>
          </p>
        </Section>
      </div>
    </PageShell>
  );
}
