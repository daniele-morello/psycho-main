import { useCallback, useEffect, useState } from "react";
import type { Booking, ContactRequest, MailAddress, MailSummary, RequestsApi, RequestStatus } from "@/admin/api";

// Parti comuni della scheda Messaggi: richieste dal sito e avvisi automatici.

export const STATUS_LABEL: Record<RequestStatus, string> = { new: "Nuova", contacted: "Ricontattata", closed: "Chiusa" };
export const STATUS_BADGE: Record<RequestStatus, string> = {
  new: "bg-clay-200 text-clay-900",
  contacted: "bg-sage-100 text-sage-800",
  closed: "bg-stone-200 text-stone-600",
};
export const fullName = (r: ContactRequest) => [r.name, r.surname].filter(Boolean).join(" ");

// A ogni richiesta dal sito parte anche un'email verso la casella dello studio
// (send-confirmation-email), con oggetto «Nuova richiesta di contatto da Nome Cognome»;
// fino al 24/12/2026, o se Aruba non risponde, senza il nome. Qui
// si vede già la richiesta: l'email non si mostra, ma resta nella casella.
const NOTICE_SUBJECT = "Nuova richiesta di contatto";
export const isNotice = (m: MailSummary) =>
  (m.subject.trim() === NOTICE_SUBJECT || m.subject.startsWith(`${NOTICE_SUBJECT} da `)) &&
  /[@.](jerardaceglia\.it|resend\.dev)$/i.test(m.from?.address ?? "");

// Quanti avvisi ci sono in arrivo, per toglierli dai numeretti.
export async function countNotices(api: RequestsApi) {
  let total = 0;
  let unseen = 0;
  for (let offset = 0, n = 0; n < 4; n++) {
    const page = await api.mailList("inbox", offset, NOTICE_SUBJECT);
    const notices = page.messages.filter(isNotice);
    total += notices.length;
    unseen += notices.filter((m) => !m.seen).length;
    offset += page.messages.length;
    if (!page.messages.length || offset >= page.total) break;
  }
  return { total, unseen };
}

export async function unreadMail(api: RequestsApi): Promise<number> {
  const [counts, notices] = await Promise.all([api.mailCounts(), countNotices(api)]);
  return Math.max(0, counts.inbox.unseen - notices.unseen);
}

export const STUDIO = "info@jerardaceglia.it";
const same = (a: string | undefined, b: string) => a?.trim().toLowerCase() === b;
// Copia di un'email scritta dallo studio, finita tra quelle in arrivo.
export const isOwnCopy = (m: { from: MailAddress | null; to: MailAddress[] }) =>
  same(m.from?.address, STUDIO) && !m.to.some((a) => same(a.address, STUDIO));
// Avviso del sito allo studio: parte dalla casella dello studio e arriva a lei stessa,
// quindi non l'ha scritto nessuno.
export const isAlert = (m: { from: MailAddress | null; to: MailAddress[] }) => same(m.from?.address, STUDIO) && !isOwnCopy(m);

// Nome e cognome dei pazienti per indirizzo email, presi dagli appuntamenti. Se più
// persone usano lo stesso indirizzo si vedono tutte.
export function patientNames(rows: Booking[]): Map<string, string> {
  const names = new Map<string, Set<string>>();
  for (const b of [...rows].sort((x, y) => y.starts_at.localeCompare(x.starts_at))) {
    const address = b.email?.trim().toLowerCase();
    if (!address || address === STUDIO) continue;
    names.set(address, (names.get(address) ?? new Set()).add(`${b.name} ${b.surname}`.trim()));
  }
  return new Map([...names].map(([address, people]) => [address, [...people].join(" / ")]));
}

// Richieste arrivate dal modulo del sito.
export function useRequests(api: RequestsApi, newCount: number, onChange: () => void) {
  const [rows, setRows] = useState<ContactRequest[] | null>(null); // null: non ancora lette
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(0);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const [list, expiredCount] = await Promise.all([api.list(), api.countExpired()]);
      setRows(list);
      setExpired(expiredCount);
    } catch {
      setError("Non è stato possibile caricare le richieste dal sito. Riprova o esci e rientra.");
    }
  }, [api]);

  // newCount è il numeretto del menù: se cambia, l'elenco si rilegge.
  useEffect(() => {
    void load();
  }, [load, newCount]);

  const run = async (action: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    setError("");
    try {
      await action();
      await load();
      onChange();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };
  return { rows, error, expired, busy, load, run };
}
