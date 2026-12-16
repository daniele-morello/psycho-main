import { initialsOf, usePatientColors } from "@/admin/patientColors";

// Cerchietto con le iniziali, nel colore che il paziente ha nel calendario.
// Le iniziali si ricavano dal nome già scritto accanto.
// inside: versione piccola dentro un appuntamento del calendario; su quello confermato,
// già pieno del colore, il cerchietto è bianco.
export default function PatientDot({ name, inside }: { name: string; inside?: "solid" | "tentative" }) {
  const c = usePatientColors()(name);
  if (inside) {
    return (
      <span
        aria-hidden="true"
        className="inline-flex items-center justify-center w-4 h-4 rounded-full mr-1 align-middle shrink-0 text-[8px] leading-none font-semibold"
        style={inside === "solid" ? { background: "#fff", color: c.dot } : { background: c.dot, color: "#fff" }}
      >
        {initialsOf(name)}
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center w-7 h-7 rounded-full mr-2 align-middle shrink-0 text-[11px] leading-none font-medium text-white"
      style={{ background: c.dot }}
    >
      {initialsOf(name)}
    </span>
  );
}
