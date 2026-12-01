import React from "react";

export function PupsPampered({ count }: { count: number | null }) {
  if (count === null) return null;

  const display = count.toLocaleString("en-US");
  const digitCount = String(count).length;
  return (
    <section
      aria-labelledby="pups-pampered-heading"
      className="w-full rounded-xl border border-[#b99762]/65 bg-[#eee7f3] px-3 py-4 text-center [container-type:inline-size] sm:px-5 sm:py-5"
    >
      <h2 id="pups-pampered-heading" className="font-display text-base leading-tight sm:text-lg">
        Pups Pampered
      </h2>
      <p
        className="font-body mx-auto mt-2.5 flex w-[92%] max-w-[25rem] items-end justify-center gap-1 leading-none font-semibold tabular-nums sm:gap-1.5"
        style={{ fontSize: `min(4.5rem, ${74 / digitCount}cqw)` }}
      >
        <span className="sr-only">{display}</span>
        {Array.from(display, (character, index) =>
          character === "," ? (
            <span key={index} aria-hidden="true" className="pb-[0.14em] text-[0.53em]">{character}</span>
          ) : (
            <span
              key={index}
              aria-hidden="true"
              className="relative grid h-[1.36em] min-w-0 flex-1 place-items-center overflow-hidden rounded-md bg-linear-to-b from-[#29262c] to-[#3c373e] text-[#faf4e7] shadow-sm after:absolute after:inset-x-0 after:top-1/2 after:h-px after:bg-black/45"
            >
              {character}
            </span>
          ),
        )}
      </p>
      <p className="font-display mt-2.5 text-sm leading-tight text-[#513562] sm:text-base">
        Counting Since 2010 ♡
      </p>
    </section>
  );
}
