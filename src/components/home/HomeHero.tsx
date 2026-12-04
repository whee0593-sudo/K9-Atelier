import type { GroomedDogCount } from "@/lib/server/groomed-dog-count";
import React from "react";
import Image from "next/image";
import Link from "next/link";
import { Container } from "@/components/luxury/Container";
import { BookServiceLink } from "@/components/booking/BookServiceLink";
import { business } from "@/lib/business";
import { PupsPampered } from "./PupsPampered";

const heroCtaClass =
  "inline-flex min-h-[52px] w-full items-center justify-center rounded-sm bg-deep-lavender px-8 text-base font-semibold tracking-[0.01em] text-ivory transition duration-500 hover:bg-ink sm:w-auto md:text-sm";

// Match the full-width mobile image and the desktop half-container panel.
const HERO_SIZES = "(max-width: 767px) calc(100vw - 2rem), (max-width: 1279px) calc((100vw - 8rem) / 2), 508px";

function HeroServiceMeta({ className = "" }: { className?: string }) {
  return (
    <div
      className={`font-body max-w-xl space-y-3 text-sm font-medium leading-relaxed tracking-[0.01em] text-ink md:text-sm ${className}`}
    >
      <p className="text-pretty">
        <span className="whitespace-nowrap">Serving Jupiter Island ·</span>{" "}
        <span className="whitespace-nowrap">Jupiter ·</span>{" "}
        <span className="whitespace-nowrap">Tequesta ·</span>{" "}
        <span className="whitespace-nowrap">Palm Beach Gardens ·</span>{" "}
        <span className="whitespace-nowrap">Palm Beach</span>
      </p>
      <p className="break-words">
        By Appointment Only · Dogs up to 45 lbs
      </p>
    </div>
  );
}

export function HomeHero({ groomedDogCount }: { groomedDogCount: GroomedDogCount | number | null }) {
  return (
    <section className="relative overflow-hidden border-b border-gray-line/60">
      <Container className="grid items-center gap-8 py-9 md:grid-cols-2 md:gap-12 md:py-16 lg:items-start lg:py-20">
        <div className="md:order-1 lg:pt-5">
          <h1 className="font-display text-[2.75rem] leading-[1.02] font-semibold text-ink md:text-[3.5rem] lg:text-[clamp(4.5rem,7.2vw,5.75rem)]">
            {business.brand.wordmark}
          </h1>
          <ul
            role="list"
            className="font-body mt-6 max-w-xl list-disc space-y-1.5 pl-5 text-base font-bold leading-relaxed text-ink marker:text-deep-lavender md:mt-7 md:text-[17px]"
          >
            {business.brand.highlights.map((highlight) => (
              <li key={highlight}>{highlight}</li>
            ))}
          </ul>
          <div className="mt-8 flex flex-col gap-3 sm:mt-9 sm:flex-row sm:items-center sm:gap-4">
            <BookServiceLink className={heroCtaClass}>
              Book Online
            </BookServiceLink>
            <Link href="/request-a-call" className="inline-flex min-h-[52px] w-full items-center justify-center rounded-sm border-2 border-deep-lavender px-7 text-base font-semibold text-deep-lavender transition-colors hover:bg-dusty-lavender/50 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-deep-lavender sm:w-auto">
              Request a Call
            </Link>
          </div>
          <HeroServiceMeta className="mt-9 hidden md:block" />
        </div>

        <div className="grid min-w-0 gap-4 md:order-2">
          <PupsPampered count={groomedDogCount} />
          <Image
            src="/images/home/atelier-van.webp"
            alt="K9 Atelier's private mobile pet spa van"
            width={1536}
            height={1024}
            sizes={HERO_SIZES}
            priority
            className="h-auto w-full rounded-xl"
          />
        </div>

        <HeroServiceMeta className="md:hidden" />
      </Container>
    </section>
  );
}
