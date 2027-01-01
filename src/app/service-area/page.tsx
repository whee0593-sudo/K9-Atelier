import type { Metadata } from "next";
import Link from "next/link";
import { formatHourLabel } from "@/lib/appointments/closures";
import { ServiceAreaRates } from "@/components/service-area/ServiceAreaRates";
import { business, getCommunitiesServed } from "@/lib/business";
import { viewerCanViewServicePrices } from "@/lib/pricing-access";
import { absoluteSiteUrl } from "@/lib/service-page";

export const metadata: Metadata = {
  title: "Mobile Dog Grooming in Palm Beach Gardens & Jupiter | K9 Atelier",
  description:
    "Private mobile dog grooming in Palm Beach Gardens, Jupiter, Tequesta, Jupiter Island, Palm Beach and West Palm Beach. Check travel and booking details.",
  alternates: { canonical: absoluteSiteUrl("/service-area") },
};

export default async function ServiceAreaPage() {
  const showPrices = await viewerCanViewServicePrices();
  const { booking } = business;
  const hoursLabel = `${formatHourLabel(
    Number(booking.hoursStart.split(":")[0]),
  )} – ${formatHourLabel(Number(booking.hoursEnd.split(":")[0]))}`;

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-deep-lavender">Mobile Dog Grooming Service Area</h1>
      <p className="mt-4 text-ink">
        K9 Atelier brings private, cage-free grooming to your doorstep for dogs up to 45 lbs.
        Every appointment is one-on-one and paced for your dog.
      </p>
      <ul className="my-6 grid list-disc gap-2 pl-5 text-ink sm:grid-cols-2">
        {getCommunitiesServed().map((community) => <li key={community}>{community}</li>)}
      </ul>
      <p className="mb-8 text-ink">
        Availability depends on your exact address.{" "}
        <Link href="/book" className="underline">Check availability</Link>{" "}
        or <Link href="/contact" className="underline">contact us</Link> about your location.
      </p>

      <section aria-labelledby="local-grooming-heading" className="mb-10 space-y-8">
        <h2 id="local-grooming-heading" className="font-display text-2xl text-ink">
          Private Mobile Grooming Near You
        </h2>
        <div className="grid gap-8 md:grid-cols-2">
          <article>
            <h3 className="font-display text-xl text-deep-lavender">Palm Beach Gardens</h3>
            <p className="mt-3 leading-relaxed text-ink">
              For families in Palm Beach Gardens, a complete grooming appointment can take place right at your home.
              Penny works with one household at a time, tailoring the session to your dog's coat and comfort.
              Explore <Link href="/services/full-groom" className="underline">custom haircuts</Link> and{" "}
              <Link href="/services/specialty-care" className="underline">gentle care for puppies and senior dogs</Link>,
              with no salon drop-off or cage waiting.
            </p>
          </article>
          <article>
            <h3 className="font-display text-xl text-deep-lavender">Jupiter &amp; Jupiter Island</h3>
            <p className="mt-3 leading-relaxed text-ink">
              K9 Atelier serves Jupiter, Jupiter Island and nearby Tequesta by appointment.
              If your dog has a wire coat, Penny can assess whether{" "}
              <Link href="/services/hand-stripping" className="underline">traditional hand stripping</Link>{" "}
              is suitable; for other coats, tailored <Link href="/services/bath-coat-care" className="underline">bath and coat care</Link>{" "}
              or full grooming is available. Check availability for your exact address before booking.
            </p>
          </article>
        </div>
        <p className="text-ink">
          See Penny's real grooming work, including a{" "}
          <Link href="/gallery/videos/senior-dog-spa" className="underline">senior dog's spa day</Link>{" "}
          and a <Link href="/gallery/videos/first-spa-day" className="underline">first grooming visit</Link>.
          {" "}Browse the full <Link href="/gallery" className="underline">photo and video portfolio</Link>.
        </p>
      </section>

      <ServiceAreaRates showPrices={showPrices} />

      <div className="mt-10 rounded-2xl border border-blue/40 bg-blue/10 p-6">
        <h2 className="text-lg font-medium text-text">Booking Hours</h2>
        <p className="mt-3 text-base text-ink">
          Monday – Friday, {hoursLabel}
        </p>
      </div>
    </div>
  );
}
