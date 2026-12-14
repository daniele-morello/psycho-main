import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, Loader2, Mail, Phone, Search } from "lucide-react";
import type { Booking, BookingAction, RequestsApi } from "@/admin/api";

// Anagrafica dei pazienti: sedute fatte, pagate, da pagare e in programma.
//
// PRIVACY: non è un secondo archivio. Si ricava ogni volta dagli appuntamenti già
// salvati, senza copiare dati; non c'è nessun campo per note o motivi della
// terapia. Eliminando un paziente si eliminano anche tutte le sue sedute.

const TZ = "Europe/Rome";
const whenFmt = new Intl.DateTimeFormat("it-IT", {
  timeZone: TZ,
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const dayFmt = new Intl.DateTimeFormat("it-IT", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" });

type Patient = {
  key: string;
  name: string;
  surname: string;
  email: string;
  phone: string | null;
  roots: string[]; // prime prenotazioni, da cui dipendono tutte le altre
  sessions: Booking[]; // dalla più recente
  done: number;
  paid: number;
  toPay: number;
  planned: number;
};

const isHeld = (b: Booking) => b.status === "confirmed" || b.status === "paid";
const isDone = (b: Booking, now: number) => isHeld(b) && Date.parse(b.ends_at) <= now;
const isPlanned = (b: Booking, now: number) =>
  Date.parse(b.ends_at) > now && (isHeld(b) || b.status === "proposed" || b.status === "awaiting_payment");
const isToPay = (b: Booking, now: number) => isDone(b, now) && b.status === "confirmed" && !b.payment_waived;

function buildPatients(rows: Booking[], now: number): Patient[] {
  // Stessa email e stesso nome = stessa persona, anche con più prime prenotazioni.
  const groups = new Map<string, Booking[]>();
  for (const b of rows) {
    const key = [b.email, b.name, b.surname].map((s) => s.trim().toLowerCase()).join("|");
    groups.set(key, [...(groups.get(key) ?? []), b]);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const sessions = [...list].sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at));
      const { name, surname, email } = sessions[0];
      return {
        key,
        name,
        surname,
        email,
        phone: sessions.find((b) => b.phone)?.phone ?? null,
        roots: sessions.filter((b) => !b.first_booking_id).map((b) => b.id),
        sessions,
        done: sessions.filter((b) => isDone(b, now)).length,
        paid: sessions.filter((b) => b.status === "paid").length,
        toPay: sessions.filter((b) => isToPay(b, now)).length,
        planned: sessions.filter((b) => isPlanned(b, now)).length,
      };
    })
    // Chi ha solo richieste rifiutate, scadute o da confermare non è un paziente.
    .filter((p) => p.done + p.paid + p.planned > 0)
    .sort((a, b) => `${a.surname} ${a.name}`.localeCompare(`${b.surname} ${b.name}`, "it"));
}

function statusText(b: Booking, now: number): string {
  if (b.status === "paid") return isDone(b, now) ? "Svolta, pagata" : "In programma, già pagata";
  if (b.status === "confirmed") {
    if (!isDone(b, now)) return "In programma";
    return b.payment_waived ? "Svolta, gratuita" : "Svolta, da pagare";
  }
  return (
    {
      pending: "Da confermare",
      proposed: "Proposta, da confermare",
      awaiting_payment: "In attesa di bonifico",
      declined: "Rifiutata",
      cancelled: "Annullata",
      expired: "Scaduta",
    } as Record<string, string>
  )[b.status];
}

const button = "px-3 py-1.5 rounded-full text-sm border disabled:opacity-60";
const secondary = button + " bg-white border-stone-300 hover:border-sage-400";

export default function Patients({ api, onChange }: { api: RequestsApi; onChange: () => void }) {
  const [rows, setRows] = useState<Booking[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [onlyToPay, setOnlyToPay] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  const patients = useMemo(() => buildPatients(rows ?? [], Date.now()), [rows]);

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
    let failed = false;
    for (const id of ids) {
      if ((await api.manageBooking(action, id)).code) failed = true;
    }
    await load();
    onChange();
    setBusy(false);
    if (failed) setError("L'operazione non è riuscita. Ho aggiornato l'elenco: controlla e riprova.");
  };

  const now = Date.now();
  const q = query.trim().toLowerCase();
  const shown = patients.filter(
    (p) =>
      (!onlyToPay || p.toPay > 0) &&
      (!q || `${p.name} ${p.surname} ${p.name} ${p.email} ${p.phone ?? ""}`.toLowerCase().includes(q)),
  );
  const toPayTotal = patients.reduce((n, p) => n + p.toPay, 0);

  return (
    <main className="max-w-3xl mx-auto px-4 py-6 space-y-5">
      <div>
        <h2 className="text-lg font-medium mb-1">Pazienti</h2>
        <p className="text-sm text-stone-600">
          {patients.length} {patients.length === 1 ? "paziente" : "pazienti"} · sedute svolte da pagare:{" "}
          <strong>{toPayTotal}</strong>
        </p>
        <p className="text-xs text-stone-500 mt-1">
          L'elenco nasce dagli appuntamenti inseriti qui: una seduta conta come svolta quando è confermata e il suo orario è
          passato. Solo dati di contatto e sedute, nessuna nota clinica.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-52">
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
        <label className="text-sm inline-flex items-center gap-2">
          <input type="checkbox" checked={onlyToPay} onChange={(e) => setOnlyToPay(e.target.checked)} />
          Solo con sedute da pagare
        </label>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
          {error}
        </p>
      )}

      {shown.length === 0 ? (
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
                  }}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-medium">
                      {p.surname} {p.name}
                    </span>
                    <ChevronDown className={"w-4 h-4 text-stone-500 transition-transform " + (isOpen ? "rotate-180" : "")} />
                  </span>
                  <span className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
                    <Stat label="Svolte" value={p.done} />
                    <Stat label="Pagate" value={p.paid} />
                    <Stat label="Da pagare" value={p.toPay} alert={p.toPay > 0} />
                    <Stat label="In programma" value={p.planned} />
                  </span>
                </button>

                {isOpen && (
                  <div className="border-t border-stone-200 p-4 space-y-4">
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-stone-600">
                      <a href={`mailto:${p.email}`} className="inline-flex items-center gap-1 hover:text-stone-900">
                        <Mail className="w-3.5 h-3.5" /> {p.email}
                      </a>
                      {p.phone && (
                        <a href={`tel:${p.phone}`} className="inline-flex items-center gap-1 hover:text-stone-900">
                          <Phone className="w-3.5 h-3.5" /> {p.phone}
                        </a>
                      )}
                      <span>Dal {dayFmt.format(new Date(p.sessions[p.sessions.length - 1].starts_at))}</span>
                    </div>

                    <ul className="divide-y divide-stone-100">
                      {p.sessions.map((b) => (
                        <li key={b.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                          <span>
                            {whenFmt.format(new Date(b.starts_at))}
                            <span className="block text-xs text-stone-500">
                              {b.mode === "online" ? "online" : "in presenza"} · rif. {b.ref} ·{" "}
                              <span className={isToPay(b, now) ? "text-clay-800 font-medium" : ""}>{statusText(b, now)}</span>
                              {b.status === "paid" && b.paid_at ? ` il ${dayFmt.format(new Date(b.paid_at))}` : ""}
                            </span>
                          </span>
                          {b.status === "confirmed" && !b.payment_waived && (
                            <button className={secondary} disabled={busy} onClick={() => void act("mark_paid", [b.id])}>
                              Segna pagata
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
                        </li>
                      ))}
                    </ul>

                    {confirmDelete === p.key ? (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm">
                        <p className="mb-2">
                          Eliminare definitivamente {p.name} {p.surname} e {p.sessions.length === 1 ? "la sua seduta" : `tutte le sue ${p.sessions.length} sedute`}, anche quelle in
                          programma? Non si può annullare. Prima verifica di non doverle conservare per legge.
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

function Stat({ label, value, alert = false }: { label: string; value: number; alert?: boolean }) {
  return (
    <span className={"rounded-lg px-3 py-2 " + (alert ? "bg-clay-100 text-clay-900" : "bg-stone-50 text-stone-700")}>
      <span className="block text-lg font-medium leading-tight">{value}</span>
      <span className="text-xs">{label}</span>
    </span>
  );
}
