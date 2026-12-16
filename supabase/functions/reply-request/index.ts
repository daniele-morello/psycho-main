import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { corsHeaders, json, readJson } from "../_shared/http.ts";
import { saveSentCopy } from "../_shared/mailbox.ts";
import { patientFooter } from "../_shared/patientLink.ts";
import { type MailFooter, sendFromStudio } from "../_shared/studioMail.ts";

// Email scritta dalla professionista nell'area riservata: risposta a una richiesta
// di contatto (id) oppure messaggio a un paziente (booking_id), inviata dalla sua
// casella Aruba.
//
// Accesso: solo con il token di sessione di un admin che ha completato il secondo
// fattore (is_admin). I dati si leggono con quello stesso token, quindi valgono
// anche le policy del database: qui non serve la chiave service_role.
//
// Con manage=true (conferma, bonifico, cambio di orario) si aggiungono i pulsanti
// «Modifica» e «Annulla», se il termine per usarli non è già passato.
//
// PRIVACY: il testo non viene salvato su Supabase; la copia sta tra le inviate. Il destinatario è sempre l'indirizzo già
// salvato nella richiesta o nella prenotazione: non si può scegliere da fuori.

const METHODS = "POST";
const MAX_TEXT = 5000; // uguale a REPLY_MAX in src/admin/api.ts
const DEFAULT_SUBJECT = "La tua richiesta di contatto – Dr.ssa Ceglia";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);
// Oggetto: una riga sola, lunghezza limitata.
const line = (v: unknown, fallback: string) =>
  (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 150) : "") || fallback;

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request, METHODS) });
  if (request.method !== "POST") return json(request, METHODS, 405, { code: "invalid" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const authorization = request.headers.get("authorization") ?? "";
  if (!supabaseUrl || !anonKey) return json(request, METHODS, 503, { code: "unavailable" });
  if (!authorization.startsWith("Bearer ")) return json(request, METHODS, 401, { code: "unauthorized" });

  const asCaller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: isAdmin, error: adminError } = await asCaller.rpc("is_admin");
  if (adminError || isAdmin !== true) return json(request, METHODS, 403, { code: "forbidden" });

  const body = await readJson(request);
  const requestId = uuid(body?.id);
  const bookingId = uuid(body?.booking_id);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!requestId === !bookingId || !text || text.length > MAX_TEXT) return json(request, METHODS, 400, { code: "invalid" });

  let to: string | null = null;
  if (requestId) {
    const { data, error } = await asCaller.from("contact_requests").select("email").eq("id", requestId).maybeSingle();
    if (error) return json(request, METHODS, 503, { code: "unavailable" });
    if (!data) return json(request, METHODS, 404, { code: "not_found" });
    to = data.email as string;
  } else {
    // Le sedute successive non hanno dati propri: l'email è nella prima prenotazione.
    let next = bookingId;
    for (let i = 0; i < 2 && next && !to; i++) {
      const { data, error } = await asCaller.from("bookings").select("email,first_booking_id").eq("id", next).maybeSingle();
      if (error) return json(request, METHODS, 503, { code: "unavailable" });
      if (!data) return json(request, METHODS, 404, { code: "not_found" });
      to = data.email as string | null;
      next = data.first_booking_id as string | null;
    }
    if (!to) return json(request, METHODS, 400, { code: "email_required" });
  }

  let footer: MailFooter | undefined;
  if (bookingId && body?.manage === true) {
    const [booking, settings] = await Promise.all([
      asCaller.from("bookings").select("status,starts_at,manage_token").eq("id", bookingId).maybeSingle(),
      asCaller.from("booking_settings").select("refund_notice_hours").single(),
    ]);
    if (!booking.data || !settings.data) return json(request, METHODS, 503, { code: "unavailable" });
    footer = patientFooter(booking.data as Parameters<typeof patientFooter>[0], settings.data.refund_notice_hours as number);
  }

  // L'oggetto è anche il titolo nel riquadro verde in cima all'email.
  const subject = line(body?.subject, DEFAULT_SUBJECT);
  const { code, raw } = await sendFromStudio({ to: [to], subject, text, files: [], footer });
  if (code || !raw) return json(request, METHODS, code === "mail_not_configured" ? 503 : 502, { code: code ?? "mail_uncertain" });
  return json(request, METHODS, 200, { ok: true, saved: await saveSentCopy(raw) });
});
