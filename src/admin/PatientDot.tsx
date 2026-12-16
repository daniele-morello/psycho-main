import { usePatientColors } from "@/admin/patientColors";

// Cerchietto con le iniziali, nel colore che il paziente ha nel calendario.
// Le iniziali si ricavano dal nome già scritto accanto: prima e ultima parola.
export default function PatientDot({ name }: { name: string }) {
  const c = usePatientColors()(name);
  const words = name.trim().split(/\s+/);
  const initials = [words[0], ...(words.length > 1 ? [words[words.length - 1]] : [])]
    .map((w) => [...w][0] ?? "")
    .join("")
    .toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center w-7 h-7 rounded-full mr-2 align-middle shrink-0 text-[11px] leading-none font-medium text-white"
      style={{ background: c.dot }}
    >
      {initials}
    </span>
  );
}
