-- Email facoltativa per gli appuntamenti in presenza inseriti dalla professionista.
--
-- Nome e cognome restano sempre obbligatori; l'email solo se la seduta è online.
-- Per le prenotazioni arrivate dal sito e per le sedute successive non cambia
-- nulla. Le righe esistenti non vengono modificate.
--
-- PRIVACY: si può registrare un dato in meno, nessuno in più.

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
    AND name IS NOT NULL AND surname IS NOT NULL
    AND (email IS NOT NULL OR mode = 'in_presenza'))
  OR
  -- seduta successiva: niente dati propri, li prende dalla prima prenotazione
  (first_booking_id IS NOT NULL
    AND name IS NULL AND surname IS NULL AND email IS NULL AND phone IS NULL
    AND idempotency_key IS NULL AND first_booking_id <> id)
);
