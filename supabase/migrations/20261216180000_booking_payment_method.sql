-- Come è stata pagata una seduta: bonifico o contanti.
--
-- null = non pagata, oppure pagata prima che esistesse questa scelta.
-- Il giorno del pagamento resta in paid_at.
--
-- PRIVACY: solo la modalità, nessun dato del conto di chi paga; si elimina insieme
-- alla seduta. Valgono le stesse regole di accesso (RLS).

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS payment_method text
    CHECK (payment_method IS NULL OR payment_method IN ('bonifico', 'contanti'));
