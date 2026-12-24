# Informativa privacy: cosa resta da verificare

Promemoria interno, non pubblicato nel sito. L'informativa pubblica
(`src/components/PrivacyNoticeBody.tsx` e `public/informativa-privacy.html`,
da tenere uguali) è scritta per il paziente; i dubbi aperti stanno qui.

Versione in vigore nel codice: **2026-12-24** (modulo «Chiedo informazioni», appuntamenti,
note organizzative, pagamenti, pulsanti «Modifica» e «Annulla», sedute online, richiesta
completa via email alla casella dello studio).

## Dati dello studio

- [x] Sede: sul sito si indica solo la località «Tufara Valle (BN)», per scelta
      (15/12/2026).
- [x] Telefono: inserito quello vero in contatti e fondo pagina (15/12/2026).
- [x] Albo: «Iscritta all'Albo degli Psicoterapeuti della Campania n. 9501-A» (14/12/2026, testo cambiato il 24/12/2026).
- [x] Partita IVA: inserita in fondo alla pagina (15/12/2026).
- [ ] PEC, se c'è e se si vuole indicarla.
- [x] Ritratto in «Chi sono»: sostituito il 3/12/2026 con la foto della
      dottoressa (`public/images/ritratto.jpg`, 900×1200, senza metadati).

## Scelte da far confermare (consulente privacy o Ordine)

- [ ] Basi giuridiche scritte al punto 4: articolo 6.1.b per rispondere e per le
      email, 6.1.f per il limite di invii, 6.1.c/f per obblighi di legge e difesa.
- [ ] Dati sulla salute scritti spontaneamente nel messaggio: articolo 9.2.h e
      9.3 (finalità di cura, segreto professionale).
- [ ] Tempi di conservazione delle richieste: 6 mesi dalla chiusura, massimo 12.
- [ ] Richiesta completa via email (scelta dello studio, 24/12/2026): dal modulo arriva a
      info@ anche il testo del messaggio, che può contenere dati sulla salute. Passa da
      Supabase ad Aruba, non da Resend. Va cancellata dalla casella insieme alla
      richiesta (a mano) e la legge chiunque acceda alla casella: servono verifica in
      due passaggi su Aruba e conferma del consulente.

## Fornitori

- [ ] Contratti di trattamento dati (DPA) con Supabase, Resend, Google, GitHub.
- [ ] Trasferimenti negli USA: verificare per ciascun fornitore se è nel
      Data Privacy Framework UE-USA o se usa le clausole contrattuali standard
      (in particolare Resend). Con il dominio, scegliere la regione UE di Resend.
- [ ] Tempi di conservazione dei log tecnici di GitHub Pages e Supabase.

## Tecnico

- [ ] Pulizia automatica dei codici del limite di invii dopo 48 ore (oggi c'è la
      funzione nel database ma non parte da sola).
- [ ] Cancellazione automatica delle richieste scadute (oggi la fa la
      professionista dall'area riservata).
- [ ] Supabase gratuito va in pausa dopo circa una settimana senza attività: in
      pausa il modulo contatti non salva le richieste.

## Appuntamenti inseriti dalla dottoressa

Dalla versione 2026-12-16b l'informativa del sito copre gli appuntamenti. Restano da fare:

- [ ] Informativa per i pazienti da consegnare in studio: il sito la cita.
- [ ] Autorizzazione scritta per chi cura la parte tecnica.
- [ ] Account Google adatto per Meet e idoneità di WhatsApp per le sedute.
- [ ] Cancellazione dopo 5 anni dalla fine del percorso: oggi è a mano, anche per
      le email nella casella dello studio.

Note precedenti, utili per l'informativa dello studio:

- [ ] Dal 3/12/2026 la dottoressa inserisce gli appuntamenti dall'area riservata
      («Nuovo appuntamento»): nome, cognome, email, telefono facoltativo, data,
      ora e modalità finiscono su Supabase (UE). L'informativa del sito non li
      copre: vanno indicati nell'informativa per i pazienti consegnata allo
      studio (strumenti usati: Supabase; se collegato, Google Calendar con soli
      codici; Gmail per le email; banca per i bonifici).
- [ ] Scheda «Pazienti» (14/12/2026): elenco ricavato dagli appuntamenti già
      salvati (contatti, sedute, stato del pagamento), nessun dato copiato e
      nessuna nota clinica. Essere paziente di una psicoterapeuta è già un dato
      sulla salute: indicarla nell'informativa consegnata allo studio e nel
      registro dei trattamenti.
- [x] Conservazione degli appuntamenti: 5 anni dalla fine del percorso, da
      verificare con l'Ordine (oggi restano finché non
      vengono eliminati dall'archivio o dalla scheda «Pazienti»).
- [ ] Causale del bonifico (scelta dello studio, 16/12/2026): «Seduta di
      psicoterapia in presenza/online Nome Cognome». Banca ed estratti conto
      mostrano quindi un dato sulla salute: indicarlo nell'informativa consegnata
      ai pazienti.
- [ ] Email agli appuntamenti inviate dall'area riservata (16/12/2026): passano da
      Supabase alla casella Aruba; il testo non viene salvato, una copia resta
      tra le inviate di info@jerardaceglia.it.
- [ ] Scheda «Posta» (16/12/2026): la casella info@ si legge e si scrive dall'area
      riservata. Le email passano da Supabase e non vengono salvate. Chi ha accesso
      all'area riservata legge tutta la posta: vale anche per i prossimi accessi.
- [ ] Note nella scheda del paziente (16/12/2026): solo appunti organizzativi, mai
      contenuti clinici. Le legge chi ha accesso all'area riservata e fanno parte
      dei dati di cui il paziente può chiedere copia: indicarle anche
      nell'informativa consegnata in studio.
- [ ] Tab «Accessi» (16/12/2026): l'informativa del sito dice che i dati sono
      letti solo dalla professionista e che è lei ad accedere all'area riservata.
      Prima di dare l'accesso a un'altra persona: autorizzazione scritta e nuova
      versione dell'informativa (punti 5, 6 e 7).

## Se si riattiva la prenotazione online

- [ ] Riprendere l'informativa «2026-11-24» (commit 3af1dba), che descrive
      prenotazioni, sedute successive, bonifico e calendario, e riscriverla con
      lo stesso stile di questa.
- [ ] Ripubblicare la funzione `book` dal repository (su Supabase oggi c'è una
      versione che risponde solo «non disponibile»).
