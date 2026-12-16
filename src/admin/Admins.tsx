import { useCallback, useEffect, useState } from "react";
import { Loader2, UserPlus } from "lucide-react";
import type { AdminUser, RequestsApi } from "@/admin/api";
import { mailError } from "@/admin/messages";

const ERRORS: Record<string, string> = {
  already_you: "È l'indirizzo con cui sei dentro adesso.",
  too_many: "Ci sono già 5 persone con l'accesso: prima toglilo a qualcuno.",
  invalid: "Controlla che l'indirizzo sia scritto bene.",
};

const button = "px-3 py-1.5 rounded-full text-sm border disabled:opacity-60";
const secondary = button + " bg-white border-stone-300 hover:border-sage-400";

export default function Admins({ api }: { api: RequestsApi }) {
  const [rows, setRows] = useState<AdminUser[] | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api.listAdmins());
    } catch {
      setError("Non è stato possibile caricare gli accessi. Riprova o esci e rientra.");
      setRows((r) => r ?? []);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (action: () => Promise<{ code?: string }>, done: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    const { code } = await action();
    await load();
    setBusy(false);
    if (code) setError(ERRORS[code] ?? mailError(code) ?? "L'operazione non è riuscita. Riprova.");
    else setNotice(done);
    return !code;
  };

  const invite = (address: string) =>
    run(() => api.inviteAdmin(address), `Link di accesso inviato a ${address}. Vale per poco tempo e si usa una volta sola.`);

  if (rows === null) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-sage-600" />
      </div>
    );
  }

  return (
    <main className="max-w-3xl mx-auto px-4 py-6 space-y-6">
      <section className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-6 space-y-4">
        <div>
          <h2 className="text-lg font-medium mb-1">Chi può entrare nell'area riservata</h2>
          <p className="text-sm text-stone-600">
            Ogni persona ha la sua password e il suo codice sul telefono. Chi ha l'accesso vede e modifica tutto, anche i
            dati dei pazienti: aggiungi solo chi ne ha davvero bisogno ed è stato autorizzato per iscritto.
          </p>
        </div>

        <form
          className="flex flex-col sm:flex-row gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await invite(email.trim())) setEmail("");
          }}
        >
          <label className="flex-1">
            <span className="sr-only">Email da aggiungere</span>
            <input
              type="email"
              required
              maxLength={254}
              autoComplete="off"
              placeholder="Email da aggiungere"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 bg-white"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-full bg-sage-700 text-white text-sm hover:bg-sage-800 disabled:opacity-60 inline-flex items-center justify-center gap-2"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />} Dai l'accesso
          </button>
        </form>

        {error && (
          <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm text-sage-800 bg-sage-50 border border-sage-200 rounded-lg px-4 py-3">
            {notice}
          </p>
        )}

        <ul className="divide-y divide-stone-100">
          {rows.map((a) => (
            <li key={a.id} className="py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words">
                  {a.email} {a.you && <span className="text-stone-500">(tu)</span>}
                  <span className={"block text-xs " + (a.active ? "text-sage-700" : "text-clay-800")}>
                    {a.active ? "Accesso attivo" : "In attesa: deve ancora usare il link"}
                  </span>
                </span>
                {!a.you && (
                  <span className="flex flex-wrap gap-2">
                    <button className={secondary} disabled={busy} onClick={() => void invite(a.email)}>
                      Invia un link nuovo
                    </button>
                    <button className={secondary} disabled={busy} onClick={() => setConfirm(a.id)}>
                      Togli l'accesso
                    </button>
                  </span>
                )}
              </div>
              {confirm === a.id && (
                <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2">
                  <p className="mb-2">
                    Togliere l'accesso a {a.email}? I dati dello studio restano. Se in questo momento è dentro, l'accesso si
                    chiude entro un'ora.
                  </p>
                  <div className="flex gap-2">
                    <button
                      className={button + " bg-red-700 border-red-700 text-white hover:bg-red-800"}
                      disabled={busy}
                      onClick={() => {
                        setConfirm(null);
                        void run(() => api.removeAdmin(a.id), `Accesso tolto a ${a.email}.`);
                      }}
                    >
                      Sì, togli
                    </button>
                    <button className={secondary} onClick={() => setConfirm(null)}>
                      No
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
