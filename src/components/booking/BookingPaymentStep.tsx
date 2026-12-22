"use client";

import Link from "next/link";
import { POLICY_SURCHARGE_TERMS } from "@/lib/charges/policy-surcharge-terms";
import { setPolicySurchargeConsent } from "@/lib/charges/policy-surcharge-client";
import React from "react";
import { Elements } from "@stripe/react-stripe-js";
import { useEffect, useMemo, useState } from "react";
import {
  AddCardForm,
  stripePromiseFor,
} from "@/components/account/PaymentMethodsManager";
import {
  bookingBackLinkClass,
  bookingNoticeClass,
  bookingPrimaryBtnClass,
  bookingSecondaryBtnClass,
} from "@/components/booking/booking-ui";
import {
  createPaymentSetupIntent,
  fetchCustomerPaymentMethods,
} from "@/lib/payments/client";
import {
  formatPaymentMethodLabel,
  type PaymentMethodRecord,
} from "@/lib/payments/types";
import { createClient } from "@/lib/supabase/client";

type Props = {
  accountEmail: string;
  surchargeBasisPoints?: number;
  initialPaymentMethodId?: string | null;
  onBack: () => void;
  onComplete: (method: PaymentMethodRecord) => void;
};

async function requireBookingAccount(email: string) {
  const { data: { user } } = await createClient().auth.getUser();
  if (!email || user?.is_anonymous || user?.email?.toLowerCase() !== email.toLowerCase()) {
    throw new Error("Go back to sign in with the account you used for this booking.");
  }
}

export function BookingPaymentStep({
  accountEmail,
  surchargeBasisPoints = 0,
  initialPaymentMethodId,
  onBack,
  onComplete,
}: Props) {
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodRecord[]>([]);
  const [selectedPaymentMethodId, setSelectedPaymentMethodId] = useState<
    string | null
  >(initialPaymentMethodId ?? null);
  const [cardSetup, setCardSetup] = useState<{
    clientSecret: string;
    publishableKey: string;
  } | null>(null);
  const [addingCard, setAddingCard] = useState(false);
  const [loading, setLoading] = useState(true);
  const [policiesAgreed, setPoliciesAgreed] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [surchargeRate, setSurchargeRate] = useState(surchargeBasisPoints);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/booking/surcharge", { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(body => { if (!controller.signal.aborted && body) setSurchargeRate(body.rateBasisPoints); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let cancelled = false;
    requireBookingAccount(accountEmail)
      .then(fetchCustomerPaymentMethods)
      .then((result) => {
        if (cancelled) return;
        setPaymentMethods(result.methods);
        const selected =
          result.methods.find((method) => method.id === initialPaymentMethodId) ??
          result.methods.find((method) => method.isDefault) ??
          result.methods[0];
        if (selected) setSelectedPaymentMethodId(selected.id);
        if (result.methods.length === 0) {
          setAddingCard(true);
          createPaymentSetupIntent()
            .then((next) => {
              if (!cancelled) setCardSetup(next);
            })
            .catch((startError) => {
              if (cancelled) return;
              setError(
                startError instanceof Error
                  ? startError.message
                  : "Card setup is not available yet.",
              );
              setAddingCard(false);
            });
        }
      })
      .catch((loadError) => {
        if (cancelled) return;
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load saved cards.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accountEmail, initialPaymentMethodId]);

  const stripePromise = useMemo(
    () => (cardSetup ? stripePromiseFor(cardSetup.publishableKey) : null),
    [cardSetup],
  );

  async function startAddCard() {
    setAddingCard(true);
    setError(null);
    try {
      await requireBookingAccount(accountEmail);
      const next = await createPaymentSetupIntent();
      setCardSetup(next);
    } catch (startError) {
      setError(
        startError instanceof Error
          ? startError.message
          : "Card setup is not available yet.",
      );
      setAddingCard(false);
    }
  }

  function rememberCard(method: PaymentMethodRecord) {
    setPaymentMethods((current) => {
      if (current.some((item) => item.id === method.id)) {
        return current.map((item) => (item.id === method.id ? method : item));
      }
      return [...current, method];
    });
    setSelectedPaymentMethodId(method.id);
    setCardSetup(null);
    setAddingCard(false);
  }

  async function handleReviewBooking() {
    if (!policiesAgreed) {
      setError("Please agree to the Service Policies and Fees to continue.");
      return;
    }
    const selected = paymentMethods.find(
      (method) => method.id === selectedPaymentMethodId,
    );
    if (!selected) {
      setError(
        "Please add a payment method before submitting your booking. You will not be charged now.",
      );
      if (!cardSetup && !addingCard) void startAddCard();
      return;
    }
    if (savingConsent) return;
    setSavingConsent(true);
    try {
      await setPolicySurchargeConsent(selected.id, true);
      onComplete(selected);
    } catch { setError("Could not save your payment authorization. Please try again."); }
    finally { setSavingConsent(false); }
  }

  return (
    <section>
      <button type="button" onClick={onBack} className={bookingBackLinkClass}>
        ← Back
      </button>
      <h2 className="font-display mt-8 text-3xl text-black md:text-4xl">
        Payment Method
      </h2>
      <BookingPaymentNotice surchargeBasisPoints={surchargeRate} />

      {loading ? (
        <p className="font-body mt-8 text-sm text-taupe">Preparing card setup…</p>
      ) : (
        <div className={`${bookingNoticeClass} mt-6 space-y-4`}>
          {paymentMethods.length > 0 ? (
            <ul className="space-y-3">
              {paymentMethods.map((method) => {
                const checked = selectedPaymentMethodId === method.id;
                return (
                  <li key={method.id}>
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="radio"
                        name="booking-payment-method"
                        checked={checked}
                        onChange={() => setSelectedPaymentMethodId(method.id)}
                        className="mt-0.5 size-4 shrink-0 accent-deep-lavender"
                      />
                      <span className="font-body text-sm text-ink">
                        {formatPaymentMethodLabel(method)}
                        {method.isDefault ? " · Default" : ""}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          ) : !cardSetup ? (
            <p className="font-body text-sm text-taupe">
              Add a valid card to continue to booking review.
            </p>
          ) : null}

          {cardSetup && stripePromise ? (
            <div className="border-t border-gray-line/70 pt-4">
              <Elements
                stripe={stripePromise}
                options={{
                  clientSecret: cardSetup.clientSecret,
                  locale: "en",
                  appearance: { theme: "stripe" },
                }}
              >
                <AddCardForm
                  bookingCardCopy
                  allowWallets
                  clientSecret={cardSetup.clientSecret}
                  returnUrl={
                    typeof window === "undefined"
                      ? undefined
                      : window.location.href
                  }
                  onSaved={rememberCard}
                  onCancel={() => {
                    setCardSetup(null);
                    setAddingCard(false);
                  }}
                />
              </Elements>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void startAddCard()}
              disabled={addingCard}
              className={
                paymentMethods.length > 0
                  ? "font-body text-xs text-ink underline"
                  : `${bookingSecondaryBtnClass} mt-2 inline-flex`
              }
            >
              {addingCard
                ? "Preparing…"
                : paymentMethods.length > 0
                  ? "Use a different card"
                  : "Add a payment method"}
            </button>
          )}
        </div>
      )}

      {error ? (
        <p
          className="font-body mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      <div className="font-body mt-6 flex items-start gap-3 text-sm leading-relaxed text-ink">
        <input
          id="booking-policy-agreement"
          type="checkbox"
          required
          checked={policiesAgreed}
          onChange={(event) => setPoliciesAgreed(event.target.checked)}
          className="mt-1 size-4 shrink-0 accent-deep-lavender"
        />
        <div className="min-w-0">
          <label htmlFor="booking-policy-agreement" className="cursor-pointer">
            I have read and agreed to
          </label>{" "}
          <Link
            href="/faq#fees-policies"
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-champagne underline-offset-4 hover:text-deep-lavender"
          >
            Service Policies and Fees
          </Link>
        </div>
      </div>
      <p className="font-body mt-3 text-sm leading-relaxed text-ink">{POLICY_SURCHARGE_TERMS}</p>
      <div aria-live="polite">
        {!loading && selectedPaymentMethodId ? (
          <div className={`${bookingNoticeClass} mt-6`}>
            <p className="font-body text-sm font-semibold text-ink">
              Payment method saved
            </p>
            <p className="font-body mt-1 text-sm leading-relaxed text-ink">
              Your booking hasn’t been submitted yet. Review the date, time,
              and services before submitting.
            </p>
          </div>
        ) : null}
      </div>
      <button
        type="button"
        onClick={handleReviewBooking}
        disabled={loading || savingConsent || !policiesAgreed}
        className={`${bookingPrimaryBtnClass} mt-4 w-full`}
      >
        Review &amp; Submit Booking
      </button>
    </section>
  );
}


/** Customer disclosure. A nonzero rate is supplied only after live approval. */
export function BookingPaymentNotice({ surchargeBasisPoints = 0 }: { surchargeBasisPoints?: number }) {
  const applies = Number.isInteger(surchargeBasisPoints) && surchargeBasisPoints > 0 && surchargeBasisPoints <= 300;
  return (
    <div className="font-body mt-3 max-w-xl space-y-2 text-lg font-normal leading-relaxed text-black md:text-xl">
      <p>A card on file is required to <strong className="font-bold underline decoration-deep-lavender underline-offset-4">secure</strong> your appointment.</p>
      <p>You will <strong className="font-bold underline decoration-deep-lavender underline-offset-4">not</strong> be charged today.</p>
      <p>Payment is due upon completion of your service.</p>
      {applies ? <>
        <p>A <strong className="font-bold underline decoration-deep-lavender underline-offset-4">{surchargeBasisPoints / 100}% credit card surcharge</strong> applies to eligible credit card payments.</p>
        <p>No surcharge applies to <strong className="font-bold underline decoration-deep-lavender underline-offset-4">debit cards, prepaid cards, cash, or Zelle</strong>.</p>
      </> : <p><strong className="font-bold underline decoration-deep-lavender underline-offset-4">Cash, Zelle, debit cards, and prepaid cards</strong> are welcome.</p>}
    </div>
  );
}
