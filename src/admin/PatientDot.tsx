import { usePatientColors } from "@/admin/patientColors";

// Segno con il colore che il paziente ha nel calendario.
export default function PatientDot({ name }: { name: string }) {
  const c = usePatientColors()(name);
  return (
    <span
      aria-hidden="true"
      className="inline-block w-3.5 h-3.5 rounded-full mr-2 align-[-2px] shrink-0"
      style={{ background: c.solid, border: `2px solid ${c.line}` }}
    />
  );
}
