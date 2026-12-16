import type { Booking, PaymentInfo, PaymentSettings } from "@/admin/api";
import {
  bankLines,
  cancellationText,
  formatEuro,
  platformText,
  transferReason,
  videoInstructionsText,
} from "@/lib/paymentText";

// Testi delle email ai pazienti, già pronti e modificabili prima dell'invio.

export type Message = { subject: string; text: string };

const TZ = "Europe/Rome";
const whenFmt = new Intl.DateTimeFormat("it-IT", {
  timeZone: TZ,
  weekday: "long",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});
const deadlineFmt = new Intl.DateTimeFormat("it-IT", {
  timeZone: TZ,
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
export const when = (iso: string) => whenFmt.format(new Date(iso));
export const shortWhen = (iso: string) => deadlineFmt.format(new Date(iso));
export const modeLabel = (b: Pick<Booking, "mode">) => (b.mode === "online" ? "online" : "in presenza");

export const SIGNATURE = "Cordiali saluti,\nDr.ssa Jerarda Damaris Ceglia";
const ourSession = (b: Booking) => (b.first_booking_id ? "la nostra seduta" : "il nostro primo colloquio");
// Paragrafi separati da una riga vuota; quelli vuoti si saltano.
const letter = (name: string, ...parts: (string | null | undefined)[]) =>
  [`Gentile ${name},`, ...parts, SIGNATURE].filter(Boolean).join("\n\n");

export const autoReason = (b: Booking) => transferReason(b.mode, b.name, b.surname);
export const reasonFor = (b: Booking) => b.bank_reason ?? autoReason(b);

// Richiesta di bonifico anticipato, per qualunque seduta.
export function transferMail(b: Booking, payment: PaymentSettings | null): Message {
  const price = b.price_cents ? ` di ${formatEuro(b.price_cents)}` : "";
  const deadline = b.payment_deadline ? ` entro ${shortWhen(b.payment_deadline)}` : "";
  const bank = bankLines(
    {
      bank_holder: b.bank_holder ?? payment?.bank_holder ?? null,
      bank_iban: b.bank_iban ?? payment?.bank_iban ?? null,
    },
    reasonFor(b),
  ) ?? ["(coordinate non impostate)"];
  return {
    subject: "Coordinate per il bonifico – Dr.ssa Ceglia",
    text: letter(
      b.name,
      `l'orario di ${when(b.starts_at)} è disponibile per ${ourSession(b)} ${modeLabel(b)}.\nPer confermarlo ti chiedo di effettuare un bonifico${price}${deadline} a queste coordinate:`,
      bank.join("\n"),
      "L'appuntamento sarà confermato quando riceverò il bonifico: ti scriverò per confermartelo.",
      payment && cancellationText(payment),
    ),
  };
}

export function confirmMail(b: Booking, payment: PaymentSettings | null): Message {
  const title = b.first_booking_id ? "Conferma della seduta" : "Conferma del primo colloquio";
  const video =
    b.mode === "online" && payment
      ? [platformText(payment) && `Piattaforma usata: ${platformText(payment)}.`, videoInstructionsText(payment)]
          .filter(Boolean)
          .join("\n")
      : null;
  const confirm = `confermo ${ourSession(b)} ${modeLabel(b)} ${when(b.starts_at)}.`;
  return {
    subject: `${title}${b.mode === "online" ? " online" : ""} – Dr.ssa Ceglia`,
    text: letter(
      b.name,
      b.status === "paid" && b.price_cents ? `ho ricevuto il bonifico: ${confirm}` : confirm,
      b.payment_waived ? "La seduta è gratuita: non è richiesto alcun pagamento." : null,
      video,
    ),
  };
}

// Pagamento registrato dalla scheda del paziente.
export function paidMail(b: Booking, paid: PaymentInfo): Message {
  const day = new Intl.DateTimeFormat("it-IT", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" });
  return {
    subject: "Conferma del pagamento – Dr.ssa Ceglia",
    text: letter(
      b.name,
      `confermo di aver ricevuto il pagamento per ${ourSession(b)} ${modeLabel(b)} di ${when(b.starts_at)}.`,
      `Modalità: ${paid.method}\nData del pagamento: ${day.format(new Date(`${paid.on}T12:00:00Z`))}`,
      "Questa email non sostituisce la fattura o la ricevuta.",
    ),
  };
}

// Cambio di orario: data e ora nuove, e cosa resta da fare.
export function movedMail(b: Booking): Message {
  // È l'orario che ha chiesto il paziente.
  const asked = !!b.move_requested_to && Date.parse(b.move_requested_to) === Date.parse(b.starts_at);
  return {
    subject: "Cambio di orario dell'appuntamento – Dr.ssa Ceglia",
    text: letter(
      b.name,
      asked
        ? `confermo il cambio di orario che hai chiesto: il nostro appuntamento ${modeLabel(b)} è spostato a ${when(b.starts_at)}.`
        : `ti scrivo per spostare il nostro appuntamento ${modeLabel(b)} a ${when(b.starts_at)}.`,
      b.status === "pending"
        ? "Ti scriverò per confermare l'appuntamento."
        : b.status === "awaiting_payment" && b.payment_deadline
          ? `Ti ricordo di effettuare il bonifico entro ${shortWhen(b.payment_deadline)}, con causale «${reasonFor(b)}».`
          : null,
      asked ? null : "Se il nuovo orario non ti è possibile, fammelo sapere.",
    ),
  };
}

// Orario chiesto dal paziente, non accettato: resta quello di prima.
export const moveDeclinedMail = (b: Booking): Message => ({
  subject: "La tua richiesta di cambio orario – Dr.ssa Ceglia",
  text: letter(
    b.name,
    `purtroppo non posso spostare il nostro appuntamento${b.move_requested_to ? ` a ${when(b.move_requested_to)}` : ""}.`,
    `Resta valido l'orario già fissato: ${when(b.starts_at)}, ${modeLabel(b)}.`,
    "Se non ti è possibile, fammelo sapere e cerchiamo insieme un altro orario.",
  ),
});

export const declineMail = (b: Booking): Message => ({
  subject: "La tua richiesta di appuntamento – Dr.ssa Ceglia",
  text: letter(b.name, `purtroppo non posso confermare l'appuntamento che hai richiesto per ${when(b.starts_at)}.`),
});

export const cancelMail = (b: Booking): Message => ({
  subject: "Appuntamento annullato – Dr.ssa Ceglia",
  text: letter(b.name, `ti avviso che il nostro appuntamento ${modeLabel(b)} di ${when(b.starts_at)} è annullato.`),
});

// Messaggio libero dalla scheda Pazienti.
export const freeMail = (name: string): Message => ({
  subject: "Messaggio dallo studio – Dr.ssa Ceglia",
  text: `Gentile ${name},\n\n\n\n${SIGNATURE}`,
});

export const requestMail = (name: string): Message => ({
  subject: "La tua richiesta di contatto – Dr.ssa Ceglia",
  text: letter(
    name,
    "grazie per avermi contattata. Ho letto la tua richiesta e ti ricontatterò al più presto per fissare la prima consulenza.",
  ),
});

export const sentNotice = (to: string, saved: boolean) =>
  `Email inviata a ${to}. ${saved ? "La trovi in Messaggi, tra le inviate." : "La copia tra le inviate però non è stata salvata."}`;

const MAIL_ERRORS: Record<string, string> = {
  mail_not_configured: "Email non inviata: l'invio dall'area riservata non è ancora configurato su Supabase.",
  mail_auth:
    "Email non inviata: la casella ha rifiutato la password. Se è stata cambiata di recente va aggiornata anche su Supabase.",
  mail_rejected: "Email non inviata: l'indirizzo è stato rifiutato. Controlla che sia scritto bene.",
  mail_uncertain:
    "Non so dire se l'email è partita: il collegamento è caduto. Prima di riprovare chiedi al destinatario se l'ha ricevuta, altrimenti potrebbe arrivargli due volte.",
  not_found: "Email non inviata: i dati non esistono più.",
  email_required: "Email non inviata: nella scheda manca l'indirizzo.",
  too_large: "Allegati troppo grandi: al massimo 5 MB in tutto.",
  invalid: "Controlla destinatario, oggetto e testo.",
  mailbox_unavailable: "Non riesco a collegarmi alla casella Aruba. Riprova tra poco.",
  message_gone: "Il messaggio non è più in questa cartella: aggiorna l'elenco.",
  folder_missing: "Questa cartella non esiste ancora nella casella Aruba.",
  forbidden: "Sessione non valida: esci e rientra.",
};
export const mailError = (code: string): string | undefined => MAIL_ERRORS[code];
export const mailErrorOr = (code: string) => MAIL_ERRORS[code] ?? MAIL_ERRORS.mail_uncertain;
