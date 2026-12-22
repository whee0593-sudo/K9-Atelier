import { readActiveSurchargeRate } from "@/lib/charges/surcharge-settings";
import { Container } from "@/components/luxury/Container";
import { BookingFlow } from "@/components/booking/BookingFlow";
import { viewerCanViewServicePrices } from "@/lib/pricing-access";

type Props = {
  searchParams: Promise<{ ref?: string; new?: string }>;
};

export default async function BookPage({ searchParams }: Props) {
  const { ref, new: newBooking } = await searchParams;
  const initialReferralCode = (ref ?? "").trim();
  const showPrices = await viewerCanViewServicePrices();
  const surchargeBasisPoints = await readActiveSurchargeRate();

  return (
    <Container className="py-10 md:py-20 [&:has([data-booking-confirmed])>header]:hidden">
      <header className="mx-auto max-w-3xl text-center">
        <h1 className="font-display mt-4 text-4xl text-ink md:text-5xl">
          Book Online
        </h1>
      </header>

      <div className="mx-auto mt-10 max-w-2xl">
        <BookingFlow
          initialReferralCode={initialReferralCode}
          showPrices={showPrices}
          surchargeBasisPoints={surchargeBasisPoints}
          startAnother={newBooking === "1"}
        />
      </div>
    </Container>
  );
}
