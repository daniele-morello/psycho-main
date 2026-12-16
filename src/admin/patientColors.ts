import { createContext, useContext } from "react";

// Un colore per paziente, uguale in tutta l'area riservata. Nasce dal nome mentre si disegna la
// pagina: non si salva da nessuna parte. È solo un aiuto, il nome resta scritto.

export type PatientColor = { dot: string; soft: string; text: string };

// Tavolozza «Ufficio», tenue: blu, rosso, verde, viola, arancio, turchese, rosa, marrone.
// Il testo bianco ci si legge sopra (contrasto almeno 4,5). Oltre otto pazienti si
// ripetono più scuri.
const BASES = ["#4472a8", "#c0504d", "#558245", "#80619e", "#ad632b", "#33818b", "#b0598a", "#7a6a5c"];
// Mescola un colore con il bianco (255) o con il nero (0).
const mix = (hex: string, amount: number, to: 0 | 255) =>
  `rgb(${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - amount) + to * amount)).join(" ")})`;
const shade = (light: number, dark: number) => (hex: string): PatientColor => ({
  dot: mix(hex, dark, 0), // pieno: cerchietto con le iniziali e appuntamento confermato
  soft: mix(hex, light, 255),
  text: mix(hex, 0.6, 0),
});
const PALETTE = [...BASES.map(shade(0.9, 0)), ...BASES.map(shade(0.82, 0.3)), ...BASES.map(shade(0.74, 0.5))];

// Iniziali della prima e dell'ultima parola del nome.
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/);
  return [words[0], ...(words.length > 1 ? [words[words.length - 1]] : [])]
    .map((w) => [...w][0] ?? "")
    .join("")
    .toUpperCase();
}

const keyOf = (name: string) => name.trim().toLowerCase();
function hash(s: string): number {
  let h = 7;
  for (const ch of s) h = (h * 31 + ch.codePointAt(0)!) % 1_000_003;
  return h;
}

// Ognuno parte dal colore legato al suo nome; se è già preso, passa al successivo.
// I nomi vanno dati dal primo inserito all'ultimo: così un paziente nuovo non
// cambia il colore degli altri. Oltre 24 pazienti i colori si ripetono.
export function patientColors(names: string[]): (name: string) => PatientColor {
  const map = new Map<string, number>();
  let used = new Set<number>();
  for (const key of new Set(names.map(keyOf))) {
    if (used.size === PALETTE.length) used = new Set();
    const tier = Math.floor(used.size / BASES.length) * BASES.length;
    let i = hash(key) % BASES.length;
    while (used.has(tier + i)) i = (i + 1) % BASES.length;
    i += tier;
    used.add(i);
    map.set(key, i);
  }
  return (name) => PALETTE[map.get(keyOf(name)) ?? hash(keyOf(name)) % BASES.length];
}

// Colori calcolati una volta sola, su tutti i pazienti, da chi apre l'area.
export const PatientColors = createContext(patientColors([]));
export const usePatientColors = () => useContext(PatientColors);

// Confermato: pieno, lo stesso colore del cerchietto. Da confermare: chiaro e
// tratteggiato in quel colore.
export const patientStyle = (c: PatientColor, tentative: boolean) =>
  tentative
    ? { color: c.text, background: c.soft, border: `1.5px dashed ${c.dot}` }
    : { color: "#fff", background: c.dot, border: "1px solid #fff" };
