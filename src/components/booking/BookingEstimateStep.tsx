import { BookingGroupReviewQuote } from "@/components/booking/BookingGroupReviewQuote";
import { BookingReviewQuote } from "@/components/booking/BookingReviewQuote";
import {
  bookingBackLinkClass,
  bookingNoticeClass,
  bookingPrimaryBtnClass,
} from "@/components/booking/booking-ui";
import { quoteBookingDogs, type BookingDogService } from "@/lib/booking/dogs";

type Props = {
  dogs: BookingDogService[];
  distanceMiles: number;
  onBack: () => void;
  onContinue: () => void;
};

export function BookingEstimateStep({ dogs, distanceMiles, onBack, onContinue }: Props) {
  const quotes = quoteBookingDogs(dogs, distanceMiles);

  return (
    <section aria-labelledby="booking-estimate-heading">
      <button type="button" onClick={onBack} className={bookingBackLinkClass}>
        ← Back
      </button>
      <h2 id="booking-estimate-heading" className="font-display mt-8 text-3xl text-ink md:text-4xl">
        Your booking estimate
      </h2>
      {dogs.length > 1 ? (
        <BookingGroupReviewQuote dogs={dogs} quotes={quotes} />
      ) : quotes[0] ? (
        <div className={`${bookingNoticeClass} mt-6`}>
          <BookingReviewQuote quote={quotes[0]} showServiceEstimateNote={false} />
        </div>
      ) : (
        <p role="alert" className="font-body mt-4 text-sm text-ink">
          Please go back and check your dog&apos;s service and weight to see an estimate.
        </p>
      )}
      <button
        type="button"
        onClick={onContinue}
        className={`${bookingPrimaryBtnClass} mt-6`}
      >
        Continue to Payment
      </button>
    </section>
  );
}
