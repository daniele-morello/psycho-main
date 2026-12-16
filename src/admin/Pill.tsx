import type { ReactNode } from "react";

// Etichetta di stato. Il colore aiuta, ma lo stato è sempre scritto.
// green: pagato o prossima seduta; blue: confermato; yellow: aspetta qualcosa;
// orange: seduta già svolta e non pagata; gray: il resto.
export type Tone = "green" | "blue" | "yellow" | "orange" | "gray";
const TONES: Record<Tone, string> = {
  green: "bg-green-100 text-green-800",
  blue: "bg-blue-100 text-blue-800",
  yellow: "bg-amber-100 text-amber-800",
  orange: "bg-orange-200 text-orange-900",
  gray: "bg-stone-100 text-stone-600",
};

export default function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={"inline-block text-[13px] leading-5 font-normal rounded-full px-2.5 py-0.5 " + TONES[tone]}>{children}</span>;
}
