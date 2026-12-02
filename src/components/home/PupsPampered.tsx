import React from "react";

export function PupsPampered({ count }: { count: number | null }) {
  if (count === null) return null;

  const display = count.toLocaleString("en-US");
  const digitCount = String(count).length;
  return (
    <section
      aria-labelledby="pups-pampered-heading"
      className="w-full px-3 py-4 text-center [container-type:inline-size] sm:px-5 sm:py-5"
    >
      <div className="pups-counter-case mx-auto w-full max-w-[28rem]">
        <h2 id="pups-pampered-heading" className="font-display text-base leading-tight text-dusty-lavender! sm:text-lg">
          Pups Pampered
        </h2>
        <p
          className="pups-counter-readout mt-2 flex items-end justify-center gap-1 leading-none tabular-nums sm:gap-1.5"
          style={{ fontSize: `min(5.25rem, ${84 / digitCount}cqw)` }}
        >
          <span className="sr-only">{display}</span>
          {Array.from(display, (character, index) =>
            character === "," ? (
              <span key={index} aria-hidden="true" className="pups-counter-separator">{character}</span>
            ) : (
              <span key={index} aria-hidden="true" className="pups-counter-tile">
                <span className="pups-counter-digit">{character}</span>
              </span>
            ),
          )}
        </p>
        <p className="font-display mt-2 text-sm leading-tight text-dusty-lavender sm:text-base">
          Since 2010 ♡
        </p>
      </div>
    </section>
  );
}
