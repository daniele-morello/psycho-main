-- Note organizzative sul paziente, scritte dall'area riservata.
--
-- PRIVACY: solo appunti pratici (orari preferiti, fattura da inviare). Niente
-- contenuti clinici: l'informativa dice che qui non ci sono. Sono legate alla prima
-- prenotazione e si eliminano insieme a lei. Le legge e le scrive solo chi ha ruolo
-- admin e secondo fattore; il pubblico non ha alcun accesso.

CREATE TABLE IF NOT EXISTS public.patient_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings (id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS patient_notes_booking_idx ON public.patient_notes (booking_id);

ALTER TABLE public.patient_notes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.patient_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.patient_notes TO authenticated;
GRANT INSERT (booking_id, body), UPDATE (body) ON TABLE public.patient_notes TO authenticated;

DROP POLICY IF EXISTS "admin_all_patient_notes" ON public.patient_notes;
CREATE POLICY "admin_all_patient_notes"
  ON public.patient_notes FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
