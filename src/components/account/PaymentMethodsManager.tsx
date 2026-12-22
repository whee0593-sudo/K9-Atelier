"use client";
import { PolicySurchargeAuthorization } from "@/components/account/PolicySurchargeAuthorization";

import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  createPaymentSetupIntent,
  deleteCustomerPaymentMethod,
  fetchCustomerPaymentMethods,
  savePaymentSetupIntent,
} from "@/lib/payments/client";
import { customerCardWallets, customerPaymentMethodOrder, manualCardWallets } from "@/lib/payments/card-wallets";
import {
  formatPaymentMethodLabel,
  type PaymentMethodRecord,
} from "@/lib/payments/types";
import { AccountSetupNotice } from "@/components/account/AccountSetupNotice";

const stripePromiseCache = new Map<string, Promise<Stripe | null>>();

function stripePromiseFor(publishableKey: string) {
  const existing = stripePromiseCache.get(publishableKey);
  if (existing) return existing;
  const promise = loadStripe(publishableKey, { locale: "en" });
  stripePromiseCache.set(publishableKey, promise);
  return promise;
}

function AddCardForm({
  clientSecret,
  onSaved,
  onCancel,
  returnUrl,
  saveSetupIntent = savePaymentSetupIntent,
  allowWallets = false,
  bookingCardCopy = false,
  submitLabel = "Save Card",
  beforeSave,
}: {
  clientSecret: string;
  onSaved: (method: PaymentMethodRecord) => void;
  onCancel: () => void;
  returnUrl?: string;
  saveSetupIntent?: (setupIntentId: string) => Promise<PaymentMethodRecord>;
  allowWallets?: boolean;
  bookingCardCopy?: boolean;
  submitLabel?: string;
  beforeSave?: () => boolean;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit() {
    if (!stripe || !elements) return;
    if (beforeSave && !beforeSave()) return;
    setSubmitting(true);
    setError(null);
    try {
      const { error: submitError } = await elements.submit();
      if (submitError) {
        setError(submitError.message ?? "Please complete the card details.");
        return;
      }

      const confirmation = stripe.confirmSetup({
        elements,
        clientSecret,
        redirect: "if_required",
        confirmParams: {
          return_url: returnUrl ?? `${window.location.origin}/account/payment`,
        },
      });
      const timeout = new Promise<never>((_, reject) => {
        window.setTimeout(() => {
          reject(
            new Error(
              "Card verification is taking too long. Please cancel and try again.",
            ),
          );
        }, 40000);
      });
      const { error: confirmError, setupIntent } = await Promise.race([
        confirmation,
        timeout,
      ]);
      if (confirmError) {
        setError(confirmError.message ?? "This card could not be verified.");
        return;
      }
      if (!setupIntent?.id || setupIntent.status !== "succeeded") {
        setError("This card could not be verified. Please try again.");
        return;
      }
      const method = await saveSetupIntent(setupIntent.id);
      onSaved(method);
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "This card could not be saved.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {bookingCardCopy ? (
        <div className="space-y-2">
          <p className="font-body text-sm font-medium text-ink">
            Payment Preference
          </p>
          <p className="font-body text-base leading-relaxed text-ink">
            Cash, Zelle, or debit card payments are preferred upon completion of your service. Your card is securely saved as a backup.
          </p>
        </div>
      ) : null}
      {allowWallets && !bookingCardCopy ? (
        <p className="text-sm text-text-muted">
          On your phone, Apple Pay or Google Pay can save this card. You will
          not be charged now.
        </p>
      ) : null}
      <PaymentElement
        options={{
          wallets: allowWallets ? customerCardWallets : manualCardWallets,
          ...(allowWallets && bookingCardCopy
            ? { paymentMethodOrder: customerPaymentMethodOrder }
            : {}),
        }}
      />
      {error && (
        <p className="text-sm text-red-800" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => void handleSubmit()}
          disabled={submitting || !stripe}
          className="rounded-xl bg-gold px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
        >
          {submitting ? "Verifying…" : submitLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl border border-lavender px-4 py-2 text-sm text-text-muted"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export function PaymentMethodsManager({
  fromAccountSetup = false,
}: {
  fromAccountSetup?: boolean;
} = {}) {
  const [methods, setMethods] = useState<PaymentMethodRecord[]>([]);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState<{
    clientSecret: string;
    publishableKey: string;
  } | null>(null);
  const [adding, setAdding] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchCustomerPaymentMethods();
      setMethods(result.methods);
      setConfigured(result.configured);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not load saved cards.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const stripePromise = useMemo(
    () => (setup ? stripePromiseFor(setup.publishableKey) : null),
    [setup],
  );

  async function startAddCard() {
    setAdding(true);
    setError(null);
    try {
      const next = await createPaymentSetupIntent();
      setSetup(next);
    } catch (startError) {
      setError(
        startError instanceof Error
          ? startError.message
          : "Card setup is not available yet.",
      );
      setAdding(false);
    }
  }

  async function removeCard(id: string) {
    if (!window.confirm("Remove this card from your account?")) return;
    setError(null);
    try {
      await deleteCustomerPaymentMethod(id);
      setMethods((current) => current.filter((method) => method.id !== id));
    } catch (removeError) {
      setError(
        removeError instanceof Error
          ? removeError.message
          : "Could not remove this card.",
      );
    }
  }

  if (loading) {
    return <p className="text-sm text-text-muted">Loading saved cards…</p>;
  }

  return (
    <div className="space-y-4">
      {fromAccountSetup ? <AccountSetupNotice step="payment" /> : null}
      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          {error}
        </p>
      )}

      {!configured && (
        <p className="rounded-xl border border-lavender/40 bg-lavender-light/30 px-4 py-3 text-sm text-text-muted">
          Online card setup is not available yet. Please contact the Atelier to
          save a payment method.
        </p>
      )}

      {methods.length === 0 && !setup ? (
        <div className="rounded-xl border border-dashed border-lavender/50 bg-lavender-light/30 px-4 py-8 text-center text-sm text-text-muted">
          {fromAccountSetup
            ? "No saved cards yet. Add a card on file. You are not charged now."
            : "No saved cards yet. Add a card before you reserve an appointment."}
        </div>
      ) : (
        <ul className="space-y-3">
          {methods.map((method) => (
            <li
              key={method.id}
              className="flex items-center justify-between gap-4 rounded-xl border border-lavender/40 bg-cream px-4 py-3"
            >
              <div>
                <p className="text-sm text-text">{formatPaymentMethodLabel(method)}</p>
                {method.isDefault && (
                  <p className="mt-1 text-xs text-text-muted">Default</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void removeCard(method.id)}
                className="text-xs text-text-muted underline"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {setup && stripePromise ? (
        <div className="rounded-xl border border-lavender/40 bg-cream p-4">
          <p className="mb-4 text-sm font-medium text-gold-dark">Add a card</p>
          <Elements
            stripe={stripePromise}
            options={{
              clientSecret: setup.clientSecret,
              locale: "en",
              appearance: { theme: "stripe" },
            }}
          >
            <AddCardForm
              allowWallets
              clientSecret={setup.clientSecret}
              onSaved={(method) => {
                setMethods((current) => {
                  if (current.some((item) => item.id === method.id)) {
                    return current.map((item) =>
                      item.id === method.id ? method : item,
                    );
                  }
                  return [...current, method];
                });
                setSetup(null);
                setAdding(false);
              }}
              onCancel={() => {
                setSetup(null);
                setAdding(false);
              }}
            />
          </Elements>
        </div>
      ) : (
        configured && (
          <button
            type="button"
            onClick={() => void startAddCard()}
            disabled={adding}
            className="rounded-xl border border-dashed border-gold/50 px-4 py-2 text-sm font-medium text-gold-dark disabled:opacity-60"
          >
            {adding ? "Preparing…" : "+ Add a card"}
          </button>
        )
      )}
      <PolicySurchargeAuthorization methods={methods} />
    </div>
  );
}

export { AddCardForm, stripePromiseFor };

