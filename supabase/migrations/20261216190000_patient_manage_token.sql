-- Codice segreto di ogni appuntamento, usato dai pulsanti «Modifica» e «Annulla»
-- nelle email al paziente (funzione patient-booking).
--
-- Fino a quante ore prima si può fare è in booking_settings.refund_notice_hours,
-- lo stesso termine del rimborso: si cambia in «Pagamento e disdetta».
--
-- PRIVACY: è un valore casuale (uuid v4), non contiene dati del paziente. Chi lo
-- possiede vede solo data, ora e modalità di quell'appuntamento. Si elimina insieme
-- alla seduta. Il pubblico non può leggere la tabella: valgono le stesse regole (RLS).

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS manage_token uuid NOT NULL DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS bookings_manage_token_key ON public.bookings (manage_token);
