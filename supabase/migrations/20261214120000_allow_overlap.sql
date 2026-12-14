-- Appuntamenti in un orario già occupato.
--
-- La professionista può fissare una seduta dove c'è già un'altra prenotazione,
-- dopo l'avviso dell'area riservata. Queste righe hanno allow_overlap = true e
-- restano fuori dal vincolo che impedisce le sovrapposizioni. Per tutte le altre
-- il vincolo resta uguale; la funzione manage-booking controlla comunque prima
-- tutte le prenotazioni attive.
--
-- PRIVACY: nessun dato personale in più, solo un sì/no sull'orario.

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS allow_overlap boolean NOT NULL DEFAULT false;

ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS bookings_no_overlap;
ALTER TABLE public.bookings ADD CONSTRAINT bookings_no_overlap
  EXCLUDE USING gist (tstzrange(starts_at, ends_at, '[)') WITH &&)
  WHERE (status IN ('pending', 'proposed', 'awaiting_payment', 'confirmed', 'paid') AND NOT allow_overlap);
