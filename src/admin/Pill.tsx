import type { ReactNode } from "react";

// Etichetta di stato. Il colore aiuta, ma lo stato è sempre scritto.
// green: pagato; yellow: aspetta qualcosa; orange: seduta già svolta e non pagata;
// gray: il resto. Senza sfondo: ok (confermato) e plain (prossima seduta).
export type Tone = "green" | "yellow" | "orange" | "gray" | "ok" | "plain";
const TONES: Record<Tone, string> = {
  green: "px-2.5 font-normal bg-green-100 text-green-800",
  yellow: "px-2.5 font-normal bg-amber-100 text-amber-800",
  orange: "px-2.5 font-normal bg-orange-200 text-orange-900",
  gray: "px-2.5 font-normal bg-stone-100 text-stone-600",
  ok: "pr-1 text-green-800 font-medium",
  plain: "pr-1 font-normal text-stone-700",
};

export default function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={"inline-block text-[13px] leading-5 rounded-full py-0.5 " + TONES[tone]}>{children}</span>;
}
