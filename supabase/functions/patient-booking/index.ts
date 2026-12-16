import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.57.4";
import { loadAvailability, type Settings } from "../_shared/availability.ts";
import { type BookingRow, expireBookings, syncCalendarEvent } from "../_shared/bookings.ts";
import { formatRome, THERAPIST_EMAIL } from "../_shared/email.ts";
import { corsHeaders, json, readJson } from "../_shared/http.ts";
import { CHANGEABLE, changeLimit, patientFooter } from "../_shared/patientLink.ts";
import { sendStudioMail } from "../_shared/studioMail.ts";

// Il paziente chiede di spostare, o annulla, il proprio appuntamento con i pulsanti
// dell'email (pagina appuntamento.html).
//
// Lo spostamento è una richiesta (move_requested_to): l'orario non cambia finché la
// professionista non lo accetta dall'area riservata. L'annullamento vale subito.
//
// Accesso: il codice segreto dell'appuntamento (manage_token), che arriva solo con
// l'email. Aprire il link non cambia nulla: serve la conferma nella pagina, così i
// programmi che controllano i link delle email non annullano appuntamenti.
//
// Azioni: get, slots (orari liberi), move, cancel. Le ultime tre solo fino a
// refund_notice_hours prima della seduta («Pagamento e disdetta»): il controllo è qui,
// con il valore in vigore in quel momento.
//
// PRIVACY: la risposta contiene solo data, ora, modalità e stato: nessun nome né
// contatto. Gli avvisi partono dalla casella dello studio su Aruba, non da Resend.

const METHODS = "POST";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHANGES_PER_HOUR = 10;
const COLUMNS =
  "id,ref,starts_at,ends_at,mode,status,calendar_event_id,payment_deadline,price_cents,payment_method,manage_token,move_requested_to,name,surname,email,first:first_booking_id(name,surname,email)";

type Person = { name: string | null; surname: string | null; email: string | null };
type Row = BookingRow & Person & {
  payment_deadline: string | null;
  price_cents: number | null;
  payment_method: string | null;
  manage_token: string;
  move_requested_to: string | null;
  first: Person | null;
};

async function hmac(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function tooMany(supabase: SupabaseClient, token: string): Promise<boolean> {
  const secret = Deno.env.get("RATE_LIMIT_HMAC_SECRET");
  if (!secret) throw new Error("missing_rate_limit_secret");
  const window = new Date();
  window.setUTCMinutes(0, 0, 0);
  const { data, error } = await supabase.rpc("consume_contact_rate_limit", {
    p_email_hash: await hmac(secret, `patient-booking:${token}`),
    p_window_start: window.toISOString(),
  });
  if (error || typeof data !== "number") throw new Error("rate_limit_failed");
  return data > CHANGES_PER_HOUR;
}

// Le email partono dopo la risposta: chi aspetta davanti alla pagina vede subito l'esito.
function later(work: Promise<unknown>): void {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
  runtime?.waitUntil(work);
}

const SIGNATURE = "Cordiali saluti,\nDr.ssa Jerarda Damaris Ceglia";
const NOT_YOU = "Se non hai chiesto tu questo cambio, rispondi a questa email.";
const modeText = (b: Row) => (b.mode === "online" ? "online" : "in presenza");
const letter = (...parts: (string | null)[]) => parts.filter(Boolean).join("\n\n");

async function notify(before: Row, after: Row, hours: number): Promise<void> {
  const who = before.first ?? before;
  const cancelled = after.status === "cancelled";
  const old = formatRome(before.starts_at);
  const wanted = after.move_requested_to ? formatRome(after.move_requested_to) : "";
  const person = `${who.name ?? ""} ${who.surname ?? ""}`.trim();
  const amount = before.price_cents ? ` di ${(before.price_cents / 100).toFixed(2).replace(".", ",")} €` : "";
  const paid = before.status === "paid";
  const awaiting = before.status === "awaiting_payment";

  const studio = sendStudioMail({
    to: THERAPIST_EMAIL,
    subject: cancelled ? "Appuntamento annullato dal paziente" : "Cambio di orario da confermare",
    heading: cancelled ? "Appuntamento annullato" : "Cambio di orario da confermare",
    text: letter(
      cancelled
        ? `${person} ha annullato l'appuntamento ${modeText(before)} di ${old}. L'orario è di nuovo libero.`
        : `${person} chiede di spostare l'appuntamento ${modeText(before)}.\nOrario attuale: ${old}\nOrario chiesto: ${wanted}`,
      cancelled && paid
        ? `La seduta era già pagata${before.payment_method ? ` (${before.payment_method})` : ""}: va rimborsato l'intero importo${amount}.`
        : null,
      cancelled && awaiting ? "Era in attesa di bonifico: se dovesse arrivare, va rimborsato." : null,
      cancelled
        ? "Il calendario dell'area riservata è già aggiornato."
        : "Per ora non è cambiato nulla: accetta o rifiuta dall'area riservata, in «Da fare» (https://jerardaceglia.it/admin.html).",
    ),
  });

  const patient = who.email
    ? sendStudioMail({
      to: who.email,
      subject: cancelled ? "Appuntamento annullato – Dr.ssa Ceglia" : "Richiesta di cambio orario ricevuta – Dr.ssa Ceglia",
      heading: cancelled ? "Appuntamento annullato" : "Richiesta ricevuta",
      text: cancelled
        ? letter(
          `Gentile ${who.name},`,
          `il nostro appuntamento ${modeText(before)} di ${old} è annullato, come hai chiesto.`,
          paid ? "Riceverai il rimborso completo." : null,
          awaiting ? "Non serve più effettuare il bonifico. Se lo hai già fatto, riceverai il rimborso completo." : null,
          NOT_YOU,
          SIGNATURE,
        )
        : letter(
          `Gentile ${who.name},`,
          `ho ricevuto la tua richiesta di spostare il nostro appuntamento ${modeText(before)} a ${wanted}.`,
          `Il cambio non è ancora confermato: ti scriverò per dirti se è possibile. Fino ad allora resta valido l'orario attuale, ${old}.`,
          awaiting ? "Anche la scadenza per il bonifico resta la stessa." : null,
          NOT_YOU,
          SIGNATURE,
        ),
      footer: patientFooter(after, hours),
    })
    : null;
  await Promise.all([studio, patient]);
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request, METHODS) });
  if (request.method !== "POST") return json(request, METHODS, 405, { code: "invalid" });

  const body = await readJson(request, 2_000);
  const token = typeof body?.token === "string" && UUID.test(body.token) ? body.token.toLowerCase() : null;
  const action = body?.action;
  if (!token || !["get", "slots", "move", "cancel"].includes(action as string)) {
    return json(request, METHODS, 400, { code: "invalid" });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const unavailable = () => json(request, METHODS, 503, { code: "unavailable" });
  if (!supabaseUrl || !serviceRoleKey) return unavailable();
  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const read = () => supabase.from("bookings").select(COLUMNS).eq("manage_token", token).maybeSingle();
    let { data: found, error } = await read();
    if (error) return unavailable();
    if (!found) return json(request, METHODS, 404, { code: "not_found" });
    // Un bonifico non arrivato in tempo può aver liberato l'orario.
    if ((found as unknown as Row).status === "awaiting_payment") {
      await expireBookings(supabase);
      ({ data: found, error } = await read());
      if (error || !found) return unavailable();
    }
    const booking = found as unknown as Row;

    const { data: s } = await supabase
      .from("booking_settings")
      .select("refund_notice_hours,payment_cutoff_hours")
      .single();
    if (!s) return unavailable();
    const { refund_notice_hours: hours, payment_cutoff_hours: cutoffHours } = s as Settings;
    const now = Date.now();
    const limit = changeLimit(booking.starts_at, hours);
    const changeable = CHANGEABLE.includes(booking.status);

    if (action === "get") {
      return json(request, METHODS, 200, {
        starts_at: booking.starts_at,
        mode: booking.mode,
        status: booking.status,
        hours,
        limit: new Date(limit).toISOString(),
        can_change: changeable && limit > now,
        requested_to: changeable ? booking.move_requested_to : null,
      });
    }

    if (!changeable) return json(request, METHODS, 409, { code: "wrong_status" });
    if (limit <= now) return json(request, METHODS, 409, { code: "too_late" });

    // Orari liberi: gli stessi calcolati per il sito (orari di lavoro, festività, blocchi,
    // altri appuntamenti e impegni di Google), senza quelli già chiesti da altri. Se si
    // aspetta un bonifico, il nuovo orario deve lasciare il tempo per farlo.
    const cutoff = cutoffHours * 3_600_000;
    const freeSlots = async (): Promise<{ slots: number[] } | null> => {
      const a = await loadAvailability(supabase, now);
      if (!a.ok || a.calendar !== "ok") return null;
      const { data: asked, error: askedError } = await supabase
        .from("bookings")
        .select("move_requested_to")
        .neq("id", booking.id)
        .in("status", CHANGEABLE)
        .not("move_requested_to", "is", null);
      if (askedError) return null;
      const length = a.settings.session_minutes * 60_000;
      const held = (asked ?? []).map((x) => Date.parse(x.move_requested_to as string));
      return {
        slots: a.slots.filter(
          (t) => (booking.status !== "awaiting_payment" || t - cutoff > now) && !held.some((h) => Math.abs(h - t) < length),
        ),
      };
    };

    if (action === "slots") {
      const free = await freeSlots();
      if (!free) return unavailable();
      return json(request, METHODS, 200, { slots: free.slots.map((t) => new Date(t).toISOString()) });
    }

    if (await tooMany(supabase, token)) return json(request, METHODS, 429, { code: "rate_limited" });

    let patch: Record<string, unknown> = { status: "cancelled" };
    if (action === "move") {
      const start = typeof body?.start === "string" ? Date.parse(body.start) : Number.NaN;
      if (!Number.isFinite(start)) return json(request, METHODS, 400, { code: "invalid" });
      const free = await freeSlots();
      if (!free) return unavailable();
      if (!free.slots.includes(start)) return json(request, METHODS, 409, { code: "slot_taken" });
      patch = { move_requested_to: new Date(start).toISOString() };
    }

    // Solo se nel frattempo l'appuntamento non è cambiato (doppio clic, altra scheda).
    const { data: changed, error: updateError } = await supabase
      .from("bookings")
      .update(patch)
      .eq("id", booking.id)
      .eq("status", booking.status)
      .eq("starts_at", booking.starts_at)
      .select(COLUMNS)
      .maybeSingle();
    if (updateError) {
      console.error(JSON.stringify({ event: "patient_change_failed", code: updateError.code ?? "unknown" }));
      return unavailable();
    }
    if (!changed) return json(request, METHODS, 409, { code: "wrong_status" });
    const after = changed as unknown as Row;
    if (action === "cancel") await syncCalendarEvent(supabase, after);
    later(notify(booking, after, hours));
    return json(request, METHODS, 200, { ok: true, starts_at: after.starts_at, status: after.status, requested_to: after.move_requested_to });
  } catch (e) {
    console.error(JSON.stringify({ event: "patient_booking_failed", reason: String((e as Error).message).slice(0, 60) }));
    return unavailable();
  }
});
