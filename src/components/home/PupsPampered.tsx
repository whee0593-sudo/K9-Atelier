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
      <h2 id="pups-pampered-heading" className="font-display text-base leading-tight text-deep-lavender! sm:text-lg">
        Pups Pampered
      </h2>
      <p
        className="font-body mx-auto mt-3 flex w-full max-w-[28rem] items-end justify-center gap-1 leading-none font-semibold tabular-nums sm:gap-1.5"
        style={{ fontSize: `min(5.25rem, ${84 / digitCount}cqw)` }}
      >
        <span className="sr-only">{display}</span>
        {Array.from(display, (character, index) =>
          character === "," ? (
            <span key={index} aria-hidden="true" className="pb-[0.14em] text-[0.53em]">{character}</span>
          ) : (
            <span
              key={index}
              aria-hidden="true"
              className="relative grid h-[1.44em] min-w-0 flex-1 place-items-center overflow-hidden rounded-md bg-[linear-gradient(to_bottom,#504b54_0%,#2a272e_49%,#413c45_50%,#2d2931_100%)] text-[#faf4e7] shadow-[0_3px_0_#171419,0_6px_10px_#30263345,inset_0_1px_0_#ffffff40,inset_1px_0_0_#ffffff20,inset_-1px_0_0_#00000050] [text-shadow:0_2px_1px_#161218] after:absolute after:inset-x-0 after:top-1/2 after:h-[2px] after:bg-[#171419bf] after:shadow-[0_1px_0_#ffffff30]"
            >
              {character}
            </span>
          ),
        )}
      </p>
      <p className="font-display mt-4 text-sm leading-tight text-deep-lavender sm:text-base">
        Since 2010 ♡
      </p>
    </section>
  );
}
