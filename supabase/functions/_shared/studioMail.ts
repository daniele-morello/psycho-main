// Email scritte dalla professionista, inviate dalla casella dello studio su Aruba
// (non da Resend), con la stessa veste grafica della «Richiesta ricevuta» di
// send-confirmation-email.
//
// PRIVACY: il testo non viene salvato nel database né scritto nei log. La copia
// resta solo nella casella dello studio, tra le inviate.
//
// Segreto necessario: ARUBA_SMTP_PASSWORD, la password della casella.

import nodemailer from "npm:nodemailer@10.6.7";
import { escapeHtml, THERAPIST_EMAIL } from "./email.ts";

const SMTP_HOST = "smtps.aruba.it";
const SMTP_PORT = 465; // Supabase blocca le porte 25 e 587
const SENDER_NAME = "Dr.ssa Jerarda Damaris Ceglia";

// Una riga vuota separa i paragrafi; gli a capo semplici restano tali.
const paragraphs = (text: string) =>
  text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .filter((p) => p.trim())
    .map(
      (p) =>
        `<p style="color:#4a3f35;font-size:16px;line-height:1.6;margin:0 0 16px;overflow-wrap:anywhere;">${
          escapeHtml(p.trim()).replaceAll("\n", "<br/>")
        }</p>`,
    )
    .join("\n      ");

export type StudioButton = { label: string; url: string; light?: boolean }; // light: sfondo bianco
// Riga e pulsanti sotto la firma, separati dal testo.
export type MailFooter = { text: string; buttons: StudioButton[] };

const buttonHtml = (b: StudioButton) =>
  `<a href="${escapeHtml(b.url)}" style="display:inline-block;background:${b.light ? "#ffffff" : "#3b5440"};color:${
    b.light ? "#3b5440" : "#ffffff"
  };border:1px solid #3b5440;text-decoration:none;border-radius:999px;padding:12px 28px;margin:4px;font-size:16px;">${
    escapeHtml(b.label)
  }</a>`;

const footerText = (f?: MailFooter) => (f ? `\n\n${f.text}\n${f.buttons.map((b) => `${b.label}: ${b.url}`).join("\n")}` : "");

// `toStudio`: email per la professionista, senza l'invito finale a scrivere allo studio.
export function studioHtml(heading: string, text: string, button?: StudioButton, footer?: MailFooter, toStudio = false): string {
  const link = button ? `<p style="text-align:center;margin:24px 0;">${buttonHtml(button)}</p>` : "";
  const extra = footer
    ? `<div style="border-top:1px solid #e6d4c3;margin-top:24px;padding-top:24px;text-align:center;">
        ${paragraphs(footer.text)}
        <p style="margin:0;">${footer.buttons.map(buttonHtml).join(" ")}</p>
      </div>`
    : "";
  const closing = toStudio
    ? ""
    : `
    <div style="padding:20px 32px;background:#faf6f1;text-align:center;">
      <p style="color:#a89684;font-size:12px;margin:0;">Per qualsiasi domanda puoi rispondere a questa email o scrivere a ${THERAPIST_EMAIL}</p>
    </div>`;
  return `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f5f1ec;font-family:Georgia,'Times New Roman',serif;">
  <div style="max-width:560px;margin:40px auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e6d4c3;">
    <div style="background:#3b5440;padding:40px 32px;text-align:center;">
      <h1 style="color:#f4f7f4;margin:0;font-size:26px;font-weight:400;">${escapeHtml(heading)}</h1>
      <p style="color:#a3bba6;margin:8px 0 0;font-size:14px;letter-spacing:0.5px;">Studio di Psicoterapia — Dr.ssa Jerarda Damaris Ceglia</p>
    </div>
    <div style="padding:40px 32px;">
      ${paragraphs(text)}
      ${link}
      ${extra}
    </div>${closing}
  </div>
</body></html>`;
}

const FROM = { name: SENDER_NAME, address: THERAPIST_EMAIL };

const smtp = (password: string) =>
  nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: true,
    auth: { user: THERAPIST_EMAIL, pass: password },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });

function failureCode(e: unknown): string {
  // Solo codici tecnici: il messaggio d'errore può contenere l'indirizzo.
  const { code, responseCode } = e as { code?: string; responseCode?: number };
  console.error(JSON.stringify({ event: "studio_mail_failed", code: code ?? "unknown", status: responseCode ?? null }));
  if (code === "EAUTH") return "mail_auth";
  if (code === "EENVELOPE") return "mail_rejected";
  // Collegamento caduto: non si può sapere se il messaggio è partito.
  return "mail_uncertain";
}

// Email a un paziente o scritta dalla scheda «Posta»: l'oggetto è anche il titolo
// nel riquadro verde. Restituisce il messaggio da conservare tra le inviate.
// Con `hidden` e più destinatari nessuno vede gli indirizzi degli altri.
export async function sendFromStudio(mail: {
  to: string[];
  subject: string;
  text: string;
  hidden?: boolean;
  files: { filename: string; content: string; encoding: "base64"; contentType: string }[];
  inReplyTo?: string;
  references?: string[];
  footer?: MailFooter;
}): Promise<{ code?: string; raw?: Uint8Array }> {
  const password = Deno.env.get("ARUBA_SMTP_PASSWORD");
  if (!password) return { code: "mail_not_configured" };
  const transport = smtp(password);
  try {
    const hidden = mail.hidden === true && mail.to.length > 1;
    const composer = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" });
    const { message } = await composer.sendMail({
      from: FROM,
      to: hidden ? FROM : mail.to.map((address) => ({ name: "", address })),
      subject: mail.subject,
      text: mail.text + footerText(mail.footer),
      html: studioHtml(mail.subject, mail.text, undefined, mail.footer),
      attachments: mail.files,
      inReplyTo: mail.inReplyTo,
      references: mail.references,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    const raw = message as unknown as Uint8Array;
    await transport.sendMail({ envelope: { from: THERAPIST_EMAIL, to: mail.to }, raw: raw as never });
    // I destinatari nascosti si scrivono solo nella copia dello studio.
    const note = new TextEncoder().encode(hidden ? `Bcc: ${mail.to.join(",\r\n ")}\r\n` : "");
    const copy = new Uint8Array(note.length + raw.length);
    copy.set(note);
    copy.set(raw, note.length);
    return { raw: copy };
  } catch (e) {
    return { code: failureCode(e) };
  } finally {
    transport.close();
  }
}

// Email di servizio, senza copia tra le inviate. Restituisce null oppure il codice
// dell'errore.
export async function sendStudioMail(mail: {
  to: string;
  subject: string;
  heading: string;
  text: string;
  button?: StudioButton;
  footer?: MailFooter;
  // Indirizzo a cui va «Rispondi», per esempio quello del paziente.
  replyTo?: { name: string; address: string };
  // Nome mostrato come mittente al posto di quello dello studio. L'indirizzo resta
  // info@: con quello di un altro l'email sarebbe falsificata e finirebbe nello spam.
  fromName?: string;
}): Promise<string | null> {
  const password = Deno.env.get("ARUBA_SMTP_PASSWORD");
  if (!password) return "mail_not_configured";

  const transport = smtp(password);
  try {
    await transport.sendMail({
      from: mail.fromName ? { name: mail.fromName, address: THERAPIST_EMAIL } : FROM,
      to: { name: "", address: mail.to },
      replyTo: mail.replyTo,
      subject: mail.subject,
      text: (mail.button ? `${mail.text}\n\n${mail.button.label}: ${mail.button.url}` : mail.text) + footerText(mail.footer),
      html: studioHtml(mail.heading, mail.text, mail.button, mail.footer, mail.to === THERAPIST_EMAIL),
    });
    return null;
  } catch (e) {
    return failureCode(e);
  } finally {
    transport.close();
  }
}
