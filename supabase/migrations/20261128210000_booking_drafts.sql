BEGIN;

CREATE TABLE public.booking_drafts (
  token_hash text PRIMARY KEY,
  origin_hash text NOT NULL,
  customer_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  fields jsonb NOT NULL DEFAULT '{}',
  revision integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
  completed_at timestamptz,
  CHECK (jsonb_typeof(fields) = 'object'),
  CHECK (token_hash ~ '^[a-f0-9]{64}$' AND origin_hash ~ '^[a-f0-9]{64}$')
);
CREATE INDEX booking_drafts_expires_at_idx ON public.booking_drafts (expires_at);
CREATE INDEX booking_drafts_origin_created_idx ON public.booking_drafts (origin_hash, created_at);

ALTER TABLE public.booking_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_drafts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.booking_drafts TO service_role;

CREATE FUNCTION public.open_booking_draft(p_token_hash text, p_origin_hash text, p_customer_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_origin_hash, 271));
  IF (SELECT count(*) FROM public.booking_drafts
      WHERE origin_hash = p_origin_hash AND created_at > now() - interval '1 hour') >= 30 THEN
    RETURN false;
  END IF;
  INSERT INTO public.booking_drafts (token_hash, origin_hash, customer_id)
    VALUES (p_token_hash, p_origin_hash, p_customer_id);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.open_booking_draft(text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.open_booking_draft(text, text, uuid) TO service_role;

COMMIT;
