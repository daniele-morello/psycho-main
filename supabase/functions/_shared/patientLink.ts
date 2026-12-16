// Pulsanti «Modifica» e «Annulla» nelle email al paziente.
//
// PRIVACY: il codice sta dopo il cancelletto (#), la parte dell'indirizzo che il
// browser non manda al server che ospita la pagina: non finisce nei suoi log.

import { formatRome } from "./email.ts";
import type { MailFooter } from "./studioMail.ts";

const PAGE = "https://jerardaceglia.it/appuntamento.html";

// Stati in cui il paziente può spostare o annullare da sé.
export const CHANGEABLE = ["awaiting_payment", "confirmed", "paid"];

// Ultimo istante utile, in millisecondi.
export const changeLimit = (startsAt: string, hours: number) => Date.parse(startsAt) - hours * 3_600_000;

const hoursText = (h: number) => (h === 1 ? "1 ora" : `${h} ore`);

// undefined se l'appuntamento non si può (più) cambiare da sé.
export function patientFooter(
  b: { status: string; starts_at: string; manage_token: string },
  hours: number,
  now = Date.now(),
): MailFooter | undefined {
  const limit = changeLimit(b.starts_at, hours);
  if (!CHANGEABLE.includes(b.status) || limit <= now) return undefined;
  const until = hours > 0 ? `${hoursText(hours)} prima della seduta (${formatRome(new Date(limit).toISOString())})` : "all'inizio della seduta";
  return {
    text: `Se hai bisogno di cambiare orario o di disdire, puoi farlo da qui fino a ${until}.`,
    buttons: [
      { label: "Modifica", url: `${PAGE}#modifica=${b.manage_token}` },
      { label: "Annulla", url: `${PAGE}#annulla=${b.manage_token}`, light: true },
    ],
  };
}
