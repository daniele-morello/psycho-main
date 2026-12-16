-- Causale modificata a mano per una singola richiesta di bonifico.
--
-- null = causale automatica («Seduta di psicoterapia ... Nome Cognome»), composta
-- al momento senza salvarla. Si salva solo quella cambiata, così l'email, il
-- reinvio e il promemoria «causale da cercare» riportano la stessa.
--
-- PRIVACY: può contenere il nome del paziente, già presente nella prenotazione;
-- si elimina insieme a lei. Valgono le stesse regole di accesso (RLS).

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS bank_reason text
    CHECK (bank_reason IS NULL OR char_length(bank_reason) BETWEEN 1 AND 140);
