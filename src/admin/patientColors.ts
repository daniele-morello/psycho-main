import { createContext, useContext } from "react";

// Un colore per paziente, uguale in tutta l'area riservata. Nasce dal nome mentre si disegna la
// pagina: non si salva da nessuna parte. È solo un aiuto, il nome resta scritto.

export type PatientColor = { solid: string; soft: string; line: string; text: string; dot: string };

// Tavolozza «Calendario»: azzurro, rosso, verde, viola, arancio, blu, rosa, grigio.
// Oltre otto pazienti si ripetono più scuri.
const BASES = ["#0277bd", "#d50000", "#0b8043", "#8e24aa", "#d8430f", "#3f51b5", "#c2185b", "#616161"];
// Mescola un colore con il bianco (255) o con il nero (0).
const mix = (hex: string, amount: number, to: 0 | 255) =>
  `rgb(${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - amount) + to * amount)).join(" ")})`;
const shade = (light: number, dark: number) => (hex: string): PatientColor => ({
  solid: mix(hex, light, 255),
  soft: mix(hex, light + 0.14, 255),
  line: mix(hex, dark, 0),
  text: mix(hex, 0.6, 0),
  dot: mix(hex, dark, 0), // cerchietto con le iniziali
});
const PALETTE = [...BASES.map(shade(0.76, 0)), ...BASES.map(shade(0.64, 0.3)), ...BASES.map(shade(0.52, 0.5))];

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

// Confermato: pieno, con una riga a sinistra. Da confermare: chiaro e tratteggiato.
export const patientStyle = (c: PatientColor, tentative: boolean) => ({
  color: c.text,
  background: tentative ? c.soft : c.solid,
  border: tentative ? `1px dashed ${c.line}` : "1px solid transparent",
  borderLeft: tentative ? `1px dashed ${c.line}` : `3px solid ${c.line}`,
});
