import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { CalendarPlus, ChevronDown, Loader2, Mail, Pencil, Phone, Search } from "lucide-react";
import { hasMoveRequest, isDone, isTodo, type Booking, type BookingAction, type PatientData, type PaymentInfo, type PaymentMethod, type RequestsApi } from "@/admin/api";
import Bookings, { DeleteSession, type BookingFocus } from "@/admin/Bookings";
import MailBox from "@/admin/MailBox";
import { freeMail, mailErrorOr, paidMail, sentNotice } from "@/admin/messages";
import PatientDot from "@/admin/PatientDot";
import { buildPatients, mainRoot, type Patient } from "@/admin/patientList";
import PatientNotes from "@/admin/PatientNotes";
import Pill, { type Tone } from "@/admin/Pill";
import { emailError, personNameError, phoneError } from "@/lib/validation";

// Scheda unica dei pazienti e dei loro appuntamenti: in alto «Da fare» (ciò che
// aspetta una decisione), sotto i pazienti con sedute, pagamenti e contatti.
//
// PRIVACY: non è un secondo archivio. Si ricava ogni volta dagli appuntamenti già
// salvati, senza copiare dati. Le note sono solo organizzative: niente contenuti
// clinici. Eliminando un paziente si eliminano anche le sue sedute e le sue note.

const TZ = "Europe/Rome";
const whenFmt = new Intl.DateTimeFormat("it-IT", {
  timeZone: TZ,
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const nextFmt = new Intl.DateTimeFormat("it-IT", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("it-IT", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" });

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date()); // "AAAA-MM-GG"

const STATUS_TEXT: Record<string, string> = {
  pending: "Da confermare",
  proposed: "Da confermare",
  awaiting_payment: "In attesa di bonifico",
  declined: "Rifiutata",
  cancelled: "Annullata",
  expired: "Scaduta",
};

// Stato e pagamento di una seduta, ognuno con la sua etichetta.
function labelsOf(b: Booking, now: number): { tone: Tone; text: string }[] {
  if (b.status !== "paid" && b.status !== "confirmed") {
    return [{ tone: CLOSED.includes(b.status) ? "gray" : "yellow", text: STATUS_TEXT[b.status] }];
  }
  const done = isDone(b, now);
  return [
    done ? { tone: "gray", text: "Svolta" } : { tone: "ok", text: "Confermata" },
    b.status === "paid"
      ? { tone: "green", text: `Pagata${b.paid_at ? ` il ${dayFmt.format(new Date(b.paid_at))}` : ""}${b.payment_method ? ` · ${b.payment_method}` : ""}` }
      : b.payment_waived
        ? { tone: "gray", text: "Gratuita" }
        : { tone: done ? "orange" : "yellow", text: "Da pagare" },
    ...(hasMoveRequest(b, now) ? [{ tone: "yellow" as const, text: "Chiede un altro orario" }] : []),
  ];
}

// Sedute che si possono ancora spostare o annullare.
const isEditable = (b: Booking, now: number) =>
  Date.parse(b.ends_at) > now && ["pending", "proposed", "awaiting_payment", "confirmed", "paid"].includes(b.status);

const button = "px-3 py-1.5 rounded-full text-sm border disabled:opacity-60";
const secondary = button + " bg-white border-stone-300 hover:border-sage-400";

const CLOSED = ["declined", "cancelled", "expired"];

type Filter = "all" | "planned" | "toPay" | "closed";

// Porta alla voce di «Da fare» e la fa lampeggiare.
function showTodo(id: string) {
  const card = document.getElementById(`booking-${id}`);
  if (!card) return;
  card.scrollIntoView({ block: "center" });
  card.classList.remove("animate-spot");
  void card.offsetWidth; // fa ripartire il lampeggio
  card.classList.add("animate-spot");
}

export default function Patients({ api, focus, onChange }: { api: RequestsApi; focus?: BookingFocus; onChange: () => void }) {
  const [rows, setRows] = useState<Booking[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [session, setSession] = useState<string | null>(null); // seduta aperta
  const [paying, setPaying] = useState<string | null>(null); // seduta da segnare pagata
  const [payError, setPayError] = useState<{ id: string; text: string } | null>(null); // pagata, ma email non partita
  const [next, setNext] = useState<{ id: string; n: number } | null>(null); // prossimo appuntamento
  const [wide, setWide] = useState(false); // calendario aperto, in una seduta
  const [wideTop, setWideTop] = useState(false); // calendario aperto, in alto
  const [wideNext, setWideNext] = useState(false);
  // Le parti della pagina leggono gli appuntamenti per conto loro: quando una li
  // cambia, le altre li rileggono.
  const [topReload, setTopReload] = useState(0);
  const [cardReload, setCardReload] = useState(0);
  const [topReady, setTopReady] = useState(false);
  const ready = useCallback(() => setTopReady(true), []);
  const [spot, setSpot] = useState<string | null>(null); // seduta cliccata nel calendario
  const focused = useRef(false);
  const [writing, setWriting] = useState<string | null>(null);
  const [sent, setSent] = useState<{ key: string; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api.listBookings());
    } catch {
      setError("Non è stato possibile caricare i pazienti. Riprova o esci e rientra.");
      setRows((r) => r ?? []);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  // In ordine di prossima seduta; chi non ne ha viene dopo, in ordine alfabetico.
  const patients = useMemo(
    () =>
      buildPatients(rows ?? [], Date.now(), open).sort((a, b) =>
        a.next && b.next ? Date.parse(a.next) - Date.parse(b.next) : a.next ? -1 : b.next ? 1 : 0,
      ),
    [rows, open],
  );

  // Dal calendario: si apre il paziente su quella seduta. Se è ancora da gestire la
  // mostra «Da fare».
  const openId = focus && "open" in focus ? focus.open : null;
  useEffect(() => {
    if (!openId || !rows || focused.current) return;
    focused.current = true;
    const t = Date.now();
    const b = rows.find((x) => x.id === openId);
    if (!b || isTodo(b, t)) return;
    const p = buildPatients(rows, t).find((x) => x.sessions.includes(b));
    if (!p) return;
    setOpen(p.key);
    if (isEditable(b, t)) setSession(b.id);
    setSpot(b.id);
  }, [openId, rows]);
  useEffect(() => {
    if (spot && topReady) document.getElementById(`session-${spot}`)?.scrollIntoView({ block: "center" });
  }, [spot, topReady]);

  const openSession = (id: string | null) => {
    setSession(id);
    setPaying(null);
    setPayError(null);
    setWide(false);
    setNext(null);
    setWideNext(false);
  };

  if (rows === null) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-sage-600" />
      </div>
    );
  }

  const act = async (action: BookingAction, ids: string[]) => {
    setBusy(true);
    setError("");
    openSession(null);
    let failed = false;
    for (const id of ids) {
      if ((await api.manageBooking(action, id)).code) failed = true;
    }
    await load();
    setTopReload((n) => n + 1);
    onChange();
    setBusy(false);
    openSession(null);
    if (failed) setError("L'operazione non è riuscita. Ho aggiornato l'elenco: controlla e riprova.");
  };

  // Prima si salva il pagamento, poi parte l'email: se non parte, il pagamento resta.
  const pay = async (b: Booking, key: string, paid: PaymentInfo, notify: boolean) => {
    setBusy(true);
    setError("");
    setSent(null);
    const { code } = await api.manageBooking("mark_paid", b.id, undefined, undefined, paid).catch(() => ({ code: "error" }));
    const mail =
      !code && notify
        ? await api.sendMail({ booking_id: b.id }, paidMail(b, paid)).catch(() => ({ code: "mail_uncertain", saved: false }))
        : null;
    await load();
    setTopReload((n) => n + 1);
    onChange();
    setBusy(false);
    openSession(null);
    if (code) return setError("L'operazione non è riuscita. Ho aggiornato l'elenco: controlla e riprova.");
    const done = "Seduta segnata pagata.";
    if (mail?.code) setPayError({ id: b.id, text: `${done} ${mailErrorOr(mail.code)}` });
    else setSent({ key, text: mail ? `${done} ${sentNotice(b.email ?? "", !!mail.saved)}` : `${done} Nessuna email inviata.` });
  };

  const now = Date.now();
  const q = query.trim().toLowerCase();
  const matches = (x: { name: string; surname: string; email: string | null; phone: string | null }) =>
    !q || `${x.name} ${x.surname} ${x.name} ${x.email ?? ""} ${x.phone ?? ""}`.toLowerCase().includes(q);
  const shown = patients.filter(
    (p) => (filter === "toPay" ? p.toPay > 0 : filter === "planned" ? p.planned > 0 : true) && matches(p),
  );
  // Richieste rifiutate, annullate o scadute di chi non è (più) un paziente.
  const closed = rows.filter((b) => CLOSED.includes(b.status) && !patients.some((p) => p.sessions.includes(b))).reverse();
  const closedShown = closed.filter(matches);
  const overdueTotal = patients.reduce((n, p) => n + p.overdue, 0);
  const changedBelow = () => {
    void load();
    setTopReload((n) => n + 1);
    onChange();
  };
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "all", label: "Tutti", count: patients.length },
    { id: "planned", label: "In programma", count: patients.filter((p) => p.planned > 0).length },
    { id: "toPay", label: "Da pagare", count: patients.filter((p) => p.toPay > 0).length },
    { id: "closed", label: "Richieste chiuse", count: closed.length },
  ];

  return (
    <main className={(wide || wideTop || wideNext ? "max-w-6xl" : "max-w-3xl") + " mx-auto px-4 py-6 space-y-5"}>
      <Bookings
        api={api}
        focus={focus}
        reload={topReload}
        onPlanner={setWideTop}
        onReady={ready}
        onChange={() => {
          void load();
          setCardReload((n) => n + 1);
          onChange();
        }}
        heading={
          <>
            <h2 className="text-lg font-medium">Pazienti</h2>
            <p className="text-xs text-stone-500">Dati di contatto, sedute e note pratiche. Nessuna nota clinica.</p>
          </>
        }
      />

      {overdueTotal > 0 && filter !== "toPay" && (
        <p className="text-sm text-orange-900 bg-orange-100 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>{overdueTotal}</strong> {overdueTotal === 1 ? "seduta svolta è ancora da pagare" : "sedute svolte sono ancora da pagare"}.
          </span>
          <button className="underline underline-offset-2" onClick={() => setFilter("toPay")}>
            Mostra chi deve pagare
          </button>
        </p>
      )}

      <div className="space-y-3">
        <label className="relative block">
          <span className="sr-only">Cerca un paziente</span>
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            type="search"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cerca per nome, email o telefono"
            className="w-full rounded-lg border border-stone-300 pl-9 pr-3 py-2 bg-white text-sm"
          />
        </label>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtra">
          {filters.map((f) => (
            <button
              key={f.id}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={filter === f.id ? button + " bg-sage-700 border-sage-700 text-white" : secondary}
            >
              {f.label} ({f.count})
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
          {error}
        </p>
      )}

      {filter === "closed" ? (
        closedShown.length === 0 ? (
          <p className="text-sm text-stone-500">Nessuna richiesta chiusa.</p>
        ) : (
          <ul className="space-y-3">
            {closedShown.map((b) => (
              <li key={b.id} className="bg-white rounded-xl border border-stone-200 p-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  <span className="font-medium">
                    {b.name} {b.surname}
                  </span>
                  <span className="block text-xs text-stone-500">
                    {STATUS_TEXT[b.status]} · era per il {whenFmt.format(new Date(b.starts_at))}
                  </span>
                </span>
                <DeleteSession b={b} busy={busy} onDelete={() => void act("delete", [b.id])} />
              </li>
            ))}
          </ul>
        )
      ) : shown.length === 0 ? (
        <p className="text-sm text-stone-500">
          {patients.length === 0 ? "Ancora nessun paziente: comparirà qui con il primo appuntamento." : "Nessun paziente trovato."}
        </p>
      ) : (
        <ul className="space-y-3">
          {shown.map((p) => {
            const isOpen = open === p.key;
            return (
              <li key={p.key} className="bg-white rounded-xl border border-stone-200">
                <button
                  className="w-full text-left p-4"
                  aria-expanded={isOpen}
                  onClick={() => {
                    setOpen(isOpen ? null : p.key);
                    setConfirmDelete(null);
                    setWriting(null);
                    setEditing(null);
                    openSession(null);
                    setSent(null);
                  }}
                >
                  <span className="flex items-center gap-2">
                    <span className="grow flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium">
                        <PatientDot name={`${p.name} ${p.surname}`} />
                        {p.name} {p.surname}
                      </span>
                      <Pill tone="plain">
                        {p.next ? `Prossima: ${nextFmt.format(new Date(p.next))}` : "Nessuna seduta fissata"}
                      </Pill>
                      {p.toPay > 0 && (
                        <Pill tone={p.overdue > 0 ? "orange" : "yellow"}>{p.toPay} da pagare</Pill>
                      )}
                    </span>
                    <ChevronDown className={"w-4 h-4 shrink-0 text-stone-500 transition-transform " + (isOpen ? "rotate-180" : "")} />
                  </span>
                  {isOpen && (
                    <span className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
                      <Stat label="Svolte" value={p.done} />
                      <Stat label="Pagate" value={p.paid} color="bg-green-100 text-green-900" />
                      <Stat label="Da pagare" value={p.toPay} color={p.overdue > 0 ? "bg-orange-200 text-orange-900" : "bg-amber-100 text-amber-900"} />
                      <Stat label="In programma" value={p.planned} />
                    </span>
                  )}
                </button>

                {isOpen && (
                  <div className="border-t border-stone-200 p-4 space-y-4">
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-stone-600">
                      {p.email ? (
                        <button
                          className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-stone-900 break-all text-left"
                          onClick={() => {
                            setSent(null);
                            setEditing(null);
                            setWriting(p.key);
                          }}
                        >
                          <Mail className="w-3.5 h-3.5 shrink-0" /> Scrivi a {p.email}
                        </button>
                      ) : (
                        <span>Nessuna email</span>
                      )}
                      {p.phone && (
                        <a href={`tel:${p.phone}`} className="inline-flex items-center gap-1 hover:text-stone-900">
                          <Phone className="w-3.5 h-3.5" /> {p.phone}
                        </a>
                      )}
                      <span>Dal {dayFmt.format(new Date(p.sessions[p.sessions.length - 1].starts_at))}</span>
                      <button
                        className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-stone-900"
                        onClick={() => {
                          setSent(null);
                          setWriting(null);
                          setEditing(p.key);
                        }}
                      >
                        <Pencil className="w-3.5 h-3.5 shrink-0" /> Modifica i dati
                      </button>
                    </div>

                    {editing === p.key && (
                      <EditPatient
                        api={api}
                        patient={p}
                        onClose={() => setEditing(null)}
                        onSaved={async () => {
                          const list = await api.listBookings().catch(() => null);
                          setEditing(null);
                          setTopReload((n) => n + 1);
                          onChange();
                          if (!list) return load();
                          setRows(list);
                          // Cambiando i dati cambia anche la sua voce: resta aperta quella giusta.
                          const key = buildPatients(list, Date.now()).find((x) => x.roots.includes(p.roots[0]))?.key ?? null;
                          setOpen(key);
                          if (key) setSent({ key, text: "Dati aggiornati, anche nei suoi appuntamenti." });
                        }}
                      />
                    )}

                    {sent?.key === p.key && (
                      <p role="status" className="text-sm text-sage-800 bg-sage-50 border border-sage-200 rounded-lg px-3 py-2">
                        {sent.text}
                      </p>
                    )}
                    {writing === p.key && (
                      <MailBox
                        api={api}
                        target={{ booking_id: (p.sessions.find((b) => !b.first_booking_id && b.email) ?? p.sessions[0]).id }}
                        to={p.email}
                        who={`${p.name} ${p.surname}`}
                        message={freeMail(p.name)}
                        onClose={() => setWriting(null)}
                        onSent={(text) => {
                          setWriting(null);
                          setSent({ key: p.key, text });
                        }}
                      />
                    )}

                    <PatientNotes key={p.key} api={api} roots={p.roots} target={mainRoot(p)} />

                    <button
                      className={button + " bg-sage-700 border-sage-700 text-white hover:bg-sage-800 inline-flex items-center gap-1"}
                      disabled={busy}
                      onClick={() => {
                        const from = p.sessions.find((b) => !CLOSED.includes(b.status) && b.status !== "pending") ?? p.sessions[0];
                        openSession(null);
                        setNext({ id: from.id, n: (next?.n ?? 0) + 1 });
                      }}
                    >
                      <CalendarPlus className="w-4 h-4" /> Fissa il prossimo appuntamento
                    </button>
                    {next && (
                      <Bookings key={next.n} api={api} next={next.id} reload={cardReload} onPlanner={setWideNext} onChange={changedBelow} />
                    )}

                    <ul className="divide-y divide-stone-100">
                      {p.sessions.map((b) => (
                        <li
                          key={b.id}
                          id={`session-${b.id}`}
                          className={"py-2 flex flex-wrap items-center justify-between gap-2 text-sm rounded-lg " + (spot === b.id ? "animate-spot" : "")}
                        >
                          <span>
                            {whenFmt.format(new Date(b.starts_at))}
                            <span className="text-stone-500"> · {b.mode === "online" ? "online" : "in presenza"}</span>
                            <span className="mt-1 flex flex-wrap gap-1.5">
                              {labelsOf(b, now).map((l) => (
                                <Pill key={l.text} tone={l.tone}>
                                  {l.text}
                                </Pill>
                              ))}
                            </span>
                          </span>
                          <span className="flex flex-wrap items-center gap-2">
                          {b.status === "confirmed" && !b.payment_waived && (
                            <button
                              className={secondary}
                              disabled={busy}
                              aria-expanded={paying === b.id}
                              onClick={() => {
                                openSession(null);
                                setPaying(paying === b.id ? null : b.id);
                              }}
                            >
                              {b.email ? "Segna pagata e invia conferma" : "Segna pagata"}
                            </button>
                          )}
                          {b.status === "paid" && (
                            <button
                              className="text-xs text-stone-500 underline underline-offset-2 disabled:opacity-60"
                              disabled={busy}
                              onClick={() => void act("mark_unpaid", [b.id])}
                            >
                              Segna non pagata
                            </button>
                          )}
                          {isTodo(b, now) && session !== b.id ? (
                            <button className={secondary} onClick={() => showTodo(b.id)}>
                              Vai a «Da fare»
                            </button>
                          ) : (isEditable(b, now) || session === b.id) && (
                            <button
                              className={secondary}
                              disabled={busy}
                              aria-expanded={session === b.id}
                              onClick={() => openSession(session === b.id ? null : b.id)}
                            >
                              {session === b.id ? "Chiudi" : "Modifica"}
                            </button>
                          )}
                          {!isEditable(b, now) && !isTodo(b, now) && (
                            <DeleteSession b={b} busy={busy} onDelete={() => void act("delete", [b.id])} />
                          )}
                          </span>
                          {paying === b.id && (
                            <PayForm
                              busy={busy}
                              email={b.email}
                              onClose={() => setPaying(null)}
                              onSave={(paid, notify) => void pay(b, p.key, paid, notify)}
                            />
                          )}
                          {payError?.id === b.id && (
                            <p role="alert" className="w-full text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                              {payError.text}
                            </p>
                          )}
                          {session === b.id && (
                            <div className="w-full rounded-xl border border-stone-200 bg-stone-50 p-3">
                              <Bookings
                                api={api}
                                single={b.id}
                                reload={cardReload}
                                onPlanner={setWide}
                                onChange={changedBelow}
                              />
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>

                    {confirmDelete === p.key ? (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm">
                        <p className="mb-2">
                          Eliminare definitivamente {p.name} {p.surname} e {p.sessions.length === 1 ? "la sua seduta" : `tutte le sue ${p.sessions.length} sedute`}, anche quelle in
                          programma, e le sue note? Non si può annullare. Prima verifica di non doverle conservare per legge.
                        </p>
                        <div className="flex gap-2">
                          <button
                            className={button + " bg-red-700 border-red-700 text-white hover:bg-red-800"}
                            disabled={busy}
                            onClick={() => {
                              setConfirmDelete(null);
                              void act("delete", p.roots);
                            }}
                          >
                            Sì, elimina
                          </button>
                          <button className={secondary} onClick={() => setConfirmDelete(null)}>
                            No
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        className="text-xs text-red-700 underline underline-offset-2"
                        disabled={busy}
                        onClick={() => setConfirmDelete(p.key)}
                      >
                        Elimina paziente e sedute
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}

// Come e quando è stata pagata la seduta. Con l'email si può avvisare il paziente.
function PayForm({
  busy,
  email,
  onClose,
  onSave,
}: {
  busy: boolean;
  email: string | null;
  onClose: () => void;
  onSave: (paid: PaymentInfo, notify: boolean) => void;
}) {
  const [method, setMethod] = useState<PaymentMethod>("bonifico");
  const [on, setOn] = useState(today);
  const [error, setError] = useState("");
  const methods: { id: PaymentMethod; label: string }[] = [
    { id: "bonifico", label: "Bonifico" },
    { id: "contanti", label: "Contanti" },
  ];
  const save = (notify: boolean) => {
    if (!on) return setError("Scegli il giorno del pagamento.");
    if (on > today()) return setError("Il giorno del pagamento non può essere nel futuro.");
    if (on < `${Number(today().slice(0, 4)) - 4}-01-01`) return setError("Controlla l'anno del pagamento.");
    onSave({ method, on }, notify);
  };
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save(!!email);
      }}
      className="w-full rounded-xl border border-stone-200 bg-stone-50 p-3 space-y-3"
    >
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <fieldset disabled={busy}>
          <legend className="text-xs text-stone-600 mb-1">Pagata con</legend>
          <div className="flex gap-2">
            {methods.map((m) => (
              <label
                key={m.id}
                className={
                  button +
                  " cursor-pointer focus-within:ring-2 focus-within:ring-sage-300 " +
                  (method === m.id ? "bg-sage-700 border-sage-700 text-white" : "bg-white border-stone-300 hover:border-sage-400")
                }
              >
                <input type="radio" name="metodo" className="sr-only" checked={method === m.id} onChange={() => setMethod(m.id)} />
                {m.label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block">
          <span className="block text-xs text-stone-600 mb-1">Giorno del pagamento</span>
          <input
            type="date"
            value={on}
            max={today()}
            disabled={busy}
            onChange={(e) => {
              setOn(e.target.value);
              setError("");
            }}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5"
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {email && <p className="text-xs text-stone-600 break-words">La conferma del pagamento parte subito per email, a {email}.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={button + " bg-sage-700 border-sage-700 text-white hover:bg-sage-800 inline-flex items-center gap-1.5"}>
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} {email ? "Segna pagata e invia" : "Conferma il pagamento"}
        </button>
        {email && (
          <button type="button" disabled={busy} className={secondary} onClick={() => save(false)}>
            Segna pagata senza email
          </button>
        )}
        <button type="button" disabled={busy} className={secondary} onClick={onClose}>
          Annulla
        </button>
      </div>
    </form>
  );
}

const EDIT_ERRORS: Record<string, string> = {
  email_required: "L'email non si può togliere: ha sedute online o una richiesta arrivata dal sito.",
  invalid: "Controlla i dati: qualcosa non è scritto nel modo giusto.",
  forbidden: "Sessione non valida: esci e rientra.",
  wrong_status: "Questo paziente è cambiato nel frattempo: aggiorna la pagina.",
};

function EditPatient({ api, patient, onClose, onSaved }: { api: RequestsApi; patient: Patient; onClose: () => void; onSaved: () => Promise<void> }) {
  const [data, setData] = useState<PatientData>({
    name: patient.name,
    surname: patient.surname,
    email: patient.email ?? "",
    phone: patient.phone ?? "",
  });
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const clean: PatientData = {
      name: data.name.trim(),
      surname: data.surname.trim(),
      email: data.email.trim().toLowerCase(),
      phone: data.phone.replace(/[\s.-]/g, ""),
    };
    const found = [
      personNameError(clean.name, "nome"),
      personNameError(clean.surname, "cognome"),
      clean.email ? emailError(clean.email) : "",
      phoneError(clean.phone),
    ].filter(Boolean);
    setErrors(found);
    if (found.length) return;
    setBusy(true);
    const { code } = await api.updatePatient(patient.roots, clean).catch(() => ({ code: "error" }));
    if (!code) return onSaved();
    setErrors([EDIT_ERRORS[code] ?? "Non è stato possibile salvare. Riprova."]);
    setBusy(false);
  };

  const field = (key: keyof PatientData, label: string, type = "text") => (
    <label className="block">
      <span className="block text-xs text-stone-600 mb-1">{label}</span>
      <input
        type={type}
        autoComplete="off"
        maxLength={key === "email" ? 254 : key === "phone" ? 40 : 80}
        value={data[key]}
        disabled={busy}
        onChange={(e) => setData({ ...data, [key]: e.target.value })}
        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-sage-500 focus:ring-2 focus:ring-sage-200"
      />
    </label>
  );

  return (
    <form onSubmit={save} noValidate className="rounded-xl border border-sage-200 bg-sage-50 p-3 sm:p-4 text-sm space-y-3">
      <p className="font-medium">Modifica i dati</p>
      <div className="grid sm:grid-cols-2 gap-3">
        {field("name", "Nome")}
        {field("surname", "Cognome")}
        {field("email", "Email", "email")}
        {field("phone", "Telefono (facoltativo)", "tel")}
      </div>
      <p className="text-xs text-stone-600">Valgono per tutti i suoi appuntamenti, passati e futuri.</p>
      {errors.length > 0 && (
        <ul role="alert" className="text-red-700 space-y-0.5">
          {errors.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={button + " bg-sage-700 border-sage-700 text-white hover:bg-sage-800 inline-flex items-center gap-1.5"}>
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} Salva
        </button>
        <button type="button" disabled={busy} className={secondary} onClick={onClose}>
          Annulla
        </button>
      </div>
    </form>
  );
}

// Riquadro colorato solo se c'è qualcosa da contare.
function Stat({ label, value, color = "" }: { label: string; value: number; color?: string }) {
  return (
    <span className={"rounded-lg px-3 py-2 " + (value > 0 && color ? color : "bg-stone-50 text-stone-700")}>
      <span className="block text-lg font-medium leading-tight">{value}</span>
      <span className="text-xs">{label}</span>
    </span>
  );
}
