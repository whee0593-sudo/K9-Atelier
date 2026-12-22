BEGIN;
-- An affirmative agreement is tied to a particular saved card and policy version.
-- Never backfill or infer consent from a saved card or a previous booking.
CREATE TABLE public.policy_card_surcharge_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  payment_method_id uuid NOT NULL,
  stripe_payment_method_id text NOT NULL,
  card_brand text NOT NULL,
  policy_version text NOT NULL,
  terms_text text NOT NULL,
  max_basis_points integer NOT NULL CHECK (max_basis_points BETWEEN 1 AND 300),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE INDEX policy_card_surcharge_consent_lookup ON public.policy_card_surcharge_consents
  (customer_id, payment_method_id, policy_version, accepted_at DESC);
ALTER TABLE public.policy_card_surcharge_consents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.policy_card_surcharge_consents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.policy_card_surcharge_consents TO service_role;

-- Freeze the exact previously disclosed principal and surcharge BEFORE submitting to Stripe.
-- A retry must reuse the record for that Stripe idempotency key; settlement never consults today's rate.
CREATE TABLE public.policy_fee_surcharge_disclosures (
  stripe_idempotency_key text PRIMARY KEY,
  claim_id uuid NOT NULL REFERENCES public.policy_fee_claims(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  consent_id uuid NOT NULL REFERENCES public.policy_card_surcharge_consents(id) ON DELETE CASCADE,
  payment_method_id uuid NOT NULL,
  stripe_payment_method_id text NOT NULL,
  principal_cents integer NOT NULL CHECK (principal_cents >= 50),
  surcharge_cents integer NOT NULL CHECK (surcharge_cents > 0 AND surcharge_cents::bigint * 10000 <= principal_cents::bigint * 300),
  actor_id uuid NOT NULL,
  disclosure_channel text NOT NULL CHECK (disclosure_channel IN ('customer_confirmation','staff_confirmed_notice')),
  disclosed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.policy_fee_surcharge_disclosures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.policy_fee_surcharge_disclosures FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.policy_fee_surcharge_disclosures TO service_role;
COMMIT;
