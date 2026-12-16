import { REASON_MAX, type TransferDraft } from "@/admin/transfer";

const inputClass =
  "px-3 py-2 rounded-lg border border-stone-300 bg-white text-stone-800 focus:outline-none focus:border-sage-500 focus:ring-2 focus:ring-sage-200";

// Coordinate e prezzo di un singolo bonifico. Partono dai dati del tab
// «Pagamento e disdetta»; le modifiche valgono solo per questa richiesta.
export default function TransferFields({
  value,
  reason,
  onChange,
}: {
  value: TransferDraft;
  reason: string; // causale automatica, composta da modalità e nome del paziente
  onChange: (value: TransferDraft) => void;
}) {
  return (
    <div className="rounded-lg border border-sage-200 bg-white p-4 space-y-3">
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block text-sm">
          <span className="block text-stone-700 font-medium mb-1">Intestatario del conto</span>
          <input
            maxLength={100}
            autoComplete="off"
            value={value.holder}
            onChange={(e) => onChange({ ...value, holder: e.target.value })}
            className={inputClass + " w-full"}
          />
        </label>
        <label className="block text-sm">
          <span className="block text-stone-700 font-medium mb-1">IBAN</span>
          <input
            maxLength={42}
            autoComplete="off"
            spellCheck={false}
            value={value.iban}
            onChange={(e) => onChange({ ...value, iban: e.target.value })}
            className={inputClass + " w-full font-mono uppercase"}
          />
        </label>
      </div>
      <label className="block text-sm">
        <span className="block text-stone-700 font-medium mb-1">Prezzo (€)</span>
        <input
          inputMode="decimal"
          autoComplete="off"
          placeholder="Ad esempio 70"
          value={value.price}
          onChange={(e) => onChange({ ...value, price: e.target.value })}
          className={inputClass + " w-32"}
        />
      </label>
      <div className="text-sm">
        <label className="block">
          <span className="block text-stone-700 font-medium mb-1">Causale</span>
          <input
            maxLength={REASON_MAX}
            autoComplete="off"
            value={value.reason ?? reason}
            onChange={(e) => onChange({ ...value, reason: e.target.value })}
            className={inputClass + " w-full"}
          />
        </label>
        {value.reason !== null && value.reason !== reason && (
          <button
            type="button"
            onClick={() => onChange({ ...value, reason: null })}
            className="mt-1 text-xs text-stone-600 underline underline-offset-2"
          >
            Rimetti la causale automatica
          </button>
        )}
      </div>
      <p className="text-xs text-stone-500">
        Le modifiche valgono solo per questa richiesta: i dati in Impostazioni, «Pagamento e disdetta», non cambiano.
      </p>
    </div>
  );
}
