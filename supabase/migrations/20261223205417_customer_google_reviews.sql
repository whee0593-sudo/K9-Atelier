BEGIN;

CREATE TABLE IF NOT EXISTS public.customer_google_reviews (
  customer_id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE
);

ALTER TABLE public.customer_google_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_google_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.customer_google_reviews TO service_role;

COMMIT;
