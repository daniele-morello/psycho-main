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
        Questa pagina spiega quali dati personali raccoglie questo sito, perché
        li raccoglie, chi li può vedere, per quanto tempo vengono conservati e
        quali diritti hai. È scritta ai sensi degli articoli 13 e 14 del
        Regolamento (UE) 2016/679 («GDPR»).
      </p>

      <section className="space-y-2">
        <h3 className={H3}>1. Chi tratta i tuoi dati</h3>
        <p>
          Titolare del trattamento è la Dr.ssa Jerarda Damaris Ceglia,
          psicologa e psicoterapeuta, con studio a Tufara Valle (BN).
        </p>
        <p>
          Per qualsiasi domanda sui tuoi dati puoi scrivere a{" "}
          <a className={LINK} href="mailto:info@jerardaceglia.it">
            info@jerardaceglia.it
          </a>
          .
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>2. Quando visiti il sito</h3>
        <p>
          Come succede con qualsiasi sito, quando apri queste pagine il tuo
          browser comunica ai server che le ospitano alcune informazioni
          tecniche: indirizzo IP, tipo di browser e di dispositivo, pagina
          richiesta, data e ora. Il servizio che ospita le pagine (GitHub Pages)
          può registrarle nei propri log per motivi di sicurezza e di
          funzionamento. La professionista non usa questi dati per
          identificarti.
        </p>
        <p>
          Il sito <strong>non usa cookie</strong>, non usa strumenti di
          statistica, di pubblicità o di tracciamento e non contiene pulsanti
          dei social network. Caratteri e immagini sono caricati dal sito
          stesso, senza contattare servizi esterni. Per questo non ti viene
          chiesto di accettare cookie.
        </p>
        <p>
          Cliccando sull’indirizzo dello studio si apre Google Maps: solo da quel
          momento, e solo se lo clicchi, vale l’informativa di Google.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>3. Quando compili il modulo di contatto</h3>
        <p>Se mandi una richiesta dal modulo di contatto vengono salvati:</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>nome, cognome e indirizzo email;</li>
          <li>telefono, solo se lo inserisci;</li>
          <li>il servizio che ti interessa e la modalità preferita (online o in presenza);</li>
          <li>il messaggio, solo se lo inserisci;</li>
          <li>
            la data e l’ora in cui hai confermato di aver letto questa
            informativa e quale versione hai letto;
          </li>
          <li>
            un codice casuale che serve solo a non salvare due volte la stessa
            richiesta se premi due volte «Invia».
          </li>
        </ul>
        <p>
          Sono obbligatori nome, cognome, email, servizio, modalità preferita e
          la conferma di aver letto l’informativa: senza questi dati non è
          possibile rispondere alla richiesta. Gli altri campi sono facoltativi.
        </p>
        <p>
          Per evitare abusi, lo stesso indirizzo email può inviare al massimo
          cinque richieste all’ora. Per contarle il sistema conserva un codice
          ricavato dall’email con una chiave segreta, da cui non si può risalire
          all’indirizzo. Il modulo contiene anche un campo invisibile che serve
          a riconoscere gli invii automatici: se viene compilato, la richiesta
          viene scartata.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>4. Perché usiamo i tuoi dati</h3>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            <strong>Per risponderti</strong> e, se lo desideri, fissare un primo
            colloquio. La base giuridica è la tua richiesta: misure
            precontrattuali richieste dall’interessato (articolo 6, paragrafo 1,
            lettera b, del GDPR).
          </li>
          <li>
            <strong>Per mandarti un’email di riepilogo</strong> della richiesta
            e avvisare la professionista che ne è arrivata una, con la stessa
            base giuridica.
          </li>
          <li>
            <strong>Per proteggere il modulo</strong> dagli invii ripetuti o
            automatici. La base giuridica è il legittimo interesse a mantenere
            il servizio sicuro e funzionante (articolo 6, paragrafo 1, lettera
            f).
          </li>
          <li>
            <strong>Per adempiere a obblighi di legge</strong> o, se servisse,
            per tutelare i diritti della professionista in sede giudiziaria
            (articolo 6, paragrafo 1, lettere c e f).
          </li>
        </ul>
        <p>
          I tuoi dati non vengono usati per pubblicità, newsletter o
          profilazione e non vengono venduti né ceduti a terzi.
        </p>
        <p>
          La casella che selezioni prima dell’invio serve a confermare che hai
          letto questa informativa: non è una richiesta di consenso.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>5. Informazioni sulla salute</h3>
        <p>
          Il modulo non chiede informazioni sulla tua salute e ti invitiamo a non
          scriverne nel messaggio: ne parlerete di persona durante il primo
          colloquio.
        </p>
        <p>
          Se scegli comunque di scriverne, quelle informazioni vengono lette
          solo dalla professionista, tenuta al segreto professionale, e usate
          solo per risponderti, in base all’articolo 9, paragrafo 2, lettera h,
          e paragrafo 3, del GDPR. Il testo del messaggio non viene copiato
          nelle email automatiche.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>6. Come proteggiamo i tuoi dati</h3>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            I dati viaggiano su connessione cifrata e vengono salvati in un
            database a cui il pubblico non può accedere.
          </li>
          <li>
            Le richieste si leggono solo da un’area riservata del sito, a cui la
            professionista accede con password e con un secondo codice generato
            da un’app sul suo telefono. La sessione si chiude da sola dopo 20
            minuti di inattività.
          </li>
          <li>
            Le email automatiche contengono solo i dati indispensabili: il
            testo del tuo messaggio non viene mai inviato per email.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>7. Chi può vedere i tuoi dati</h3>
        <p>
          I tuoi dati sono letti solo dalla professionista. Per far funzionare
          il sito ci si avvale di alcuni fornitori, che trattano i dati per suo
          conto e solo per il servizio richiesto:
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            <strong>Supabase</strong>: conserva le richieste in un database
            situato nell’Unione Europea (Irlanda). Quando la professionista
            legge o scrive email dall’area riservata, le trasmette da e verso la
            sua casella di posta senza conservarle.
          </li>
          <li>
            <strong>Resend</strong>: invia le email automatiche. Riceve il tuo
            indirizzo email, nome, cognome, il servizio scelto, la modalità
            preferita e il telefono, ma non il testo del messaggio. Per
            l’avviso alla professionista riceve solo nome e cognome.
          </li>
          <li>
            <strong>Aruba</strong>: gestisce la casella info@jerardaceglia.it,
            da cui la professionista ti risponde e su cui riceve l’avviso di
            nuova richiesta, che contiene solo nome e cognome. Le email sono
            conservate nei suoi data center in Italia.
          </li>
          <li>
            <strong>GitHub Pages</strong>: ospita le pagine del sito e riceve
            solo i dati tecnici di navigazione descritti al punto 2, non i dati
            del modulo.
          </li>
        </ul>
        <p>
          I dati possono essere comunicati alle autorità solo quando lo
          richiede la legge.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>8. Dati fuori dall’Unione Europea</h3>
        <p>
          Il database con le richieste si trova nell’Unione Europea. Alcuni
          fornitori (Resend e GitHub) sono società con sede negli Stati
          Uniti e potrebbero trattare dati anche lì. In questi casi il
          trasferimento avviene con le garanzie previste dagli articoli 44 e
          seguenti del GDPR, come la decisione di adeguatezza sul quadro UE-USA
          per la protezione dei dati o le clausole contrattuali standard
          approvate dalla Commissione europea.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>9. Per quanto tempo conserviamo i dati</h3>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            Le richieste vengono cancellate 6 mesi dopo che la professionista le
            ha segnate come concluse e comunque entro 12 mesi dall’invio. Puoi
            chiederne la cancellazione anche prima.
          </li>
          <li>
            I codici usati per limitare gli invii ripetuti servono per un’ora e
            sono pensati per essere cancellati dopo 48 ore; finché la pulizia
            automatica non sarà attiva possono restare più a lungo, ma non
            permettono di risalire al tuo indirizzo email.
          </li>
          <li>
            I dati tecnici di navigazione restano nei log dei fornitori per i
            tempi stabiliti da loro.
          </li>
        </ul>
        <p>
          Se dalla richiesta nasce un percorso con la professionista, i dati
          necessari vengono conservati per i tempi previsti dalla legge e dal
          codice deontologico, con un’informativa dedicata che riceverai allo
          studio.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>10. I tuoi diritti</h3>
        <p>In ogni momento puoi chiedere:</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>di sapere se trattiamo dati che ti riguardano e di averne una copia;</li>
          <li>di correggerli o completarli;</li>
          <li>di cancellarli;</li>
          <li>di limitarne l’uso;</li>
          <li>di riceverli in un formato leggibile da un computer (portabilità);</li>
          <li>
            di opporti al loro uso, in particolare per i trattamenti basati sul
            legittimo interesse descritti al punto 4.
          </li>
        </ul>
        <p>
          Per esercitare questi diritti basta scrivere all’indirizzo email del
          punto 1. Riceverai una risposta entro un mese, prorogabile nei casi
          previsti dal GDPR.
        </p>
        <p>
          Il sito non prende decisioni automatiche che ti riguardano: tutte le
          risposte sono date dalla professionista.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>11. Reclamo al Garante</h3>
        <p>
          Se ritieni che i tuoi dati siano trattati in modo non corretto, puoi
          presentare reclamo al Garante per la protezione dei dati personali
          (Piazza Venezia 11, 00187 Roma,{" "}
          <a className={LINK} href="https://www.garanteprivacy.it" rel="noopener noreferrer">
            www.garanteprivacy.it
          </a>
          ) o all’autorità di controllo del Paese in cui vivi o lavori.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className={H3}>12. Modifiche a questa informativa</h3>
        <p>
          Questa informativa può essere aggiornata, per esempio se cambiano i
          servizi del sito. La versione in vigore è sempre pubblicata su questa
          pagina, con la data dell’ultimo aggiornamento.
        </p>
        <p>
          Ultimo aggiornamento: 16 dicembre 2026 (versione «2026-12-16»). Insieme
          a ogni richiesta viene salvata la versione dell’informativa letta al
          momento dell’invio.
        </p>
      </section>
    </article>
  );
}
