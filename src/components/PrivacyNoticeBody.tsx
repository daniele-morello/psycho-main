// Testo dell'informativa mostrato nel popup del sito. Lo stesso testo è in
// public/informativa-privacy.html: le due copie vanno tenute uguali.
// I punti ancora da verificare sono in docs/privacy-da-completare.md.
//
// La versione «2026-11-24», che descriveva anche la prenotazione online del
// primo colloquio, è nella storia del repository (commit 3af1dba): da
// riprendere se la prenotazione viene riattivata.

const H3 = "font-cormorant text-2xl text-sage-700";
const LINK = "text-sage-700 underline underline-offset-2";

export default function PrivacyNoticeBody() {
  return (
    <article className="space-y-6 text-sm text-stone-700 leading-relaxed">
      <p>
        Questa pagina spiega quali dati personali vengono raccolti da questo sito e per
        gestire gli appuntamenti con la professionista, perché vengono raccolti, chi li
        può vedere, per quanto tempo vengono conservati e quali diritti hai. È scritta
        ai sensi degli articoli 13 e 14 del Regolamento (UE) 2016/679 («GDPR»).
      </p>

      <section className="space-y-2">
        <h3 className={H3}>1. Chi tratta i tuoi dati</h3>
        <p>
          Titolare del trattamento è la Dr.ssa Jerarda Damaris Ceglia, psicologa e
          psicoterapeuta, con studio a Tufara Valle (BN).
        </p>
        <p>
          Per qualsiasi domanda sui tuoi dati puoi scrivere a{" "}
          <a className={LINK} href="mailto:info@jerardaceglia.it">info@jerardaceglia.it</a>.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>2. Quando visiti il sito</h3>
        <p>
          Come succede con qualsiasi sito, quando apri queste pagine il tuo browser
          comunica ai server che le ospitano alcune informazioni tecniche: indirizzo IP,
          tipo di browser e di dispositivo, pagina richiesta, data e ora. Il servizio
          che ospita le pagine (GitHub Pages) può registrarle nei propri log per motivi
          di sicurezza e di funzionamento. La professionista non usa questi dati per
          identificarti.
        </p>
        <p>
          Il sito <strong>non usa cookie</strong>, non usa strumenti di statistica, di
          pubblicità o di tracciamento e non contiene pulsanti dei social network.
          Caratteri e immagini sono caricati dal sito stesso, senza contattare servizi
          esterni. Per questo non ti viene chiesto di accettare cookie.
        </p>
        <p>
          Cliccando sull’indirizzo dello studio si apre Google Maps: solo da quel
          momento, e solo se lo clicchi, vale l’informativa di Google.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>3. Quando compili il modulo di contatto</h3>
        <p>
          Se mandi una richiesta dal modulo di contatto vengono salvati:
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            nome, cognome e indirizzo email;
          </li>
          <li>
            telefono, solo se lo inserisci;
          </li>
          <li>
            il servizio che ti interessa e la modalità preferita (online o in presenza);
          </li>
          <li>
            il messaggio, solo se lo inserisci;
          </li>
          <li>
            la data e l’ora in cui hai confermato di aver letto questa informativa e
            quale versione hai letto;
          </li>
          <li>
            un codice casuale che serve solo a non salvare due volte la stessa richiesta
            se premi due volte «Invia».
          </li>
        </ul>
        <p>
          Sono obbligatori nome, cognome, email, servizio, modalità preferita e la
          conferma di aver letto l’informativa: senza questi dati non è possibile
          rispondere alla richiesta. Gli altri campi sono facoltativi.
        </p>
        <p>
          Per evitare abusi, lo stesso indirizzo email può inviare al massimo cinque
          richieste all’ora. Per contarle il sistema conserva un codice ricavato
          dall’email con una chiave segreta, da cui non si può risalire all’indirizzo.
          Il modulo contiene anche un campo invisibile che serve a riconoscere gli invii
          automatici: se viene compilato, la richiesta viene scartata.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>4. Quando hai un appuntamento</h3>
        <p>
          Se fissi un appuntamento con la professionista, nel sistema vengono salvati:
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            nome e cognome, email e telefono, se li hai forniti. L’email è necessaria
            per le sedute online;
          </li>
          <li>
            giorno, ora e modalità delle sedute (online o in presenza);
          </li>
          <li>
            lo stato dell’appuntamento, per esempio confermato, in attesa di bonifico,
            pagato o annullato;
          </li>
          <li>
            per i pagamenti: importo, scadenza e causale se ti viene chiesto un
            bonifico, modalità (bonifico o contanti) e giorno del pagamento;
          </li>
          <li>
            eventuali note organizzative, per esempio gli orari che preferisci;
          </li>
          <li>
            un codice di riferimento e un codice casuale, usato per i pulsanti descritti
            qui sotto.
          </li>
        </ul>
        <p>
          Questi dati li inserisce la professionista, con le informazioni che le hai
          dato. Nel sistema degli appuntamenti non ci sono note cliniche e non vengono
          salvati i tuoi dati bancari.
        </p>
        <p>
          <strong>Pulsanti «Modifica» e «Annulla».</strong> Alcune email
          sull’appuntamento contengono un link personale per chiedere un altro
          orario, che la professionista deve confermare, o per annullarlo,
          entro il termine indicato nell’email. La pagina che si apre mostra solo data,
          ora, modalità e stato, non il tuo nome, e non usa cookie. Chi ha il link può
          cambiare l’appuntamento: non inoltrare l’email ad altri. A ogni
          richiesta o cambio ricevete un’email sia tu, se hai fornito un indirizzo, sia la professionista.
        </p>
        <p>
          <strong>Bonifico.</strong> La causale proposta contiene le parole «Seduta di
          psicoterapia», la modalità e il tuo nome. La vedono la tua banca, quella della
          professionista e chi può leggere il tuo estratto conto. Se preferisci una
          causale diversa, chiedila prima di pagare.
        </p>
        <p>
          <strong>Sedute online.</strong> Si svolgono di norma su Google Meet; in
          alternativa, se siete d’accordo, su WhatsApp. Per collegarvi il servizio usato
          tratta alcuni tuoi dati, come nome o email dell’account, numero di telefono
          per WhatsApp e dati tecnici della chiamata.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>5. Perché usiamo i tuoi dati</h3>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            <strong>Per risponderti</strong> e, se lo desideri, fissare un primo
            colloquio. La base giuridica è la tua richiesta: misure precontrattuali
            richieste dall’interessato (articolo 6, paragrafo 1, lettera b, del GDPR).
          </li>
          <li>
            <strong>Per mandarti un’email di riepilogo</strong> della richiesta e
            avvisare la professionista che ne è arrivata una, con la stessa base
            giuridica.
          </li>
          <li>
            <strong>Per gestire gli appuntamenti e i pagamenti</strong>: fissarli,
            confermarli, spostarli, annullarli, chiedere e registrare il pagamento e
            scriverti a riguardo. La base giuridica è il rapporto professionale con te
            (articolo 6, paragrafo 1, lettera b).
          </li>
          <li>
            <strong>Per gli obblighi fiscali e professionali</strong> legati alle sedute
            (articolo 6, paragrafo 1, lettera c).
          </li>
          <li>
            <strong>Per proteggere il modulo e la pagina degli appuntamenti</strong>{" "}
            dagli invii ripetuti o automatici. La base giuridica è il legittimo
            interesse a mantenere il servizio sicuro e funzionante (articolo 6,
            paragrafo 1, lettera f).
          </li>
          <li>
            <strong>Per adempiere a obblighi di legge</strong> o, se servisse, per
            tutelare i diritti della professionista in sede giudiziaria (articolo 6,
            paragrafo 1, lettere c e f).
          </li>
        </ul>
        <p>
          I tuoi dati non vengono usati per pubblicità, newsletter o profilazione e non
          vengono venduti né ceduti a terzi.
        </p>
        <p>
          La casella che selezioni prima dell’invio serve a confermare che hai letto
          questa informativa: non è una richiesta di consenso.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>6. Informazioni sulla salute</h3>
        <p>
          Il modulo non chiede informazioni sulla tua salute e ti invitiamo a non
          scriverne nel messaggio: ne parlerete di persona durante il primo colloquio.
        </p>
        <p>
          Se scegli comunque di scriverne, quelle informazioni sono destinate solo alla
          professionista, tenuta al segreto professionale, e vengono usate solo per
          risponderti, in base all’articolo 9, paragrafo 2, lettera h, e paragrafo 3,
          del GDPR. Il testo del messaggio arriva alla professionista anche per email,
          nella casella dello studio, e non viene mai inviato ad altri.
        </p>
        <p>
          Anche il solo fatto di avere un appuntamento con una psicoterapeuta può
          rivelare qualcosa sulla tua salute. Per questo i dati degli appuntamenti sono
          trattati con la stessa riservatezza, per finalità di cura e da una
          professionista tenuta al segreto professionale (articolo 9, paragrafo 2,
          lettera h, e paragrafo 3, del GDPR).
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>7. Come proteggiamo i tuoi dati</h3>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            I dati viaggiano su connessione cifrata e vengono salvati in un database a
            cui il pubblico non può accedere.
          </li>
          <li>
            Le richieste e gli appuntamenti si leggono solo da un’area riservata del
            sito, a cui la professionista accede con password e con un secondo codice
            generato da un’app sul suo telefono. La sessione si chiude da sola dopo 20
            minuti di inattività.
          </li>
          <li>
            Il link per modificare o annullare contiene un codice casuale diverso per
            ogni appuntamento, dopo il termine indicato non permette più cambi e ne
            accetta un numero limitato all’ora.
          </li>
          <li>
            Il testo del tuo messaggio arriva per email solo alla casella dello studio,
            dalla casella stessa; le altre email automatiche contengono solo i dati
            indispensabili.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>8. Chi può vedere i tuoi dati</h3>
        <p>
          I tuoi dati sono usati dalla professionista. Può accedervi anche la persona
          che cura la parte tecnica del sito, autorizzata dalla professionista e tenuta
          alla riservatezza, solo quando serve per farlo funzionare. Ci si avvale
          inoltre di alcuni fornitori, che trattano i dati per conto della
          professionista e solo per il servizio richiesto:
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            <strong>Supabase</strong>: conserva le richieste e gli appuntamenti in un
            database situato nell’Unione Europea (Irlanda). Quando la professionista
            legge o scrive email dall’area riservata, le trasmette da e verso la sua
            casella di posta senza conservarle.
          </li>
          <li>
            <strong>Resend</strong>: invia le email automatiche. Riceve il tuo indirizzo
            email, nome, cognome, il servizio scelto, la modalità preferita e il
            telefono, ma non il testo del messaggio.
          </li>
          <li>
            <strong>Aruba</strong>: gestisce la casella info@jerardaceglia.it, da cui
            partono le risposte e le email sugli appuntamenti e su cui arrivano gli
            avvisi. La nuova richiesta vi arriva completa: dati di contatto, servizio,
            modalità e testo del messaggio. L’avviso di
            un appuntamento spostato o annullato contiene nome, data, ora, modalità e,
            se serve un rimborso, importo e modalità del pagamento. Le email sono
            conservate nei suoi data center in Italia.
          </li>
          <li>
            <strong>GitHub Pages</strong>: ospita le pagine del sito e riceve solo i
            dati tecnici di navigazione descritti al punto 2, non i dati del modulo.
          </li>
        </ul>
        <p>
          Se paghi con bonifico, i dati del pagamento sono trattati anche dalle banche,
          ciascuna secondo la propria informativa. Per calcolare gli orari liberi, il
          sistema legge dal calendario Google della professionista solo quelli occupati,
          senza inviare a Google i tuoi dati.
        </p>
        <p>
          Per le sedute online si usano Google Meet (Google) o WhatsApp (Meta). Questi
          servizi ricevono i dati necessari al collegamento e li trattano anche secondo
          le proprie informative.
        </p>
        <p>
          I dati possono essere comunicati alle autorità solo quando lo richiede la
          legge.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>9. Dati fuori dall’Unione Europea</h3>
        <p>
          Il database con le richieste e gli appuntamenti si trova nell’Unione Europea.
          Alcuni fornitori (Resend, GitHub e, per le sedute online, Google e Meta) sono
          società statunitensi o appartengono a gruppi statunitensi e potrebbero
          trattare dati anche lì. In questi casi il trasferimento avviene con le
          garanzie previste dagli articoli 44 e seguenti del GDPR, come la decisione di
          adeguatezza sul quadro UE-USA per la protezione dei dati o le clausole
          contrattuali standard approvate dalla Commissione europea.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>10. Per quanto tempo conserviamo i dati</h3>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            Le richieste vengono cancellate 6 mesi dopo che la professionista le ha
            segnate come concluse e comunque entro 12 mesi dall’invio. Puoi chiederne la
            cancellazione anche prima.
          </li>
          <li>
            I dati degli appuntamenti e dei pagamenti vengono conservati per 5 anni
            dalla fine del percorso, poi cancellati. I documenti fiscali sono conservati
            per i tempi previsti dalla legge.
          </li>
          <li>
            Le email sugli appuntamenti restano nella casella dello studio per lo stesso
            periodo. L’email con la nuova richiesta viene cancellata dalla casella insieme
            alla richiesta.
          </li>
          <li>
            I codici usati per limitare gli invii ripetuti e i cambi di appuntamento
            servono per un’ora e sono pensati per essere cancellati dopo 48 ore; finché
            la pulizia automatica non sarà attiva possono restare più a lungo, ma non
            permettono di risalire al tuo indirizzo email.
          </li>
          <li>
            I dati tecnici di navigazione restano nei log dei fornitori per i tempi
            stabiliti da loro.
          </li>
        </ul>
        <p>
          Per la documentazione clinica del percorso con la professionista vale
          l’informativa dedicata che ricevi allo studio.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>11. I tuoi diritti</h3>
        <p>
          In ogni momento puoi chiedere:
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            di sapere se trattiamo dati che ti riguardano e di averne una copia;
          </li>
          <li>
            di correggerli o completarli;
          </li>
          <li>
            di cancellarli;
          </li>
          <li>
            di limitarne l’uso;
          </li>
          <li>
            di riceverli in un formato leggibile da un computer (portabilità);
          </li>
          <li>
            di opporti al loro uso, in particolare per i trattamenti basati sul
            legittimo interesse descritti al punto 5.
          </li>
        </ul>
        <p>
          Per esercitare questi diritti basta scrivere all’indirizzo email del punto 1.
          Riceverai una risposta entro un mese, prorogabile nei casi previsti dal GDPR.
        </p>
        <p>
          Le risposte alle richieste sono date dalla professionista. Sono automatici
          solo il controllo degli orari liberi e del termine per spostare o annullare, e
          la liberazione dell’orario se un bonifico non risulta arrivato entro la
          scadenza. Per qualsiasi problema puoi sempre scrivere alla professionista.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>12. Reclamo al Garante</h3>
        <p>
          Se ritieni che i tuoi dati siano trattati in modo non corretto, puoi
          presentare reclamo al Garante per la protezione dei dati personali (Piazza
          Venezia 11, 00187 Roma,{" "}
          <a className={LINK} href="https://www.garanteprivacy.it" rel="noopener noreferrer">www.garanteprivacy.it</a>)
          o all’autorità di controllo del Paese in cui vivi o lavori.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>13. Modifiche a questa informativa</h3>
        <p>
          Questa informativa può essere aggiornata, per esempio se cambiano i servizi
          del sito. La versione in vigore è sempre pubblicata su questa pagina, con la
          data dell’ultimo aggiornamento.
        </p>
        <p>
          Ultimo aggiornamento: 24 dicembre 2026 (versione «2026-12-24»). Insieme a
          ogni richiesta viene salvata la versione dell’informativa letta al momento
          dell’invio.
        </p>
      </section>
    </article>
  );
}
