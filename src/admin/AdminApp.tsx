import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  Banknote,
  CalendarCheck,
  CalendarDays,
  CalendarOff,
  CalendarSearch,
  Clock,
  KeyRound,
  Loader2,
  LockKeyhole,
  LogOut,
  Mail as MailIcon,
  MessageSquareText,
  Settings as SettingsIcon,
  ShieldCheck,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import Requests from "@/admin/Requests";
import Settings from "@/admin/Settings";
import Blocks from "@/admin/Blocks";
import Availability from "@/admin/Availability";
import Payment from "@/admin/Payment";
import Admins from "@/admin/Admins";
import Bookings, { type BookingFocus } from "@/admin/Bookings";
import CalendarView from "@/admin/CalendarView";
import Mail from "@/admin/Mail";
import Patients from "@/admin/Patients";
import { PatientColors, patientColors } from "@/admin/patientColors";
import { bookingTodo, supabaseApi, type RequestsApi } from "@/admin/api";

const IDLE_LIMIT_MS = 20 * 60 * 1000;
const MIN_PASSWORD = 12;
const REFRESH_MS = 2 * 60 * 1000;

// Indirizzo a cui riporta il link dell'email di recupero password.
const recoveryRedirect = () => `${window.location.origin}${import.meta.env.BASE_URL}admin.html`;

// Il link di recupero riporta qui con i dati della sessione nell'hash
// (#access_token=...&refresh_token=...&type=recovery) oppure con un errore.
function readRecoveryHash(): { access: string; refresh: string } | { error: true } | null {
  const hash = window.location.hash.slice(1);
  if (!hash) return null;
  const params = new URLSearchParams(hash);
  const access = params.get("access_token");
  const refresh = params.get("refresh_token");
  // "invite": primo accesso di una persona aggiunta dal tab «Accessi».
  if (["recovery", "invite"].includes(params.get("type") ?? "") && access && refresh) return { access, refresh };
  if (params.get("error") || params.get("error_code")) return { error: true };
  return null;
}

// Letto una sola volta all'apertura della pagina; poi il token viene tolto
// subito dalla barra degli indirizzi (e dalla cronologia).
const initialRecovery = readRecoveryHash();
if (initialRecovery) window.history.replaceState(null, "", window.location.pathname + window.location.search);

type Stage =
  | { kind: "loading" }
  | { kind: "signedOut"; notice?: string }
  | { kind: "forgot" }
  | { kind: "enroll"; factorId: string; qr: string; secret: string }
  | { kind: "challenge"; factorId: string }
  | { kind: "ready" };

const inputClass =
  "w-full px-4 py-3 rounded-lg border border-stone-300 bg-white text-stone-800 focus:outline-none focus:border-sage-500 focus:ring-2 focus:ring-sage-200";
const buttonClass =
  "w-full px-5 py-3 rounded-full bg-sage-700 text-white text-sm hover:bg-sage-800 disabled:opacity-60 flex items-center justify-center gap-2";

function Card({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-sm border border-stone-200 p-8">
        {children}
      </div>
    </div>
  );
}

export function AdminApp({ client }: { client: SupabaseClient }) {
  const [stage, setStage] = useState<Stage>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recovering, setRecovering] = useState(false);
  const api = useMemo(() => supabaseApi(client), [client]);

  const signOut = useCallback(
    async (notice?: string) => {
      setRecovering(false);
      await client.auth.signOut().catch(() => undefined);
      setStage({ kind: "signedOut", notice });
    },
    [client],
  );

  const resolve = useCallback(async () => {
    const { data: sessionData } = await client.auth.getSession();
    const session = sessionData.session;
    if (!session) return setStage({ kind: "signedOut" });

    // Il ruolo lo imposta solo il server (app_metadata). Lo stesso controllo,
    // con il secondo fattore, è ripetuto nel database a ogni lettura.
    if (session.user.app_metadata?.role !== "admin") {
      return signOut("Questo account non ha accesso all'area riservata.");
    }

    const { data: aal } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === "aal2") return setStage({ kind: "ready" });

    const { data: factors, error: factorsError } = await client.auth.mfa.listFactors();
    if (factorsError) return signOut("Errore nel controllo del secondo fattore. Riprova.");
    const verified = factors.totp.find((f) => f.status === "verified");
    if (verified) return setStage({ kind: "challenge", factorId: verified.id });

    // Primo accesso: si configura l'app di autenticazione. Le configurazioni
    // lasciate a metà vengono rimosse prima di crearne una nuova.
    for (const f of factors.all.filter((f) => f.status === "unverified")) {
      await client.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data: enrolled, error: enrollError } = await client.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "Area riservata",
    });
    if (enrollError || !enrolled) {
      return signOut("Non è stato possibile configurare il secondo fattore.");
    }
    setStage({
      kind: "enroll",
      factorId: enrolled.id,
      qr: enrolled.totp.qr_code,
      secret: enrolled.totp.secret,
    });
  }, [client, signOut]);

  // Arrivo dal link dell'email di recupero: si apre la sessione, si toglie il
  // token dalla barra degli indirizzi e, dopo il secondo fattore, si chiede la
  // nuova password.
  useEffect(() => {
    const run = async () => {
      const recovery = initialRecovery;
      if (recovery && "error" in recovery) {
        return setStage({ kind: "signedOut", notice: "Il link non è valido o è scaduto. Chiedine uno nuovo." });
      }
      if (recovery) {
        const { error: sessionError } = await client.auth.setSession({
          access_token: recovery.access,
          refresh_token: recovery.refresh,
        });
        if (sessionError) {
          return setStage({ kind: "signedOut", notice: "Il link non è valido o è scaduto. Chiedine uno nuovo." });
        }
        setRecovering(true);
      }
      await resolve();
    };
    void run();
  }, [client, resolve]);

  const handleForgot = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") || "").trim();
    setBusy(true);
    setError("");
    await client.auth.resetPasswordForEmail(email, { redirectTo: recoveryRedirect() }).catch(() => undefined);
    setBusy(false);
    // Stesso messaggio in ogni caso: non dice se l'indirizzo è registrato.
    setStage({
      kind: "signedOut",
      notice:
        "Se l'indirizzo è quello dell'area riservata, riceverai un'email con un link per scegliere una nuova password. Il link vale per poco tempo: aprilo da questo dispositivo.",
    });
  };

  const handleNewPassword = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const password = String(form.get("password") || "");
    const repeat = String(form.get("repeat") || "");
    if (password.length < MIN_PASSWORD) return setError(`La password deve avere almeno ${MIN_PASSWORD} caratteri.`);
    if (password !== repeat) return setError("Le due password non coincidono.");
    setBusy(true);
    setError("");
    const { error: updateError } = await client.auth.updateUser({ password });
    setBusy(false);
    if (updateError) {
      setError(
        /weak|pwned|leaked/i.test(updateError.message)
          ? "Questa password è troppo debole o è comparsa in elenchi di password rubate. Scegline un'altra."
          : "Non è stato possibile cambiare la password. Riprova.",
      );
      return;
    }
    setRecovering(false);
  };

  // Uscita automatica dopo 20 minuti senza attività.
  useEffect(() => {
    if (stage.kind === "signedOut" || stage.kind === "loading" || stage.kind === "forgot") return;
    let timer = window.setTimeout(() => void signOut("Sessione chiusa per inattività."), IDLE_LIMIT_MS);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void signOut("Sessione chiusa per inattività."), IDLE_LIMIT_MS);
    };
    const events = ["pointerdown", "keydown", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [stage.kind, signOut]);

  const handleLogin = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    const { error: loginError } = await client.auth.signInWithPassword({
      email: String(form.get("email") || "").trim(),
      password: String(form.get("password") || ""),
    });
    setBusy(false);
    if (loginError) {
      // Messaggio generico: non dice se l'email esiste.
      setError("Email o password non corretti.");
      return;
    }
    await resolve();
  };

  const handleCode = async (e: FormEvent<HTMLFormElement>, factorId: string) => {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code") || "").replace(/\s/g, "");
    setBusy(true);
    setError("");
    const { error: verifyError } = await client.auth.mfa.challengeAndVerify({ factorId, code });
    setBusy(false);
    if (verifyError) {
      setError("Codice non valido o scaduto. Riprova con il codice attuale.");
      return;
    }
    await resolve();
  };

  if (stage.kind === "loading") {
    return (
      <Card>
        <Loader2 className="w-6 h-6 animate-spin mx-auto text-sage-600" />
      </Card>
    );
  }

  if (stage.kind === "signedOut") {
    return (
      <Card>
        <LockKeyhole className="w-8 h-8 text-sage-600 mb-4" strokeWidth={1.5} />
        <h1 className="text-xl font-medium mb-1">Area riservata</h1>
        <p className="text-sm text-stone-500 mb-6">Accesso riservato alla professionista.</p>
        {stage.notice && (
          <p className="text-sm text-stone-700 bg-stone-100 rounded-lg px-3 py-2 mb-4">{stage.notice}</p>
        )}
        {/* key diverse: React crea caselle nuove a ogni schermata e il codice
            non eredita l'email scritta nel modulo di accesso. */}
        <form key="login" onSubmit={handleLogin} className="space-y-4">
          <input name="email" type="email" required autoComplete="username" placeholder="Email" className={inputClass} />
          <input
            name="password"
            type="password"
            required
            autoComplete="current-password"
            placeholder="Password"
            className={inputClass}
          />
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={busy} className={buttonClass}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            Accedi
          </button>
          <button
            type="button"
            onClick={() => {
              setError("");
              setStage({ kind: "forgot" });
            }}
            className="w-full text-sm text-stone-500 hover:text-stone-700"
          >
            Password dimenticata?
          </button>
        </form>
      </Card>
    );
  }

  if (stage.kind === "forgot") {
    return (
      <Card key="forgot">
        <LockKeyhole className="w-8 h-8 text-sage-600 mb-4" strokeWidth={1.5} />
        <h1 className="text-xl font-medium mb-1">Password dimenticata</h1>
        <p className="text-sm text-stone-500 mb-6">
          Scrivi l'email con cui accedi all'area riservata: riceverai un link per scegliere una nuova password. Dopo
          il link ti verrà chiesto anche il codice dell'app sul telefono.
        </p>
        <form key="forgot" onSubmit={handleForgot} className="space-y-4">
          <input name="email" type="email" required autoComplete="username" placeholder="Email" className={inputClass} />
          <button type="submit" disabled={busy} className={buttonClass}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            Invia il link
          </button>
          <button
            type="button"
            onClick={() => setStage({ kind: "signedOut" })}
            className="w-full text-sm text-stone-500 hover:text-stone-700"
          >
            Torna all'accesso
          </button>
        </form>
      </Card>
    );
  }

  // La nuova password si sceglie solo dopo il codice dell'app (secondo fattore).
  if (recovering && stage.kind === "ready") {
    return (
      <Card key="new-password">
        <LockKeyhole className="w-8 h-8 text-sage-600 mb-4" strokeWidth={1.5} />
        <h1 className="text-xl font-medium mb-1">Scegli una nuova password</h1>
        <p className="text-sm text-stone-500 mb-6">
          Almeno {MIN_PASSWORD} caratteri. Usa una password che non usi altrove, meglio se salvata in un gestore di
          password.
        </p>
        <form key="new-password" onSubmit={handleNewPassword} className="space-y-4">
          <input
            name="password"
            type="password"
            required
            minLength={MIN_PASSWORD}
            autoComplete="new-password"
            placeholder="Nuova password"
            className={inputClass}
          />
          <input
            name="repeat"
            type="password"
            required
            minLength={MIN_PASSWORD}
            autoComplete="new-password"
            placeholder="Ripeti la nuova password"
            className={inputClass}
          />
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={busy} className={buttonClass}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            Salva la nuova password
          </button>
        </form>
      </Card>
    );
  }

  if (stage.kind === "enroll" || stage.kind === "challenge") {
    const enrolling = stage.kind === "enroll";
    return (
      <Card key={stage.kind}>
        <ShieldCheck className="w-8 h-8 text-sage-600 mb-4" strokeWidth={1.5} />
        <h1 className="text-xl font-medium mb-1">
          {enrolling ? "Configura il secondo fattore" : "Codice di verifica"}
        </h1>
        <p className="text-sm text-stone-500 mb-5">
          {enrolling
            ? "Inquadra il codice con un'app di autenticazione (ad esempio Google Authenticator o Microsoft Authenticator), poi scrivi il codice a 6 cifre."
            : "Scrivi il codice a 6 cifre mostrato dalla tua app di autenticazione."}
        </p>
        {stage.kind === "enroll" && (
          <div className="mb-5">
            <img src={stage.qr} alt="Codice QR per l'app di autenticazione" className="w-48 h-48 mx-auto" />
            <p className="text-xs text-stone-500 mt-3 break-all">
              Se non puoi inquadrarlo, inserisci a mano questa chiave: <span className="font-mono">{stage.secret}</span>
            </p>
          </div>
        )}
        <form key={`code-${stage.factorId}`} onSubmit={(e) => handleCode(e, stage.factorId)} className="space-y-4">
          <input
            name="code"
            required
            autoFocus
            defaultValue=""
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            maxLength={7}
            placeholder="123456"
            className={inputClass + " text-center tracking-[0.4em] text-lg"}
          />
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={busy} className={buttonClass}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            Verifica
          </button>
          <button type="button" onClick={() => void signOut()} className="w-full text-sm text-stone-500 hover:text-stone-700">
            Annulla
          </button>
        </form>
      </Card>
    );
  }

  return <Shell onSignOut={() => void signOut("Sei uscita dall'area riservata.")} api={api} />;
}

export function Shell({
  onSignOut,
  api,
  demo = false,
}: {
  onSignOut: () => void;
  api: RequestsApi;
  demo?: boolean;
}) {
  type Tab = "calendar" | "bookings" | "patients" | "requests" | "mail" | "settings";
  type Section = "hours" | "blocks" | "availability" | "payment" | "admins";
  const [tab, setTab] = useState<Tab>("calendar");
  const [section, setSection] = useState<Section>("hours");
  const [focus, setFocus] = useState<BookingFocus | undefined>();
  const go = (next: Tab, target?: BookingFocus) => {
    setFocus(target);
    setTab(next);
    window.scrollTo(0, 0);
  };
  const [todo, setTodo] = useState({ pending: 0, proposedDue: 0, linkMissing: 0, awaiting: 0, toPay: 0 });
  const [colorOf, setColorOf] = useState(() => patientColors([]));
  const [newRequests, setNewRequests] = useState(0);
  const [unread, setUnread] = useState(0);

  // La posta si controlla all'apertura e dalla sua scheda, non ogni due minuti.
  useEffect(() => {
    api.mailCounts().then((c) => setUnread(c.inbox.unseen), () => undefined); // l'errore si vede nella scheda
  }, [api]);

  // Promemoria sempre visibile: prenotazioni e sedute da confermare, link non inviati.
  const refreshTodo = useCallback(async () => {
    try {
      const list = await api.listBookings();
      setTodo(bookingTodo(list));
      const names = [...list].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((b) => `${b.name} ${b.surname}`);
      setColorOf(() => patientColors(names));
    } catch {
      /* il tab Prenotazioni mostra l'errore */
    }
  }, [api]);

  const refreshRequests = useCallback(async () => {
    try {
      setNewRequests(await api.countNew());
    } catch {
      /* il tab Richieste mostra l'errore */
    }
  }, [api]);

  // I numeretti si aggiornano all'apertura, quando si torna sulla pagina e ogni
  // due minuti se è in primo piano. Non conta come attività: l'uscita automatica
  // resta.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      void refreshTodo();
      void refreshRequests();
    };
    refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refreshTodo, refreshRequests]);

  const tabs: { id: Tab; label: string; icon: LucideIcon; badge?: number; hint?: string }[] = [
    { id: "calendar", label: "Calendario", icon: CalendarDays },
    { id: "bookings", label: "Prenotazioni", icon: CalendarCheck, badge: todo.pending + todo.proposedDue + todo.linkMissing, hint: "da gestire" },
    { id: "patients", label: "Pazienti", icon: UsersRound, badge: todo.toPay, hint: "sedute svolte da pagare" },
    { id: "requests", label: "Richieste", icon: MessageSquareText, badge: newRequests, hint: "nuove" },
    { id: "mail", label: "Posta", icon: MailIcon, badge: unread, hint: "da leggere" },
    { id: "settings", label: "Impostazioni", icon: SettingsIcon },
  ];
  const sections: { id: Section; label: string; icon: LucideIcon }[] = [
    { id: "hours", label: "Prenotazioni", icon: Clock },
    { id: "blocks", label: "Blocchi", icon: CalendarOff },
    { id: "availability", label: "Disponibilità", icon: CalendarSearch },
    { id: "payment", label: "Pagamento e disdetta", icon: Banknote },
    { id: "admins", label: "Accessi", icon: KeyRound },
  ];
  const tabClass = (active: boolean) =>
    "px-3 py-1.5 rounded-full text-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 " +
    (active ? "bg-white text-sage-800" : "text-sage-100 hover:text-white");
  const todoText = [
    todo.pending > 0 ? `${todo.pending} ${todo.pending === 1 ? "prenotazione da confermare" : "prenotazioni da confermare"}` : "",
    todo.proposedDue > 0 ? `${todo.proposedDue} ${todo.proposedDue === 1 ? "seduta da confermare" : "sedute da confermare"}` : "",
    todo.linkMissing > 0
      ? `${todo.linkMissing} ${todo.linkMissing === 1 ? "richiesta di bonifico da inviare" : "richieste di bonifico da inviare"}`
      : "",
    todo.awaiting - todo.linkMissing > 0
      ? `${todo.awaiting - todo.linkMissing} ${todo.awaiting - todo.linkMissing === 1 ? "bonifico atteso da verificare" : "bonifici attesi da verificare"}`
      : "",
  ].filter(Boolean);

  return (
    <PatientColors.Provider value={colorOf}>
    <div className="min-h-screen">
      <header className="bg-sage-800 text-white">
        <div className="max-w-6xl mx-auto px-4 py-2 min-h-14 flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium">
            Area riservata
            {demo && <span className="ml-2 text-xs bg-clay-400 text-white rounded px-2 py-0.5">DEMO – dati inventati</span>}
          </p>
          <nav className="flex md:flex-wrap items-center gap-1 order-3 w-full overflow-x-auto" aria-label="Sezioni">
            {tabs.map((t) => (
              <button key={t.id} onClick={() => go(t.id)} aria-pressed={tab === t.id} className={tabClass(tab === t.id)}>
                <t.icon className="w-4 h-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                {t.label}
                {t.badge ? (
                  <span
                    title={`${t.badge} ${t.hint}`}
                    className="min-w-5 h-5 px-1.5 rounded-full bg-clay-500 text-white text-xs leading-5 text-center"
                  >
                    {t.badge}
                    <span className="sr-only"> {t.hint}</span>
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
          <button onClick={onSignOut} className="flex items-center gap-2 text-sm text-sage-100 hover:text-white">
            <LogOut className="w-4 h-4" /> Esci
          </button>
        </div>
      </header>
      {todoText.length > 0 && tab !== "bookings" && (
        <div className="bg-clay-100 border-b border-clay-200 text-sm">
          <div className="max-w-6xl mx-auto px-4 py-2 flex flex-wrap items-center justify-between gap-2">
            <span>Da fare: {todoText.join(" · ")}.</span>
            <button onClick={() => go("bookings")} className="underline underline-offset-2">
              Vai alle prenotazioni
            </button>
          </div>
        </div>
      )}
      {tab === "calendar" ? (
        <CalendarView
          api={api}
          onOpen={(id) => go("bookings", { open: id })}
          onNew={(at) => go("bookings", { create: true, at })}
        />
      ) : tab === "bookings" ? (
        <Bookings api={api} focus={focus} onChange={() => void refreshTodo()} />
      ) : tab === "patients" ? (
        <Patients api={api} onChange={() => void refreshTodo()} />
      ) : tab === "requests" ? (
        <Requests api={api} newCount={newRequests} onChange={() => void refreshRequests()} />
      ) : tab === "mail" ? (
        <Mail api={api} onUnread={setUnread} />
      ) : (
        <>
          <nav className="max-w-3xl mx-auto px-4 pt-6 flex flex-wrap gap-2" aria-label="Impostazioni">
            {sections.map((s) => (
              <button
                key={s.id}
                onClick={() => setSection(s.id)}
                aria-pressed={section === s.id}
                className={
                  "px-3 py-1.5 rounded-full text-sm inline-flex items-center gap-1.5 whitespace-nowrap border " +
                  (section === s.id ? "bg-sage-700 border-sage-700 text-white" : "bg-white border-stone-300 hover:border-sage-400")
                }
              >
                <s.icon className="w-4 h-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                {s.label}
              </button>
            ))}
          </nav>
          {section === "hours" ? (
            <Settings api={api} />
          ) : section === "blocks" ? (
            <Blocks api={api} />
          ) : section === "availability" ? (
            <Availability api={api} />
          ) : section === "payment" ? (
            <Payment api={api} />
          ) : (
            <Admins api={api} />
          )}
        </>
      )}
    </div>
    </PatientColors.Provider>
  );
}
