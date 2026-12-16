import { isDone, isToPay, isUnpaid, type Booking } from "@/admin/api";

// Elenco dei pazienti, ricavato ogni volta dagli appuntamenti: non è un secondo
// archivio e non copia dati.

export type Patient = {
  key: string;
  name: string;
  surname: string;
  email: string | null;
  phone: string | null;
  roots: string[]; // prime prenotazioni, da cui dipendono tutte le altre
  sessions: Booking[]; // dalla più recente
  done: number;
  paid: number;
  toPay: number; // svolte o in programma
  overdue: number; // solo quelle già svolte
  planned: number;
  next: string | null; // inizio della prossima seduta
};

const isHeld = (b: Booking) => b.status === "confirmed" || b.status === "paid";
const isPlanned = (b: Booking, now: number) =>
  Date.parse(b.ends_at) > now && (isHeld(b) || b.status === "proposed" || b.status === "awaiting_payment");

// keep: paziente aperto, che resta in elenco anche se si annulla la sua unica seduta.
export function buildPatients(rows: Booking[], now: number, keep?: string | null): Patient[] {
  // Stessa email e stesso nome = stessa persona, anche con più prime prenotazioni.
  // Senza email vale il telefono; senza nessuno dei due non si uniscono: potrebbero
  // essere due persone con lo stesso nome.
  const groups = new Map<string, Booking[]>();
  for (const b of rows) {
    const key = [b.email ?? b.phone ?? b.first_booking_id ?? b.id, b.name, b.surname].map((s) => s.trim().toLowerCase()).join("|");
    groups.set(key, [...(groups.get(key) ?? []), b]);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const sessions = [...list].sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at));
      const { name, surname, email } = sessions[0];
      return {
        key,
        name,
        surname,
        email,
        phone: sessions.find((b) => b.phone)?.phone ?? null,
        roots: sessions.filter((b) => !b.first_booking_id).map((b) => b.id),
        sessions,
        done: sessions.filter((b) => isDone(b, now)).length,
        paid: sessions.filter((b) => b.status === "paid").length,
        toPay: sessions.filter(isUnpaid).length,
        overdue: sessions.filter((b) => isToPay(b, now)).length,
        planned: sessions.filter((b) => isPlanned(b, now)).length,
        next: sessions.filter((b) => isPlanned(b, now)).pop()?.starts_at ?? null,
      };
    })
    // Chi ha solo richieste rifiutate, scadute o da confermare non è un paziente.
    .filter((p) => p.done + p.paid + p.planned > 0 || p.key === keep)
    .sort((a, b) => `${a.name} ${a.surname}`.localeCompare(`${b.name} ${b.surname}`, "it"));
}

// Prenotazione a cui collegare le nuove sedute del paziente.
export const mainRoot = (p: Patient) =>
  p.sessions.find((b) => !b.first_booking_id && isHeld(b))?.id ?? p.roots[0];
