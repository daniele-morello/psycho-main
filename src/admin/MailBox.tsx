import { useState } from "react";
import { Copy, Loader2, Send } from "lucide-react";
import { REPLY_MAX, type MailTarget, type RequestsApi } from "@/admin/api";
import { mailErrorOr, sentNotice, type Message } from "@/admin/messages";

// Email già pronta: si può inviare subito o modificare. Parte dalla casella dello
// studio, con la stessa veste grafica di tutte le altre. Il testo non viene salvato.
//
// Con `pending` l'email accompagna un cambio (conferma, rifiuto, spostamento...)
// che si salva solo premendo uno dei pulsanti: chiudendo il riquadro non cambia nulla.
export type PendingChange = {
  note: string; // cosa succede confermando
  submit: string; // es. «Conferma»: diventa «Conferma e invia»
  back: string; // pulsante che lascia tutto com'era
  // Salva il cambio. Restituisce il testo da inviare, oppure l'errore.
  apply: (text: string) => Promise<{ error: string } | { text: string }>;
  onFailed: (message: Message, error: string) => void; // cambio salvato, email no
  onSkipped: () => void; // cambio salvato, senza email
};

export default function MailBox({
  api,
  target,
  to,
  who,
  message,
  failure = "",
  pending,
  onText,
  onSent,
  onClose,
}: {
  api: RequestsApi;
  target: MailTarget;
  to: string | null; // null = nessuna email: si può solo copiare il testo
  who: string;
  message: Message;
  failure?: string; // errore di un invio precedente
  pending?: PendingChange;
  onText?: (text: string) => void; // per conservare la bozza
  onSent: (notice: string, sent: boolean) => void; // sent = false: solo copiato
  onClose: () => void;
}) {
  const [subject, setSubject] = useState(message.subject);
  const [text, setText] = useState(message.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(failure);

  const save = async (): Promise<string | null> => {
    if (!pending) return text;
    const result = await pending.apply(text);
    if ("text" in result) return result.text;
    setError(result.error);
    return null;
  };

  const send = async () => {
    setBusy(true);
    setError("");
    const body = await save();
    if (body === null) return setBusy(false);
    const mail = { ...message, subject, text: body };
    const { code, saved } = await api.sendMail(target, mail).catch(() => ({ code: "mail_uncertain", saved: false }));
    setBusy(false);
    if (!code) onSent(sentNotice(to ?? "", !!saved), true);
    else if (pending) pending.onFailed(mail, mailErrorOr(code));
    else setError(mailErrorOr(code));
  };

  const skip = async () => {
    setBusy(true);
    setError("");
    const body = await save();
    setBusy(false);
    if (body !== null) pending?.onSkipped();
  };

  const copy = async () => {
    setError("");
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      setError("Copia non riuscita: seleziona il testo e copialo a mano.");
      return;
    }
    setBusy(true);
    const body = await save();
    setBusy(false);
    if (body !== null) onSent("Messaggio copiato: ora incollalo su WhatsApp o in un SMS.", false);
  };

  const field =
    "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-sage-500 focus:ring-2 focus:ring-sage-200";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void (to ? send() : copy());
      }}
      className="mt-3 rounded-xl border border-sage-200 bg-sage-50 p-3 sm:p-4 text-sm space-y-3"
    >
      <p>
        <span className="font-medium">Messaggio per {who}</span>
        <span className="block text-xs text-stone-600 break-words">
          {to ? `A ${to}, da info@jerardaceglia.it.` : "Nessuna email in scheda."}
        </span>
      </p>
      {pending && (
        <p className="rounded-lg border border-clay-200 bg-clay-50 px-3 py-2">
          {pending.note} <strong>Finché non confermi qui sotto non cambia nulla.</strong>
        </p>
      )}
      {to && (
        <label className="block">
          <span className="block text-xs text-stone-600 mb-1">Oggetto</span>
          <input
            value={subject}
            required
            maxLength={150}
            disabled={busy}
            onChange={(e) => setSubject(e.target.value)}
            className={field}
          />
        </label>
      )}
      <label className="block">
        <span className="block text-xs text-stone-600 mb-1">Testo</span>
        <textarea
          value={text}
          required
          maxLength={REPLY_MAX}
          rows={Math.min(16, Math.max(8, text.split("\n").length + 2))}
          disabled={busy}
          onChange={(e) => {
            setText(e.target.value);
            onText?.(e.target.value);
          }}
          className={field}
        />
      </label>
      {to && "booking_id" in target && target.manage && (
        <p className="text-xs text-stone-600">
          Sotto la firma si aggiungono da soli i pulsanti <strong>Modifica</strong> e <strong>Annulla</strong>, con cui la persona può
          chiedere un altro orario o disdire.
        </p>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-sage-700 text-white hover:bg-sage-800 disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : to ? <Send className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          {pending ? `${pending.submit} e ${to ? "invia" : "copia il messaggio"}` : to ? "Invia" : "Copia il messaggio"}
        </button>
        {pending && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void skip()}
            className="px-4 py-2 rounded-full border border-stone-300 bg-white"
          >
            {pending.submit} senza {to ? "email" : "messaggio"}
          </button>
        )}
        <button type="button" disabled={busy} onClick={onClose} className="px-4 py-2 rounded-full border border-stone-300 bg-white">
          {pending ? pending.back : "Non ora"}
        </button>
        {to && !pending && (
          <a
            href={`mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text.replace(/\n/g, "\r\n"))}`}
            className="self-center sm:ml-auto text-xs text-stone-600 underline underline-offset-2"
          >
            Apri nel programma di posta
          </a>
        )}
      </div>
      {!to && (
        <p className="text-xs text-stone-600">
          Questo paziente non ha un'email: incolla il messaggio su WhatsApp o in un SMS. Se non lo mandi tu, non riceve nulla.
        </p>
      )}
    </form>
  );
}
