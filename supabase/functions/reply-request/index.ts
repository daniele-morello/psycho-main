import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import nodemailer from "npm:nodemailer@10.6.7";
import { THERAPIST_EMAIL } from "../_shared/email.ts";
import { corsHeaders, json, readJson } from "../_shared/http.ts";

// Risposta a una richiesta di contatto, scritta dalla professionista nell'area
// riservata e inviata dalla sua casella Aruba (non da Resend).
//
// Accesso: solo con il token di sessione di un admin che ha completato il secondo
// fattore (is_admin). La richiesta si legge con quello stesso token, quindi
// valgono anche le policy del database: qui non serve la chiave service_role.
//
// PRIVACY: il testo non viene salvato nel database né scritto nei log. Resta solo
// nella posta: una copia arriva alla casella dello studio. Il destinatario è
// sempre l'indirizzo salvato nella richiesta, non si può scegliere da fuori.
//
// Segreto necessario: ARUBA_SMTP_PASSWORD, la password della casella.

const METHODS = "POST";
const SMTP_HOST = "smtps.aruba.it";
const SMTP_PORT = 465; // Supabase blocca le porte 25 e 587
const SENDER_NAME = "Dr.ssa Jerarda Damaris Ceglia";
const SUBJECT = "La tua richiesta di contatto – Dr.ssa Ceglia";
const MAX_TEXT = 5000; // uguale a REPLY_MAX in src/admin/api.ts
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const id = typeof body?.id === "string" && UUID.test(body.id) ? body.id : null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!id || !text || text.length > MAX_TEXT) return json(request, METHODS, 400, { code: "invalid" });

  const password = Deno.env.get("ARUBA_SMTP_PASSWORD");
  if (!password) return json(request, METHODS, 503, { code: "mail_not_configured" });

  const { data: found, error } = await asCaller.from("contact_requests").select("email").eq("id", id).maybeSingle();
  if (error) return json(request, METHODS, 503, { code: "unavailable" });
  if (!found) return json(request, METHODS, 404, { code: "not_found" });

  const transport = nodemailer.createTransport({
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
  try {
    await transport.sendMail({
      from: { name: SENDER_NAME, address: THERAPIST_EMAIL },
      to: { name: "", address: found.email as string },
      bcc: { name: "", address: THERAPIST_EMAIL },
      subject: SUBJECT,
      text,
    });
  } catch (e) {
    // Solo codici tecnici: il messaggio d'errore può contenere l'indirizzo.
    const { code, responseCode } = e as { code?: string; responseCode?: number };
    console.error(JSON.stringify({ event: "reply_failed", code: code ?? "unknown", status: responseCode ?? null }));
    if (code === "EAUTH") return json(request, METHODS, 502, { code: "mail_auth" });
    if (code === "EENVELOPE") return json(request, METHODS, 502, { code: "mail_rejected" });
    // Collegamento caduto: non si può sapere se il messaggio è partito.
    return json(request, METHODS, 502, { code: "mail_uncertain" });
  } finally {
    transport.close();
  }
  return json(request, METHODS, 200, { ok: true });
});
