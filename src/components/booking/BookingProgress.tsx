import React from "react";
import { BOOKING_STEPS } from "@/lib/booking-flow";

type Props = {
  currentStep: number;
  skipContactDetails?: boolean;
};

export function BookingProgress({ currentStep, skipContactDetails = false }: Props) {
  // The opening overview omits card setup.
  const openingOverview = currentStep === 1;
  const visibleSteps = BOOKING_STEPS.filter(
    (item) => !(openingOverview && item.id === 6) && !(skipContactDetails && item.id === 4),
  );
  const stepNumber = Math.max(visibleSteps.findIndex((item) => item.id === currentStep), 0) + 1;
  const step = visibleSteps[stepNumber - 1];
  const total = visibleSteps.length;
  const progress = stepNumber / total;

  return (
    <nav
      aria-label="Booking progress"
      className="border-b border-gray-line/70 pb-6"
    >
      <div className="sm:hidden">
        <p className="font-body text-[12px] font-medium uppercase tracking-[0.16em] text-taupe">
          Step {stepNumber} of {total}
        </p>
        <p className="font-body mt-2 text-[12px] font-medium uppercase tracking-[0.14em] text-ink">
          {step.short}
        </p>
        <div
          className="mt-4 h-[2px] overflow-hidden bg-dusty-lavender/70"
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={total}
          aria-valuenow={stepNumber}
          aria-label={`Step ${stepNumber} of ${total}`}
        >
          <div
            className="h-full bg-champagne"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      </div>

      <ol className="hidden flex-wrap gap-x-4 gap-y-3 sm:flex">
        {visibleSteps.map((item, index) => {
          const completed = currentStep > item.id;
          const current = currentStep === item.id;

          return (
            <li
              key={item.id}
              className={`font-body text-[12px] font-medium uppercase tracking-[0.14em] ${
                completed
                  ? "text-champagne"
                  : current
                    ? "text-ink"
                    : "text-taupe"
              }`}
            >
              {`${String(index + 1).padStart(2, "0")} ${item.short}`}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
