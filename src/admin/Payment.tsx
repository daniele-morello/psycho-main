import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import type { PaymentSettings, RequestsApi } from "@/admin/api";
import {
  HOLDER_ERROR,
  holderInvalid,
  IBAN_ERROR,
  ibanValid,
  normalizeIban,
  parsePrice,
  PRICE_ERROR,
  priceOutOfRange,
  priceText,
} from "@/admin/transfer";
import {
  bankLines,
  cancellationText,
  formatEuro,
  paymentDeadlineText,
  platformText,
  transferReason,
  videoInstructionsText,
} from "@/lib/paymentText";

const inputClass =
  "px-3 py-2 rounded-lg border border-stone-300 bg-white text-stone-800 focus:outline-none focus:border-sage-500 focus:ring-2 focus:ring-sage-200";

type Draft = Omit<PaymentSettings, "online_price_cents"> & { price: string };

const toDraft = (p: PaymentSettings): Draft => ({
  ...p,
  price: priceText(p.online_price_cents),
});

const HOURS = {
  payment_window_hours: { min: 1, max: 336, label: "Tempo per fare il bonifico dalla richiesta (ore)" },
  payment_cutoff_hours: { min: 0, max: 336, label: "Bonifico comunque entro (ore prima della seduta)" },
  refund_notice_hours: { min: 0, max: 720, label: "Modifica e disdetta del paziente (ore prima della seduta)" },
} as const;
type HoursField = keyof typeof HOURS;

export default function Payment({ api }: { api: RequestsApi }) {
  const [saved, setSaved] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const load = useCallback(async () => {
    try {
      const d = toDraft(await api.getPayment());
      setSaved(d);
      setDraft(d);
    } catch {
      setLoadError(true);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const cents = draft ? parsePrice(draft.price) : null;
  const errors = useMemo(() => {
    if (!draft) return [];
    const e: string[] = [];
    if (cents !== null && priceOutOfRange(cents)) e.push(PRICE_ERROR);
    const iban = normalizeIban(draft.bank_iban ?? "");
    if (iban && !ibanValid(iban)) e.push(IBAN_ERROR);
    const holder = (draft.bank_holder ?? "").trim();
    if (holder && holderInvalid(holder)) e.push(HOLDER_ERROR);
    (Object.keys(HOURS) as HoursField[]).forEach((k) => {
      const v = draft[k];
      if (!Number.isInteger(v) || v < HOURS[k].min || v > HOURS[k].max) {
        e.push(`${HOURS[k].label}: un numero intero tra ${HOURS[k].min} e ${HOURS[k].max}.`);
      }
    });
    return e;
  }, [draft, cents]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  if (loadError) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-6">
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
          Non è stato possibile caricare le impostazioni di pagamento. Riprova o esci e rientra.
        </p>
      </main>
    );
  }
  if (!draft) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-sage-600" />
      </div>
    );
  }

  const update = (patch: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setState("idle");
  };

  const save = async () => {
    if (errors.length) return;
    setState("saving");
    const clean = (s: string | null) => (s && s.trim() ? s.trim() : null);
    const payload: PaymentSettings = {
      online_price_cents: cents,
      payment_window_hours: draft.payment_window_hours,
      payment_cutoff_hours: draft.payment_cutoff_hours,
      refund_notice_hours: draft.refund_notice_hours,
      cancellation_note: clean(draft.cancellation_note),
      video_platform: clean(draft.video_platform),
      video_instructions: clean(draft.video_instructions),
      bank_holder: clean(draft.bank_holder),
      bank_iban: clean(normalizeIban(draft.bank_iban ?? "")),
    };
    try {
      await api.savePayment(payload);
      const d = toDraft(payload);
      setSaved(d);
      setDraft(d);
      setState("saved");
    } catch {
      setState("error");
    }
  };

  const terms: PaymentSettings = {
    ...draft,
    online_price_cents: Number.isNaN(cents) ? null : cents,
    bank_iban: normalizeIban(draft.bank_iban ?? "") || null,
  };
  const transferReady = terms.online_price_cents !== null && !!terms.bank_holder?.trim() && !!terms.bank_iban;

  return (
    <main className="max-w-3xl mx-auto px-4 py-6 space-y-6">
      <section className="bg-white rounded-2xl border border-stone-200 p-6 space-y-5">
        <div>
          <h2 className="text-lg font-medium mb-1">Pagamento con bonifico anticipato</h2>
          <p className="text-sm text-stone-500">
            Vale per ogni seduta, online o in presenza, quando scegli «Chiedi il bonifico»: invii le coordinate e
            confermi l'appuntamento solo quando lo ricevi. Con «Conferma» l'appuntamento è confermato subito.
          </p>
          <p className={"text-sm mt-2 " + (transferReady ? "text-sage-700" : "text-clay-800")}>
            {transferReady
              ? "Puoi chiedere il bonifico."
              : "Per chiedere il bonifico servono prezzo, intestatario e IBAN. Finché mancano li dovrai scrivere a ogni richiesta."}
          </p>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block text-sm">
            <span className="block text-stone-700 font-medium mb-2">Intestatario del conto</span>
            <input
              maxLength={100}
              value={draft.bank_holder ?? ""}
              onChange={(e) => update({ bank_holder: e.target.value })}
              autoComplete="off"
              className={inputClass + " w-full"}
            />
          </label>
          <label className="block text-sm">
            <span className="block text-stone-700 font-medium mb-2">IBAN</span>
            <input
              maxLength={42}
              value={draft.bank_iban ?? ""}
              onChange={(e) => update({ bank_iban: e.target.value })}
              autoComplete="off"
              spellCheck={false}
              className={inputClass + " w-full font-mono uppercase"}
            />
          </label>
        </div>
        <div className="text-sm">
          <p className="text-stone-700 font-medium mb-2">Causale</p>
          <p className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2">
            Seduta di psicoterapia <em>modalità</em> <em>Nome Cognome</em>
          </p>
          <p className="text-xs text-stone-500 mt-1">
            Si compila da sola: «in presenza» oppure «online», con nome e cognome del paziente. Quando chiedi un bonifico
            puoi cambiarla per quella volta. Resta scritta negli estratti
            conto tuoi e del paziente.
          </p>
        </div>

        <label className="block text-sm">
          <span className="block text-stone-700 font-medium mb-2">Prezzo (€)</span>
          <input
            inputMode="decimal"
            value={draft.price}
            onChange={(e) => update({ price: e.target.value })}
            placeholder="Ad esempio 70"
            className={inputClass + " w-32"}
          />
          <span className="block text-xs text-stone-500 mt-1">
            Compare già scritto quando chiedi un bonifico, e lì puoi cambiarlo per quella sola richiesta.
          </span>
        </label>

        <div className="grid sm:grid-cols-2 gap-4">
          {(Object.keys(HOURS) as HoursField[]).filter((k) => k !== "refund_notice_hours").map((k) => (
            <label key={k} className="block text-sm">
              <span className="block text-stone-700 font-medium mb-2">{HOURS[k].label}</span>
              <input
                type="number"
                min={HOURS[k].min}
                max={HOURS[k].max}
                step={1}
                value={Number.isNaN(draft[k]) ? "" : draft[k]}
                onChange={(e) => update({ [k]: e.target.valueAsNumber } as Partial<Draft>)}
                className={inputClass + " w-24"}
              />
            </label>
          ))}
        </div>

      </section>

      <section className="bg-white rounded-2xl border border-stone-200 p-6 space-y-5">
        <h2 className="text-lg font-medium">Modifica e disdetta</h2>
        <label className="block text-sm">
          <span className="block text-stone-700 font-medium mb-2">Il paziente può modificare o annullare fino a</span>
          <span className="flex items-center gap-2">
            <input
              type="number"
              min={HOURS.refund_notice_hours.min}
              max={HOURS.refund_notice_hours.max}
              step={1}
              value={Number.isNaN(draft.refund_notice_hours) ? "" : draft.refund_notice_hours}
              onChange={(e) => update({ refund_notice_hours: e.target.valueAsNumber })}
              className={inputClass + " w-24"}
            />
            ore prima della seduta
          </span>
          <span className="block text-xs text-stone-500 mt-2">
            Nelle email di conferma, di richiesta del bonifico e di cambio orario ci sono i pulsanti «Modifica» e «Annulla»: funzionano fino a
            questo termine. Entro lo stesso termine chi ha già pagato ha diritto al rimborso completo. Se lo cambi, vale subito anche per le
            email già inviate, che però riportano il termine di quando sono partite. Con 0 si può fino all'inizio della seduta.
          </span>
        </label>

        <label className="block text-sm">
          <span className="block text-stone-700 font-medium mb-2">Nota sulla disdetta (facoltativa)</span>
          <textarea
            rows={2}
            maxLength={500}
            value={draft.cancellation_note ?? ""}
            onChange={(e) => update({ cancellation_note: e.target.value })}
            placeholder="Ad esempio: dopo questo termine chiama lo studio."
            className={inputClass + " w-full resize-none"}
          />
        </label>
      </section>

      <section className="bg-white rounded-2xl border border-stone-200 p-6 space-y-5">
        <h2 className="text-lg font-medium">Videochiamata</h2>
        <label className="block text-sm">
          <span className="block text-stone-700 font-medium mb-2">Piattaforma</span>
          <input
            maxLength={60}
            value={draft.video_platform ?? ""}
            onChange={(e) => update({ video_platform: e.target.value })}
            placeholder="Il nome del servizio che usi"
            className={inputClass + " w-full sm:w-80"}
          />
          <span className="block text-xs text-stone-500 mt-1">
            Scegli un servizio con un contratto sul trattamento dei dati e server nell'UE. Evita le app di
            messaggistica.
          </span>
        </label>
        <label className="block text-sm">
          <span className="block text-stone-700 font-medium mb-2">Istruzioni per il paziente (facoltative)</span>
          <textarea
            rows={2}
            maxLength={500}
            value={draft.video_instructions ?? ""}
            onChange={(e) => update({ video_instructions: e.target.value })}
            placeholder="Ad esempio: riceverai il link il giorno prima della seduta."
            className={inputClass + " w-full resize-none"}
          />
        </label>
      </section>

      <section className="bg-sage-50 rounded-2xl border border-sage-200 p-6 text-sm space-y-2">
        <h2 className="text-base font-medium mb-1">Cosa riceverà il paziente nella richiesta di bonifico</h2>
        <p>
          <strong>Importo:</strong>{" "}
          {terms.online_price_cents !== null ? formatEuro(terms.online_price_cents) : "non impostato"}
        </p>
        <p>
          <strong>Coordinate:</strong>{" "}
          {bankLines(terms, transferReason("in_presenza", "", ""))?.join(" · ") ?? "intestatario e IBAN non impostati"}
          {terms.bank_iban && !ibanValid(terms.bank_iban) ? " (IBAN da controllare)" : ""}
        </p>
        <p>
          <strong>Scadenza:</strong> {paymentDeadlineText(terms)}
        </p>
        <p>
          <strong>Disdetta:</strong> {cancellationText(terms)}
        </p>
        <p>
          <strong>Piattaforma usata:</strong> {platformText(terms) ?? "non impostata"}
        </p>
        {videoInstructionsText(terms) && (
          <p>
            <strong>Videochiamata:</strong> {videoInstructionsText(terms)}
          </p>
        )}
      </section>

      <div className="sticky bottom-0 bg-stone-100/95 backdrop-blur py-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div className="text-sm">
          {errors.length > 0 ? (
            <ul role="alert" className="text-red-700 space-y-1">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          ) : state === "saved" ? (
            <p className="text-sage-700 inline-flex items-center gap-1">
              <CheckCircle2 className="w-4 h-4" /> Impostazioni salvate.
            </p>
          ) : state === "error" ? (
            <p role="alert" className="text-red-700">Le impostazioni non sono state salvate. Riprova.</p>
          ) : null}
        </div>
        <div className="flex gap-2 shrink-0">
          <button
            onClick={() => {
              setDraft(saved);
              setState("idle");
            }}
            disabled={!dirty || state === "saving"}
            className="px-4 py-2 rounded-full border border-stone-300 bg-white text-sm disabled:opacity-50"
          >
            Annulla modifiche
          </button>
          <button
            onClick={() => void save()}
            disabled={!dirty || errors.length > 0 || state === "saving"}
            className="px-5 py-2 rounded-full bg-sage-700 text-white text-sm hover:bg-sage-800 disabled:opacity-50 inline-flex items-center gap-2"
          >
            {state === "saving" && <Loader2 className="w-4 h-4 animate-spin" />}
            Salva
          </button>
        </div>
      </div>
    </main>
  );
}
