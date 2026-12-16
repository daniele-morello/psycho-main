import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Loader2, StickyNote } from "lucide-react";
import { NOTE_MAX, type PatientNote, type RequestsApi } from "@/admin/api";

// Note organizzative del paziente. Si leggono solo quando si apre la sua scheda.
//
// PRIVACY: niente contenuti clinici, come dichiarato nell'informativa.

const dateFmt = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "long", year: "numeric" });
const link = "text-xs text-stone-500 underline underline-offset-2 disabled:opacity-60";
const round = "px-3 py-1.5 rounded-full text-sm border disabled:opacity-60";
const primary = round + " bg-sage-700 border-sage-700 text-white hover:bg-sage-800";
const secondary = round + " bg-white border-stone-300 hover:border-sage-400";

export default function PatientNotes({
  api,
  roots,
  target,
}: {
  api: RequestsApi;
  roots: string[]; // tutte le prime prenotazioni del paziente
  target: string; // quella a cui si legano le note nuove
}) {
  const [notes, setNotes] = useState<PatientNote[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null); // id della nota, "new" oppure null
  const [text, setText] = useState("");
  const [asking, setAsking] = useState<string | null>(null); // nota da eliminare
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const ids = roots.join(",");
  const load = useCallback(() => api.listNotes(ids.split(",")), [api, ids]);
  useEffect(() => {
    let active = true;
    load().then(
      (list) => active && setNotes(list),
      () => active && setError("Non è stato possibile caricare le note. Chiudi e riapri la scheda."),
    );
    return () => {
      active = false;
    };
  }, [load]);

  // Se il salvataggio non riesce, il testo scritto resta nel riquadro.
  const run = async (change: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await change();
      setEditing(null);
      setAsking(null);
      setNotes(await load());
    } catch {
      setError("L'operazione non è riuscita. Riprova.");
    }
    setBusy(false);
  };
  const open = (id: string, value: string) => {
    setEditing(id);
    setText(value);
    setAsking(null);
    setError("");
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) return setError("Scrivi la nota prima di salvare.");
    void run(() => (editing && editing !== "new" ? api.updateNote(editing, body) : api.addNote(target, body)));
  };

  const form = (
    <form onSubmit={save} className="space-y-2">
      <label className="block">
        <span className="sr-only">Testo della nota</span>
        <textarea
          autoFocus
          rows={3}
          maxLength={NOTE_MAX}
          autoComplete="off"
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          placeholder="Per esempio: preferisce il pomeriggio"
          className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-sage-500 focus:ring-2 focus:ring-sage-200"
        />
      </label>
      <p className="text-xs text-stone-600">Solo appunti pratici: niente salute, diagnosi o contenuti delle sedute.</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={primary + " inline-flex items-center gap-1.5"}>
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} Salva nota
        </button>
        <button type="button" disabled={busy} className={secondary} onClick={() => setEditing(null)}>
          Annulla
        </button>
      </div>
    </form>
  );

  return (
    <section aria-label="Note" className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium inline-flex items-center gap-1.5">
          <StickyNote className="w-4 h-4 text-stone-500" /> Note
        </h3>
        {notes && editing !== "new" && (
          <button className={secondary} disabled={busy} onClick={() => open("new", "")}>
            Aggiungi nota
          </button>
        )}
      </div>
      {editing === "new" && form}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {!notes && !error && <Loader2 className="w-4 h-4 animate-spin text-sage-600" />}
      {notes?.length === 0 && editing !== "new" && <p className="text-stone-500">Nessuna nota.</p>}
      {!!notes?.length && (
        <ul className="space-y-2">
          {notes.map((n) => (
            <li key={n.id} className="rounded-lg border border-stone-200 bg-white px-3 py-2">
              {editing === n.id ? (
                form
              ) : (
                <>
                  <p className="whitespace-pre-wrap break-words">{n.body}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
                    <span>{dateFmt.format(new Date(n.created_at))}</span>
                    {asking === n.id ? (
                      <>
                        <span className="text-stone-800">Eliminare questa nota?</span>
                        <button className={link + " text-red-700"} disabled={busy} onClick={() => void run(() => api.deleteNote(n.id))}>
                          Sì, elimina
                        </button>
                        <button className={link} disabled={busy} onClick={() => setAsking(null)}>
                          No
                        </button>
                      </>
                    ) : (
                      <>
                        <button className={link} disabled={busy} onClick={() => open(n.id, n.body)}>
                          Modifica
                        </button>
                        <button className={link} disabled={busy} onClick={() => setAsking(n.id)}>
                          Elimina
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
