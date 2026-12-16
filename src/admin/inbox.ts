import { useCallback, useEffect, useState } from "react";
import type { ContactRequest, MailSummary, RequestsApi, RequestStatus } from "@/admin/api";

// Parti comuni della scheda Messaggi: richieste dal sito e avvisi automatici.

export const STATUS_LABEL: Record<RequestStatus, string> = { new: "Nuova", contacted: "Ricontattata", closed: "Chiusa" };
export const STATUS_BADGE: Record<RequestStatus, string> = {
  new: "bg-clay-200 text-clay-900",
  contacted: "bg-sage-100 text-sage-800",
  closed: "bg-stone-200 text-stone-600",
};
export const fullName = (r: ContactRequest) => [r.name, r.surname].filter(Boolean).join(" ");

// A ogni richiesta dal sito parte anche un avviso verso la casella dello studio
// (send-confirmation-email). Qui si vede già la richiesta: l'avviso non si mostra,
// ma resta nella casella.
const NOTICE_SUBJECT = "Nuova richiesta di contatto";
export const isNotice = (m: MailSummary) =>
  m.subject.trim() === NOTICE_SUBJECT && /[@.](jerardaceglia\.it|resend\.dev)$/i.test(m.from?.address ?? "");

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
