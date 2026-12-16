import { useState } from "react";
import { Copy, Loader2, Send } from "lucide-react";
import { REPLY_MAX, type MailTarget, type RequestsApi } from "@/admin/api";
import { mailErrorOr, type Message } from "@/admin/messages";

// Email già pronta: si può inviare subito o modificare. Parte dalla casella dello
// studio, con la stessa veste grafica di tutte le altre. Il testo non viene salvato.
export default function MailBox({
  api,
  target,
  to,
  who,
  message,
  onText,
  onSent,
  onClose,
}: {
  api: RequestsApi;
  target: MailTarget;
  to: string | null; // null = nessuna email: si può solo copiare il testo
  who: string;
  message: Message;
  onText?: (text: string) => void; // per conservare la bozza
  onSent: (notice: string, sent: boolean) => void; // sent = false: solo copiato
  onClose: () => void;
}) {
  const [subject, setSubject] = useState(message.subject);
  const [text, setText] = useState(message.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const send = async () => {
    setBusy(true);
    setError("");
    const code = await api.sendMail(target, { ...message, subject, text }).then((x) => x.code, () => "mail_uncertain");
    setBusy(false);
    if (code) setError(mailErrorOr(code));
    else onSent(`Email inviata a ${to}. Una copia arriva in info@jerardaceglia.it.`, true);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      onSent("Testo copiato: ora puoi mandarlo in un altro modo.", false);
    } catch {
      setError("Copia non riuscita: seleziona il testo e copialo a mano.");
    }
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
          {to ? `A ${to}, da info@jerardaceglia.it.` : "Non ha un'email: copia il testo e mandalo in un altro modo."}
        </span>
      </p>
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
          {to ? "Invia" : "Copia il testo"}
        </button>
        <button type="button" disabled={busy} onClick={onClose} className="px-4 py-2 rounded-full border border-stone-300 bg-white">
          Non ora
        </button>
        {to && (
          <a
            href={`mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text.replace(/\n/g, "\r\n"))}`}
            className="self-center sm:ml-auto text-xs text-stone-600 underline underline-offset-2"
          >
            Apri nel programma di posta
          </a>
        )}
      </div>
    </form>
  );
}
