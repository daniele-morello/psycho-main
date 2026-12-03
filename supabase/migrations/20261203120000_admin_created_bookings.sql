-- Appuntamenti inseriti dalla professionista dall'area riservata.
--
-- Dal 3/12/2026 i pazienti non prenotano più dal sito: la prima prenotazione
-- la crea la professionista («Nuovo appuntamento»), dopo averne parlato con il
-- paziente. Per queste righe non ci sono la casella dell'informativa del sito,
-- la dichiarazione di maggiore età né il codice anti doppio invio: l'informativa
-- la riceve allo studio. Le sedute successive restano collegate come prima.
--
-- PRIVACY: si salvano solo nome, cognome, email e telefono facoltativo, come
-- per le prenotazioni dal sito. Nessun campo note o motivo.

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS created_by_admin boolean NOT NULL DEFAULT false;

ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS bookings_patient_data;
ALTER TABLE public.bookings ADD CONSTRAINT bookings_patient_data CHECK (
  -- prima prenotazione arrivata dal sito
  (first_booking_id IS NULL AND NOT created_by_admin
    AND name IS NOT NULL AND surname IS NOT NULL AND email IS NOT NULL
    AND adult_confirmed IS NOT NULL AND privacy_version IS NOT NULL
    AND privacy_accepted_at IS NOT NULL AND idempotency_key IS NOT NULL
    AND confirm_deadline IS NOT NULL)
  OR
  -- prima prenotazione inserita dalla professionista
  (first_booking_id IS NULL AND created_by_admin
    AND name IS NOT NULL AND surname IS NOT NULL AND email IS NOT NULL)
  OR
  -- seduta successiva: niente dati propri, li prende dalla prima prenotazione
  (first_booking_id IS NOT NULL
    AND name IS NULL AND surname IS NULL AND email IS NULL AND phone IS NULL
    AND idempotency_key IS NULL AND first_booking_id <> id)
);
