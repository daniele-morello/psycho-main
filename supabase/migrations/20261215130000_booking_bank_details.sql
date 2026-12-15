-- Coordinate usate per una singola richiesta di bonifico.
--
-- Partono da quelle di booking_settings, ma la professionista può cambiarle al
-- momento. Restano sulla prenotazione così un reinvio usa sempre le stesse.
-- null = valgono quelle delle impostazioni.
--
-- PRIVACY: sono le coordinate della professionista, nessun dato del paziente.

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS bank_holder text
    CHECK (bank_holder IS NULL OR char_length(bank_holder) BETWEEN 2 AND 100),
  ADD COLUMN IF NOT EXISTS bank_iban text
    CHECK (bank_iban IS NULL OR bank_iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$');
