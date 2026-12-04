"use client";

import React, { useEffect, useRef, useState } from "react";
import type { GroomedDogCount } from "@/lib/server/groomed-dog-count";

export function PupsPampered({ count: initial }: { count: GroomedDogCount | number | null }) {
  const [summary, setSummary] = useState(typeof initial === "object" ? initial : null);
  const [flipFrom, setFlipFrom] = useState<number | null>(null);
  const animatedDay = useRef<string | null>(null);

  useEffect(() => {
    if (!summary || animatedDay.current === summary.day) return;
    animatedDay.current = summary.day;
    setFlipFrom(null);
    if (summary.count === summary.previousCount) return;
    try {
      const key = "k9-pups-pampered-flip";
      if (localStorage.getItem(key) === summary.day) return;
      localStorage.setItem(key, summary.day);
    } catch {
      // The animation also works when storage is unavailable.
    }
    setFlipFrom(summary.previousCount);
  }, [summary]);

  useEffect(() => {
    if (!summary) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let loading = false;

    async function refresh() {
      if (loading || controller.signal.aborted) return;
      loading = true;
      try {
        const response = await fetch("/api/grooming-count", { signal: controller.signal });
        if (response.ok) {
          const next: GroomedDogCount = await response.json();
          if (!controller.signal.aborted && next.day !== summary?.day) {
            setSummary(next);
            return;
          }
        }
      } catch {
        // Retry temporary network failures.
      } finally {
        loading = false;
      }
      if (!controller.signal.aborted) timer = setTimeout(refresh, 30_000);
    }

    const { nextUpdateAt } = summary;
    function refreshWhenVisible() {
      if (document.visibilityState === "visible" && Date.now() >= nextUpdateAt) {
        clearTimeout(timer);
        void refresh();
      }
    }

    timer = setTimeout(refresh, Math.max(0, nextUpdateAt - Date.now()));
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      clearTimeout(timer);
      controller.abort();
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [summary]);

  const count = summary?.count ?? (typeof initial === "number" ? initial : null);
  if (count === null) return null;

  const display = count.toLocaleString("en-US");
  const previousDisplay = flipFrom?.toLocaleString("en-US").padStart(display.length, " ");
  const digitCount = String(count).length;
  return (
    <section
      aria-labelledby="pups-pampered-heading"
      className="w-full px-3 py-4 text-center [container-type:inline-size] sm:px-5 sm:py-5"
    >
      <div className="pups-counter-case mx-auto w-full max-w-[28rem]">
        <h2 id="pups-pampered-heading" className="pups-counter-label font-display text-base leading-tight sm:text-lg">
          Pups Pampered
        </h2>
        <p
          className="pups-counter-readout mt-2 flex items-end justify-center gap-1 leading-none tabular-nums sm:gap-1.5"
          style={{ fontSize: `min(5.25rem, ${84 / digitCount}cqw)` }}
        >
          <span className="sr-only" aria-live="polite">{display}</span>
          {Array.from(display, (character, index) =>
            character === "," ? (
              <span key={index} aria-hidden="true" className="pups-counter-separator">{character}</span>
            ) : (
              <span key={index} aria-hidden="true" className="pups-counter-tile">
                <span className="pups-counter-digit">{character}</span>
                {previousDisplay && previousDisplay[index] !== character && (
                  <span key={summary?.day} className="pups-counter-flaps">
                    <span className="pups-counter-flap pups-counter-flap-top">
                      <span className="pups-counter-digit">{previousDisplay[index]}</span>
                    </span>
                    <span className="pups-counter-flap pups-counter-flap-bottom">
                      <span className="pups-counter-digit">{previousDisplay[index]}</span>
                    </span>
                    <span className="pups-counter-flap pups-counter-flap-reveal">
                      <span className="pups-counter-digit">{character}</span>
                    </span>
                  </span>
                )}
              </span>
            ),
          )}
        </p>
        <p className="pups-counter-label font-display mt-2 text-sm leading-tight sm:text-base">
          Since 2010 ♡
        </p>
      </div>
    </section>
  );
}
