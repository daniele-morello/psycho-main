import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.57.4";
import { ACTIVE_BOOKING_STATUSES, onlinePaymentReady, type Settings } from "../_shared/availability.ts";
import { type BookingRow, expireBookings, syncCalendarEvent } from "../_shared/bookings.ts";
import { freeBusy, serviceAccount } from "../_shared/google.ts";
import { corsHeaders, json, readJson } from "../_shared/http.ts";

// Azioni della professionista sulle prenotazioni (dall'area riservata).
//
// Accesso: solo con il token di sessione di un admin che ha completato il secondo
// fattore. Il controllo è fatto dal database (is_admin) con il token di chi chiama.
//
// Azioni:
//   confirm       stessa regola per tutte le sedute, online o in presenza:
//                 transfer=false -> confirmed (anche da awaiting_payment)
//                 transfer=true  -> awaiting_payment, si chiede il bonifico
//   mark_paid     awaiting_payment -> paid: bonifico ricevuto, appuntamento confermato
//                 confirmed -> paid: dalla scheda Pazienti, con modalità (payment_method) e
//                 giorno del pagamento (paid_on). Senza, vale oggi
//   mark_unpaid   paid -> confirmed: corregge una seduta segnata pagata per errore
//   decline       pending -> declined
//   cancel        proposed / confirmed / awaiting_payment / paid -> cancelled
//   cancel_series annulla questa seduta proposta e le successive della stessa serie
//   link_sent     registra che le coordinate per il bonifico sono state inviate
//   delete        cancella la prenotazione (e, se è la prima, le sedute collegate)
//   schedule      fissa una o più sedute successive (stato "proposed")
//   move          sposta un appuntamento attivo (anche quelli nati dal sito)
//   create        nuovo appuntamento inserito dalla professionista (prima seduta di
//                 un paziente): confermato subito oppure con richiesta di bonifico.
//                 L'email è obbligatoria solo se è online. Con patient_ids la seduta
//                 si collega a un paziente già in elenco
//   update_patient corregge nome, cognome, email e telefono di un paziente, in tutte le
//                 sue prime prenotazioni (patient_ids)
//   calendar      occupazione del periodo: impegni Google (solo occupato/libero),
//                 blocchi, prenotazioni (solo codice e stato) e orari di lavoro
//   expire        segna come scadute le prenotazioni non confermate o non pagate in
//                 tempo e libera gli orari (anche all'apertura del calendario)
// Ogni cambio allinea l'evento nel calendario "Prenotazioni sito".
//
// Orari già occupati da un'altra prenotazione: create, schedule e move li
// rifiutano (slot_taken) a meno che arrivi allow_overlap=true, che l'area
// riservata manda solo dopo l'avviso.

const METHODS = "POST";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS =
  "id,ref,starts_at,ends_at,mode,status,calendar_event_id,confirm_deadline,payment_deadline,price_cents,pay_token,link_sent_at,first_booking_id,series_id,payment_waived";
const ACTIONS = [
  "confirm",
  "mark_paid",
  "mark_unpaid",
  "decline",
  "cancel",
  "cancel_series",
  "link_sent",
  "delete",
  "schedule",
  "move",
  "calendar",
  "create",
  "update_patient",
  "expire",
];
const PERSON_NAME = /^[\p{L}][\p{L}\p{M}\s'‘’ʼ-]{0,79}$/u;
const PHONE_NUMBER = /^\+?[0-9]{6,30}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const validEmail = (v: string) => EMAIL.test(v) && v.length <= 254;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max + 1) : "");
const DAY = 86_400_000;
const MAX_SERIES = 26;
const MAX_AHEAD_DAYS = 400;

type Row = BookingRow & {
  first_booking_id: string | null;
  series_id: string | null;
  confirm_deadline: string | null;
  payment_deadline: string | null;
};

const PAYMENT_METHODS = ["bonifico", "contanti"];

// Giorno del pagamento ("AAAA-MM-GG", ora italiana): non nel futuro né oltre cinque anni
// fa. Si salva a mezzogiorno, così resta lo stesso giorno. null = non valido.
function paidOn(value: unknown, now: number): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const t = Date.parse(`${value}T12:00:00Z`);
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== value) return null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date(now));
  if (value > today || t < now - 5 * 366 * DAY) return null;
  return new Date(t).toISOString();
}

const isoOrNull = (v: unknown) => {
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

// C'è un'altra prenotazione attiva in quell'intervallo?
async function overlapsBooking(supabase: SupabaseClient, start: number, end: number, skipId?: string): Promise<boolean> {
  let query = supabase
    .from("bookings")
    .select("id")
    .in("status", ACTIVE_BOOKING_STATUSES)
    .lt("starts_at", new Date(end).toISOString())
    .gt("ends_at", new Date(start).toISOString());
  if (skipId) query = query.neq("id", skipId);
  const { data, error } = await query.limit(1);
  if (error) throw new Error("overlap_check_failed");
  return (data ?? []).length > 0;
}

type TransferSettings = Settings & { bank_reason?: string | null };

// Coordinate, prezzo e causale scelti per questa sola richiesta; senza, valgono quelli
// delle impostazioni. null = dati non validi.
function withTransferDetails(settings: Settings, details: unknown): TransferSettings | null {
  if (details === undefined || details === null) return settings;
  if (typeof details !== "object") return null;
  const d = details as Record<string, unknown>;
  const holder = text(d.holder, 100);
  const iban = text(d.iban, 42).replace(/\s+/g, "").toUpperCase();
  const price = d.price_cents;
  if (holder.length < 2 || holder.length > 100 || !/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) return null;
  if (typeof price !== "number" || !Number.isInteger(price) || price < 100 || price > 100_000) return null;
  // Si salva solo la causale cambiata a mano: senza, vale quella automatica.
  const reason = text(d.reason, 140).replace(/\s+/g, " ");
  if (reason.length > 140) return null;
  return { ...settings, bank_holder: holder, bank_iban: iban, online_price_cents: price, bank_reason: reason || null };
}

// Richiesta di bonifico: prezzo, coordinate e scadenza, oppure il motivo per cui
// non si può chiedere. Le coordinate restano sulla prenotazione: un reinvio usa
// sempre le stesse.
function paymentRequest(
  settings: TransferSettings,
  start: number,
  now: number,
): { code: string } | { patch: Record<string, unknown> } {
  if (!onlinePaymentReady(settings)) return { code: "payment_not_configured" };
  const deadline = Math.min(
    now + settings.payment_window_hours * 3_600_000,
    start - settings.payment_cutoff_hours * 3_600_000,
  );
  if (deadline <= now) return { code: "too_late_to_pay" };
  return {
    patch: {
      status: "awaiting_payment",
      price_cents: settings.online_price_cents,
      bank_holder: settings.bank_holder,
      bank_iban: settings.bank_iban,
      bank_reason: settings.bank_reason ?? null,
      payment_deadline: new Date(deadline).toISOString(),
    },
  };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request, METHODS) });
  if (request.method !== "POST") return json(request, METHODS, 405, { code: "invalid" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = request.headers.get("authorization") ?? "";
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return json(request, METHODS, 503, { code: "unavailable" });
  if (!authorization.startsWith("Bearer ")) return json(request, METHODS, 401, { code: "unauthorized" });

  const asCaller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: isAdmin, error: adminError } = await asCaller.rpc("is_admin");
  if (adminError || isAdmin !== true) return json(request, METHODS, 403, { code: "forbidden" });

  const body = await readJson(request);
  const action = typeof body?.action === "string" ? body.action : "";
  if (!ACTIONS.includes(action)) return json(request, METHODS, 400, { code: "invalid" });

  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const now = Date.now();
  const allowOverlap = body?.allow_overlap === true;

  if (action === "expire") {
    return json(request, METHODS, 200, { ok: true, expired: await expireBookings(supabase) });
  }

  if (action === "calendar") {
    const from = isoOrNull(body?.from);
    const to = isoOrNull(body?.to);
    if (from === null || to === null || to <= from || to - from > MAX_AHEAD_DAYS * DAY) {
      return json(request, METHODS, 400, { code: "invalid" });
    }
    await expireBookings(supabase);
    return json(request, METHODS, 200, await calendar(supabase, from, to));
  }

  if (action === "create") {
    const name = text(body?.name, 80);
    const surname = text(body?.surname, 80);
    const email = text(body?.email, 254).toLowerCase();
    const phone = text(body?.phone, 30).replace(/[\s.-]/g, "");
    const mode = body?.mode === "online" || body?.mode === "in_presenza" ? body.mode : null;
    // Senza "transfer" vale la vecchia regola (pagina dell'area riservata non aggiornata).
    const transfer = typeof body?.transfer === "boolean" ? body.transfer : mode === "online" && body?.free !== true;
    const start = isoOrNull(body?.start);
    if (
      !PERSON_NAME.test(name) || !PERSON_NAME.test(surname) || (email && !validEmail(email)) || (phone && !PHONE_NUMBER.test(phone)) || !mode || start === null
    ) {
      return json(request, METHODS, 400, { code: "invalid" });
    }
    if (mode === "online" && !email) return json(request, METHODS, 400, { code: "email_required" });
    if (start <= now || start > now + MAX_AHEAD_DAYS * DAY) return json(request, METHODS, 400, { code: "invalid_date" });

    const { data: s } = await supabase.from("booking_settings").select("*").single();
    const settings = s as Settings | null;
    if (!settings) return json(request, METHODS, 503, { code: "unavailable" });

    // Paziente già in elenco: la seduta si collega alla sua prima prenotazione,
    // senza copiare i dati.
    const ids = Array.isArray(body?.patient_ids) ? [...new Set(body.patient_ids as unknown[])] : [];
    if (ids.length > 50 || ids.some((x) => typeof x !== "string" || !UUID.test(x))) {
      return json(request, METHODS, 400, { code: "invalid" });
    }
    if (ids.length) {
      const { data: roots } = await supabase.from("bookings").select("id").in("id", ids).is("first_booking_id", null);
      if ((roots ?? []).length !== ids.length) return json(request, METHODS, 409, { code: "wrong_status" });
    }

    const end = start + settings.session_minutes * 60_000;
    const overlap = await overlapsBooking(supabase, start, end);
    if (overlap && !allowOverlap) return json(request, METHODS, 409, { code: "slot_taken" });

    const row: Record<string, unknown> = {
      created_by_admin: true,
      ...(ids.length ? { first_booking_id: ids[0] } : { name, surname, email: email || null, phone: phone || null }),
      mode,
      starts_at: new Date(start).toISOString(),
      ends_at: new Date(end).toISOString(),
      status: "confirmed",
      allow_overlap: overlap,
    };
    if (transfer) {
      const effective = withTransferDetails(settings, body?.transfer_details);
      if (!effective) return json(request, METHODS, 400, { code: "payment_not_configured" });
      const payment = paymentRequest(effective, start, now);
      if ("code" in payment) return json(request, METHODS, 409, { code: payment.code });
      Object.assign(row, payment.patch);
    }

    // Contatti corretti o aggiunti al momento: si aggiornano nella scheda. Un campo
    // lasciato vuoto non cancella quello che c'è.
    if (ids.length && (email || phone)) {
      const { error: contactError } = await supabase
        .from("bookings")
        .update({ ...(email && { email }), ...(phone && { phone }) })
        .in("id", ids);
      if (contactError) return json(request, METHODS, 503, { code: "unavailable" });
    }

    const { data: created, error } = await supabase.from("bookings").insert(row).select(COLUMNS).single();
    if (error || !created) {
      if (error?.code === "23P01") return json(request, METHODS, 409, { code: "slot_taken" });
      console.error(JSON.stringify({ event: "create_failed", code: error?.code ?? "unknown" }));
      return json(request, METHODS, 503, { code: "unavailable" });
    }
    await syncCalendarEvent(supabase, created as Row);
    return json(request, METHODS, 200, { ok: true, id: (created as Row).id });
  }

  if (action === "update_patient") {
    const name = text(body?.name, 80);
    const surname = text(body?.surname, 80);
    const email = text(body?.email, 254).toLowerCase();
    const phone = text(body?.phone, 40).replace(/[\s.-]/g, "");
    const ids = Array.isArray(body?.patient_ids) ? [...new Set(body.patient_ids as unknown[])] : [];
    if (
      !ids.length || ids.length > 50 || ids.some((x) => typeof x !== "string" || !UUID.test(x)) ||
      !PERSON_NAME.test(name) || !PERSON_NAME.test(surname) || (email && !validEmail(email)) || (phone && !PHONE_NUMBER.test(phone))
    ) {
      return json(request, METHODS, 400, { code: "invalid" });
    }
    const { data: roots, error: rootsError } = await supabase
      .from("bookings")
      .select("id,mode,created_by_admin")
      .in("id", ids)
      .is("first_booking_id", null);
    if (rootsError) return json(request, METHODS, 503, { code: "unavailable" });
    if ((roots ?? []).length !== ids.length) return json(request, METHODS, 409, { code: "wrong_status" });
    if (!email) {
      // Senza email solo chi è stato inserito dalla professionista e viene in presenza.
      const { data: online, error: onlineError } = await supabase
        .from("bookings")
        .select("id")
        .in("first_booking_id", ids)
        .eq("mode", "online")
        .limit(1);
      if (onlineError) return json(request, METHODS, 503, { code: "unavailable" });
      if (online?.length || roots?.some((r) => r.mode === "online" || !r.created_by_admin)) {
        return json(request, METHODS, 400, { code: "email_required" });
      }
    }
    const { error } = await supabase
      .from("bookings")
      .update({ name, surname, email: email || null, phone: phone || null })
      .in("id", ids);
    if (error) {
      console.error(JSON.stringify({ event: "update_patient_failed", code: error.code ?? "unknown" }));
      return json(request, METHODS, 503, { code: "unavailable" });
    }
    return json(request, METHODS, 200, { ok: true });
  }

  const id = typeof body?.id === "string" && UUID.test(body.id) ? body.id : null;
  if (!id) return json(request, METHODS, 400, { code: "invalid" });
  const { data: found } = await supabase.from("bookings").select(COLUMNS).eq("id", id).maybeSingle();
  if (!found) return json(request, METHODS, 404, { code: "not_found" });
  const booking = found as Row;

  if (action === "schedule") {
    const mode = body?.mode === "online" || body?.mode === "in_presenza" ? body.mode : null;
    const starts = Array.isArray(body?.starts) ? body.starts.map(isoOrNull) : [];
    if (!mode || starts.length < 1 || starts.length > MAX_SERIES || starts.some((s: number | null) => s === null)) {
      return json(request, METHODS, 400, { code: "invalid" });
    }
    const times = [...new Set(starts as number[])].sort((a, b) => a - b);
    if (times[0] <= now || times[times.length - 1] > now + MAX_AHEAD_DAYS * DAY) {
      return json(request, METHODS, 400, { code: "invalid_date" });
    }
    // Le sedute si collegano sempre alla prima prenotazione del paziente.
    const rootId = booking.first_booking_id ?? booking.id;
    const { data: root } = await supabase.from("bookings").select("status,email").eq("id", rootId).single();
    if (!root || !["confirmed", "paid"].includes(root.status as string)) {
      return json(request, METHODS, 409, { code: "wrong_status" });
    }
    // Online serve l'email: se il paziente non l'ha ancora, arriva con la richiesta.
    const newEmail = mode === "online" && !root.email ? text(body?.email, 254).toLowerCase() : "";
    if (mode === "online" && !root.email && !validEmail(newEmail)) {
      return json(request, METHODS, 400, { code: "email_required" });
    }
    const { data: s } = await supabase.from("booking_settings").select("session_minutes").single();
    const minutes = (s?.session_minutes as number | undefined) ?? 50;
    const overlaps = await Promise.all(times.map((t) => overlapsBooking(supabase, t, t + minutes * 60_000)));
    if (overlaps.includes(true) && !allowOverlap) return json(request, METHODS, 409, { code: "slot_taken" });
    if (newEmail) {
      const { error: emailError } = await supabase.from("bookings").update({ email: newEmail }).eq("id", rootId);
      if (emailError) return json(request, METHODS, 503, { code: "unavailable" });
    }
    const seriesId = times.length > 1 ? crypto.randomUUID() : null;
    const { error } = await supabase.from("bookings").insert(
      times.map((t, i) => ({
        first_booking_id: rootId,
        series_id: seriesId,
        starts_at: new Date(t).toISOString(),
        ends_at: new Date(t + minutes * 60_000).toISOString(),
        mode,
        status: "proposed",
        allow_overlap: overlaps[i],
      })),
    );
    if (error) {
      if (error.code === "23P01") return json(request, METHODS, 409, { code: "slot_taken" });
      console.error(JSON.stringify({ event: "schedule_failed", code: error.code ?? "unknown" }));
      return json(request, METHODS, 503, { code: "unavailable" });
    }
    return json(request, METHODS, 200, { ok: true, created: times.length });
  }

  if (action === "move") {
    // Si può spostare qualunque appuntamento ancora attivo, anche quelli nati dal sito.
    if (!ACTIVE_BOOKING_STATUSES.includes(booking.status)) return json(request, METHODS, 409, { code: "wrong_status" });
    const start = isoOrNull(body?.start);
    if (start === null || start <= now || start > now + MAX_AHEAD_DAYS * DAY) {
      return json(request, METHODS, 400, { code: "invalid_date" });
    }
    const length = Date.parse(booking.ends_at) - Date.parse(booking.starts_at);
    const overlap = await overlapsBooking(supabase, start, start + length, id);
    if (overlap && !allowOverlap) return json(request, METHODS, 409, { code: "slot_taken" });
    const patch: Record<string, string | boolean> = {
      starts_at: new Date(start).toISOString(),
      ends_at: new Date(start + length).toISOString(),
      allow_overlap: overlap,
    };
    if (booking.status === "pending") {
      // La scadenza per confermare non può superare il nuovo inizio.
      const current = booking.confirm_deadline ? Date.parse(booking.confirm_deadline) : start;
      patch.confirm_deadline = new Date(Math.min(current, start)).toISOString();
    }
    if (booking.status === "awaiting_payment") {
      // Il pagamento deve arrivare prima del nuovo inizio, con lo stesso anticipo.
      const { data: s } = await supabase.from("booking_settings").select("payment_cutoff_hours").single();
      const cutoff = ((s?.payment_cutoff_hours as number | undefined) ?? 24) * 3_600_000;
      const current = booking.payment_deadline ? Date.parse(booking.payment_deadline) : start - cutoff;
      const deadline = Math.min(current, start - cutoff);
      if (deadline <= now) return json(request, METHODS, 409, { code: "too_late_to_pay" });
      patch.payment_deadline = new Date(deadline).toISOString();
    }
    const { error } = await supabase.from("bookings").update(patch).eq("id", id).eq("status", booking.status);
    if (error) {
      if (error.code === "23P01") return json(request, METHODS, 409, { code: "slot_taken" });
      return json(request, METHODS, 503, { code: "unavailable" });
    }
  }

  if (action === "mark_paid") {
    if (booking.status !== "awaiting_payment" && booking.status !== "confirmed") {
      return json(request, METHODS, 409, { code: "wrong_status" });
    }
    // Senza modalità: un bonifico atteso è un bonifico, altrimenti non si sa.
    const method = body?.payment_method ?? (booking.status === "awaiting_payment" ? "bonifico" : null);
    const paidAt = body?.paid_on === undefined ? new Date(now).toISOString() : paidOn(body.paid_on, now);
    if ((method !== null && !PAYMENT_METHODS.includes(method as string)) || !paidAt) {
      return json(request, METHODS, 400, { code: "invalid" });
    }
    const { error } = await supabase
      .from("bookings")
      .update({ status: "paid", paid_at: paidAt, payment_method: method })
      .eq("id", id)
      .eq("status", booking.status);
    if (error) return json(request, METHODS, 503, { code: "unavailable" });
  }

  if (action === "mark_unpaid") {
    if (booking.status !== "paid") return json(request, METHODS, 409, { code: "wrong_status" });
    const { error } = await supabase
      .from("bookings")
      .update({ status: "confirmed", paid_at: null, payment_method: null })
      .eq("id", id)
      .eq("status", "paid");
    if (error) return json(request, METHODS, 503, { code: "unavailable" });
  }

  if (action === "cancel_series") {
    if (booking.status !== "proposed" || !booking.series_id) return json(request, METHODS, 409, { code: "wrong_status" });
    await supabase
      .from("bookings")
      .update({ status: "cancelled" })
      .eq("series_id", booking.series_id)
      .eq("status", "proposed")
      .gte("starts_at", booking.starts_at);
    return json(request, METHODS, 200, { ok: true });
  }

  if (action === "delete") {
    // Prima si tolgono da Google gli eventi di questa prenotazione e delle sedute collegate.
    const { data: children } = await supabase.from("bookings").select(COLUMNS).eq("first_booking_id", id);
    for (const row of [booking, ...((children ?? []) as Row[])]) {
      await syncCalendarEvent(supabase, { ...row, status: "deleted" });
    }
    const { error } = await supabase.from("bookings").delete().eq("id", id);
    if (error) return json(request, METHODS, 503, { code: "unavailable" });
    return json(request, METHODS, 200, { ok: true });
  }

  if (action === "link_sent") {
    if (booking.status !== "awaiting_payment") return json(request, METHODS, 409, { code: "wrong_status" });
    await supabase.from("bookings").update({ link_sent_at: new Date(now).toISOString() }).eq("id", id);
  }

  if (action === "decline") {
    if (booking.status !== "pending") return json(request, METHODS, 409, { code: "wrong_status" });
    await supabase.from("bookings").update({ status: "declined" }).eq("id", id).eq("status", "pending");
  }

  if (action === "cancel") {
    if (!["proposed", "confirmed", "awaiting_payment", "paid"].includes(booking.status)) {
      return json(request, METHODS, 409, { code: "wrong_status" });
    }
    await supabase.from("bookings").update({ status: "cancelled" }).eq("id", id);
  }

  if (action === "confirm") {
    // Senza "transfer" vale la vecchia regola (pagina dell'area riservata non aggiornata).
    const transfer = typeof body?.transfer === "boolean" ? body.transfer : booking.mode === "online";
    const previous = booking.status;
    const allowed = transfer ? ["pending", "proposed"] : ["pending", "proposed", "awaiting_payment"];
    if (!allowed.includes(previous)) return json(request, METHODS, 409, { code: "wrong_status" });
    const start = Date.parse(booking.starts_at);
    if (start <= now) return json(request, METHODS, 409, { code: "too_late" });

    let patch: Record<string, unknown> = {
      status: "confirmed",
      price_cents: null,
      payment_deadline: null,
      bank_holder: null,
      bank_iban: null,
      bank_reason: null,
    };
    if (transfer) {
      const { data: s } = await supabase.from("booking_settings").select("*").single();
      if (!s) return json(request, METHODS, 503, { code: "unavailable" });
      const effective = withTransferDetails(s as Settings, body?.transfer_details);
      if (!effective) return json(request, METHODS, 400, { code: "payment_not_configured" });
      const payment = paymentRequest(effective, start, now);
      if ("code" in payment) return json(request, METHODS, 409, { code: payment.code });
      patch = payment.patch;
    }
    const { error } = await supabase.from("bookings").update(patch).eq("id", id).eq("status", previous);
    if (error) return json(request, METHODS, 503, { code: "unavailable" });
  }

  const { data: updated } = await supabase.from("bookings").select(COLUMNS).eq("id", id).single();
  if (updated) await syncCalendarEvent(supabase, updated as Row);
  return json(request, METHODS, 200, { ok: true });
});

// Occupazione del periodo per il calendario dell'area riservata.
// PRIVACY: dagli impegni Google arrivano solo inizio e fine (nessun titolo);
// delle prenotazioni si mandano solo codice, stato e modalità, non i nomi.
async function calendar(supabase: SupabaseClient, from: number, to: number) {
  const fromIso = new Date(from).toISOString();
  const toIso = new Date(to).toISOString();
  const [settingsRes, hoursRes, blocksRes, bookingsRes] = await Promise.all([
    supabase.from("booking_settings").select("session_minutes,buffer_minutes,timezone,closed_holidays,patron_day").single(),
    supabase.from("working_hours").select("weekday,start_time,end_time"),
    supabase.from("blocked_periods").select("starts_at,ends_at,label").lt("starts_at", toIso).gt("ends_at", fromIso),
    supabase
      .from("bookings")
      .select("id,ref,starts_at,ends_at,status,mode")
      .in("status", ACTIVE_BOOKING_STATUSES)
      .lt("starts_at", toIso)
      .gt("ends_at", fromIso),
  ]);

  let google: "ok" | "not_configured" | "error" = "ok";
  let busy: { start: string; end: string }[] = [];
  const sa = serviceAccount();
  const calendarId = Deno.env.get("GOOGLE_CALENDAR_ID")?.trim();
  if (!sa || !calendarId) {
    google = "not_configured";
  } else {
    try {
      busy = (await freeBusy(sa, calendarId, from, to)).map((b) => ({
        start: new Date(b.start).toISOString(),
        end: new Date(b.end).toISOString(),
      }));
    } catch (error) {
      google = "error";
      console.error(JSON.stringify({ event: "calendar_read_failed", reason: String((error as Error).message) }));
    }
  }

  return {
    google,
    busy,
    settings: settingsRes.data,
    hours: (hoursRes.data ?? []).map((h) => ({
      weekday: h.weekday,
      start: String(h.start_time).slice(0, 5),
      end: String(h.end_time).slice(0, 5),
    })),
    blocks: (blocksRes.data ?? []).map((b) => ({ start: b.starts_at, end: b.ends_at, label: b.label })),
    bookings: (bookingsRes.data ?? []).map((b) => ({
      id: b.id,
      ref: b.ref,
      start: b.starts_at,
      end: b.ends_at,
      status: b.status,
      mode: b.mode,
    })),
  };
}
