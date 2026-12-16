import type { PaymentSettings, TransferDetails } from "@/admin/api";

// Prezzo e coordinate del bonifico: controlli usati dal tab «Pagamento e
// disdetta» e dal riquadro che compare quando si chiede un bonifico.

// IBAN senza spazi e maiuscolo; controllo di formato e cifre di controllo (mod 97).
export const normalizeIban = (s: string) => s.replace(/\s+/g, "").toUpperCase();
export function ibanValid(iban: string): boolean {
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const n = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
    for (const digit of n) rest = (rest * 10 + Number(digit)) % 97;
  }
  return rest === 1;
}

// "70", "70,5", "70,50" o "70.50" -> centesimi; null se vuoto; NaN se non valido.
export function parsePrice(text: string): number | null {
  const t = text.trim().replace(/\s|€/g, "").replace(",", ".");
  if (!t) return null;
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(t)) return Number.NaN;
  return Math.round(Number(t) * 100);
}
export const priceText = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2).replace(".", ","));

export const PRICE_ERROR = "Prezzo: scrivi un importo tra 1 e 1000 euro, ad esempio 70 o 70,50.";
export const IBAN_ERROR = "IBAN: controlla di averlo scritto per intero e senza errori.";
export const HOLDER_ERROR = "Intestatario: tra 2 e 100 caratteri.";
export const priceOutOfRange = (cents: number) => Number.isNaN(cents) || cents < 100 || cents > 100_000;
export const holderInvalid = (holder: string) => holder.length < 2 || holder.length > 100;

export const REASON_MAX = 140; // limite dei bonifici
export const REASON_ERROR = "Causale: non può essere vuota.";

// reason: null = causale automatica, segue modalità e nome del paziente.
export type TransferDraft = { holder: string; iban: string; price: string; reason: string | null };

export const transferDraft = (p: PaymentSettings | null): TransferDraft => ({
  holder: p?.bank_holder ?? "",
  iban: p?.bank_iban ?? "",
  price: priceText(p?.online_price_cents ?? null),
  reason: null,
});

// Qui servono tutti: senza, il paziente non può fare il bonifico.
export function checkTransfer(d: TransferDraft): { errors: string[]; details: TransferDetails } {
  const cents = parsePrice(d.price) ?? Number.NaN;
  const details = { holder: d.holder.trim(), iban: normalizeIban(d.iban), price_cents: cents, reason: d.reason?.trim() ?? null };
  const errors = [
    holderInvalid(details.holder) ? HOLDER_ERROR : "",
    ibanValid(details.iban) ? "" : IBAN_ERROR,
    priceOutOfRange(cents) ? PRICE_ERROR : "",
    details.reason === "" ? REASON_ERROR : "",
  ].filter(Boolean);
  return { errors, details };
}
