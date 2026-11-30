import React from "react";

export function PupsPampered({ count }: { count: number | null }) {
  if (count === null) return null;

  const display = count.toLocaleString("en-US");
  return (
    <section
      aria-labelledby="pups-pampered-heading"
      className="w-full rounded-xl border border-[#b99762]/65 bg-[#eee7f3] px-3 py-5 text-center sm:py-6"
    >
      <h2 id="pups-pampered-heading" className="font-display text-3xl leading-none sm:text-4xl">
        Pups Pampered
      </h2>
      <p className="font-body mt-3 flex items-baseline justify-center gap-1 text-[clamp(1.1rem,4.4vw,2.25rem)] leading-none font-semibold tabular-nums sm:gap-1.5">
        <span className="sr-only">{display}</span>
        {Array.from(display, (character, index) =>
          character === "," ? (
            <span key={index} aria-hidden="true">{character}</span>
          ) : (
            <span
              key={index}
              aria-hidden="true"
              className="relative grid h-[1.58em] w-[0.95em] place-items-center overflow-hidden rounded bg-linear-to-b from-[#29262c] to-[#3c373e] text-[#faf4e7] shadow-sm after:absolute after:inset-x-0 after:top-1/2 after:h-px after:bg-black/45"
            >
              {character}
            </span>
          ),
        )}
      </p>
      <p className="font-display mt-3 text-lg leading-none text-[#513562]">
        Counting Since 2010 ♡
      </p>
    </section>
  );
}
