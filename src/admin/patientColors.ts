import { createContext, useContext } from "react";

// Un colore per paziente, uguale in tutta l'area riservata. Nasce dal nome mentre si disegna la
// pagina: non si salva da nessuna parte. È solo un aiuto, il nome resta scritto.
// Niente verde: è il colore dell'orario scelto.

export type PatientColor = { solid: string; soft: string; line: string; text: string; dot: string };

// Otto tinte ben distinte; oltre otto pazienti si ripetono più scure.
const HUES = [212, 25, 285, 50, 335, 188, 255, 2];
const shade = (solid: number, dot: number) => (h: number): PatientColor => ({
  solid: `hsl(${h} 72% ${solid}%)`,
  soft: `hsl(${h} 70% ${solid + 7}%)`,
  line: `hsl(${h} 50% 42%)`,
  text: `hsl(${h} 60% 18%)`,
  dot: `hsl(${h} 62% ${dot}%)`, // cerchietto accanto al nome
});
const PALETTE = [...HUES.map(shade(86, 60)), ...HUES.map(shade(74, 45)), ...HUES.map(shade(64, 30))];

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
    const tier = Math.floor(used.size / HUES.length) * HUES.length;
    let i = hash(key) % HUES.length;
    while (used.has(tier + i)) i = (i + 1) % HUES.length;
    i += tier;
    used.add(i);
    map.set(key, i);
  }
  return (name) => PALETTE[map.get(keyOf(name)) ?? hash(keyOf(name)) % HUES.length];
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
