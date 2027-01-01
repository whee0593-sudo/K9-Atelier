BEGIN;

-- One source per appointment, with submission_id shared by grouped dog bookings.
-- No customer identity, raw click ID, IP address, or full referring URL is copied.
CREATE TABLE IF NOT EXISTS public.booking_attribution (
  appointment_id uuid PRIMARY KEY REFERENCES public.appointments(id) ON DELETE CASCADE,
  submission_id uuid NOT NULL,
  channel text NOT NULL CHECK (channel IN ('google_ads','google_business_profile','google_search','other_paid','social','organic_search','email','referral','direct','tagged_other')),
  source text CHECK (char_length(source) <= 64),
  medium text CHECK (char_length(medium) <= 64),
  campaign text CHECK (char_length(campaign) <= 100),
  content text CHECK (char_length(content) <= 100),
  term text CHECK (char_length(term) <= 100),
  referrer_host text CHECK (char_length(referrer_host) <= 253),
  google_click_id_kind text CHECK (google_click_id_kind IN ('gclid','gbraid','wbraid')),
  customer_kind text NOT NULL CHECK (customer_kind IN ('first_recorded','returning','unknown')),
  captured_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_attribution_submission_idx
  ON public.booking_attribution(submission_id);
ALTER TABLE public.booking_attribution ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.booking_attribution FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.booking_attribution TO service_role;
COMMENT ON TABLE public.booking_attribution IS
  'First-party last non-direct website booking source; join appointments for live status. Count distinct submission_id (not dog appointment rows).';
COMMIT;
