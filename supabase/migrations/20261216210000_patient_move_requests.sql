-- Il paziente che clicca «Modifica» nell'email chiede un altro orario: l'appuntamento
-- resta com'è finché la professionista non accetta (spostandolo) o rifiuta.
--
-- PRIVACY: si salva solo l'orario chiesto, accanto all'appuntamento. Sparisce da solo
-- quando l'appuntamento viene spostato, annullato o eliminato.

ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS move_requested_to timestamptz;

CREATE OR REPLACE FUNCTION public.bookings_clear_move_request()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.status IN ('cancelled', 'declined', 'expired') THEN
    NEW.move_requested_to := NULL;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bookings_clear_move_request() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bookings_clear_move_request ON public.bookings;
CREATE TRIGGER bookings_clear_move_request
  BEFORE UPDATE OF starts_at, status ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bookings_clear_move_request();

-- Rifiuto della richiesta dall'area riservata, che sulla tabella può solo leggere.
-- p_requested: l'orario che la professionista ha visto; se nel frattempo il paziente
-- ne ha chiesto un altro non si tocca nulla e si restituisce false.
CREATE OR REPLACE FUNCTION public.decline_move_request(p_id uuid, p_requested timestamptz)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE public.bookings SET move_requested_to = NULL WHERE id = p_id AND move_requested_to = p_requested;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.decline_move_request(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decline_move_request(uuid, timestamptz) TO authenticated;
