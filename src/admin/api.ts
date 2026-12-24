import type { SupabaseClient } from "@supabase/supabase-js";
import { ALL_HOLIDAY_CODES } from "../../supabase/functions/_shared/holidays";

export type RequestStatus = "new" | "contacted" | "closed";

export type ContactRequest = {
  id: string;
  created_at: string;
  name: string;
  surname: string | null;
  email: string;
  phone: string | null;
  service: string | null;
  consultation_mode: string | null;
  preferred_time: string | null;
  message: string;
  status: RequestStatus;
  status_changed_at: string | null;
};

export type WorkingInterval = {
  weekday: number; // 1 = lunedì ... 7 = domenica
  start_time: string; // "HH:MM"
  end_time: string;
};

export type BookingSettings = {
  session_minutes: number;
  buffer_minutes: number;
  min_notice_hours: number;
  max_days_ahead: number;
  hours: WorkingInterval[];
  closed_holidays: string[];
  patron_day: string | null; // "MM-DD"
  confirm_window_hours: number;
};

export type BlockedPeriod = {
  id: string;
  starts_at: string; // ISO, con fuso
  ends_at: string;
  all_day: boolean;
  label: string | null;
};

// Ora locale italiana "YYYY-MM-DDTHH:MM", convertita dal database.
export type NewBlock = {
  start_local: string;
  end_local: string;
  all_day: boolean;
  label: string;
};

export type PaymentSettings = {
  online_price_cents: number | null;
  payment_window_hours: number;
  payment_cutoff_hours: number;
  refund_notice_hours: number;
  cancellation_note: string | null;
  video_platform: string | null;
  video_instructions: string | null;
  bank_holder: string | null;
  bank_iban: string | null; // senza spazi, maiuscolo
};

const PAYMENT_COLUMNS =
  "online_price_cents,payment_window_hours,payment_cutoff_hours,refund_notice_hours,cancellation_note,video_platform,video_instructions,bank_holder,bank_iban";

export type BookingStatus =
  | "pending"
  | "proposed"
  | "declined"
  | "confirmed"
  | "awaiting_payment"
  | "paid"
  | "cancelled"
  | "expired";

export type PaymentMethod = "bonifico" | "contanti";
export type PaymentInfo = { method: PaymentMethod; on: string }; // on: "AAAA-MM-GG"

export type Booking = {
  id: string;
  ref: string;
  created_at: string;
  starts_at: string;
  ends_at: string;
  mode: "online" | "in_presenza";
  status: BookingStatus;
  name: string;
  surname: string;
  email: string | null; // può mancare solo per chi viene in presenza
  phone: string | null;
  confirm_deadline: string | null;
  payment_deadline: string | null;
  price_cents: number | null;
  pay_token: string | null;
  link_sent_at: string | null;
  paid_at: string | null;
  payment_method: PaymentMethod | null; // null = non pagata o non indicata
  // Sedute successive: id della prima prenotazione (da cui vengono nome e
  // contatti) e serie di appartenenza. null per la prima prenotazione.
  first_booking_id: string | null;
  series_id: string | null;
  payment_waived: boolean; // seduta online gratuita (casi straordinari)
  created_by_admin: boolean; // appuntamento inserito dalla professionista
  // Coordinate usate per questa richiesta di bonifico; null = quelle del tab
  // «Pagamento e disdetta».
  bank_holder: string | null;
  bank_iban: string | null;
  bank_reason: string | null; // causale cambiata a mano; null = automatica
  move_requested_to: string | null; // nuovo orario chiesto dal paziente, da accettare o rifiutare
};

// Nota organizzativa su un paziente, legata alla sua prima prenotazione.
export type PatientNote = { id: string; body: string; created_at: string };
// Uguale al limite della tabella patient_notes.
export const NOTE_MAX = 1000;

// Coordinate e prezzo scelti per una singola richiesta di bonifico.
export type TransferDetails = {
  holder: string;
  iban: string;
  price_cents: number;
  reason: string | null; // null = causale automatica
};

// Nuovo appuntamento inserito dalla professionista: prima seduta di un paziente
// nuovo, oppure seduta collegata a un paziente già in elenco (patient_ids).
export type NewBooking = {
  name: string;
  surname: string;
  email: string; // vuota = non fornita, ammesso solo in presenza
  phone: string;
  mode: Booking["mode"];
  transfer: boolean; // true = si chiede il bonifico, false = confermato subito
  start: string; // ISO
  allow_overlap: boolean; // orario già occupato, scelto dopo l'avviso
  transfer_details?: TransferDetails;
  // Prime prenotazioni del paziente scelto: la nuova si collega alla prima della
  // lista, email e telefono si aggiornano in tutte.
  patient_ids?: string[];
};

export type PatientData = { name: string; surname: string; email: string; phone: string }; // vuoto = tolto

export type BookingAction =
  | "confirm"
  | "mark_paid"
  | "mark_unpaid"
  | "decline"
  | "cancel"
  | "cancel_series"
  | "link_sent"
  | "delete";

// Le sedute proposte compaiono tra le cose da confermare quando mancano al
// massimo questi giorni.
export const PROPOSED_NOTICE_DAYS = 7;

export const isProposedDue = (b: Booking, now = Date.now()) =>
  b.status === "proposed" && Date.parse(b.starts_at) - now <= PROPOSED_NOTICE_DAYS * 86_400_000;

// Scadenza superata: stesse condizioni di expire_bookings() nel database.
export const isOverdue = (b: Booking, now = Date.now()) => {
  const limit =
    b.status === "pending"
      ? b.confirm_deadline
      : b.status === "proposed"
        ? b.starts_at
        : b.status === "awaiting_payment"
          ? b.payment_deadline
          : null;
  return limit !== null && Date.parse(limit) <= now;
};

// Il paziente ha chiesto un altro orario con «Modifica» nell'email.
export const hasMoveRequest = (b: Booking, now: number) =>
  !!b.move_requested_to && ["confirmed", "paid", "awaiting_payment"].includes(b.status) && Date.parse(b.starts_at) > now;

// Aspetta una decisione: compare in «Da fare», in cima alla scheda Pazienti.
export const isTodo = (b: Booking, now: number) =>
  b.status === "pending" || b.status === "awaiting_payment" || isProposedDue(b, now) || hasMoveRequest(b, now);
// Occupa l'orario ma non è ancora confermata.
export const isTentative = (s: BookingStatus) => s === "proposed" || s === "pending" || s === "awaiting_payment";

const isHeld = (b: Booking) => b.status === "confirmed" || b.status === "paid";
export const isDone = (b: Booking, now: number) => isHeld(b) && Date.parse(b.ends_at) <= now;
// Non ancora pagata, svolta o in programma.
export const isUnpaid = (b: Booking) => (b.status === "confirmed" && !b.payment_waived) || b.status === "awaiting_payment";
// Già svolta e non pagata: è questa che va sollecitata (contatore sulla scheda).
export const isToPay = (b: Booking, now: number) => isDone(b, now) && isUnpaid(b);

// Cose da fare dell'area riservata (contatore e barra "Da fare").
export function bookingTodo(list: Booking[], now = Date.now()) {
  return {
    pending: list.filter((b) => b.status === "pending").length,
    proposedDue: list.filter((b) => isProposedDue(b, now)).length,
    moves: list.filter((b) => hasMoveRequest(b, now)).length,
    awaiting: list.filter((b) => b.status === "awaiting_payment").length,
    linkMissing: list.filter((b) => b.status === "awaiting_payment" && !b.link_sent_at).length,
    toPay: list.filter((b) => isToPay(b, now)).length,
  };
}

export type CalendarInterval = { start: string; end: string };
export type CalendarBooking = CalendarInterval & {
  id: string;
  name: string; // nome e cognome del paziente
  status: BookingStatus;
  mode: Booking["mode"];
};
export type CalendarData = {
  google: "ok" | "not_configured" | "error";
  busy: CalendarInterval[]; // impegni Google: solo occupato, nessun titolo
  settings: {
    session_minutes: number;
    buffer_minutes: number;
    timezone: string;
    closed_holidays: string[];
    patron_day: string | null;
  };
  hours: { weekday: number; start: string; end: string }[];
  blocks: (CalendarInterval & { label: string | null })[];
  bookings: CalendarBooking[];
};

const BOOKING_COLUMNS =
  "id,ref,created_at,starts_at,ends_at,mode,status,name,surname,email,phone,confirm_deadline,payment_deadline,price_cents,pay_token,link_sent_at,paid_at,payment_method,first_booking_id,series_id,payment_waived,created_by_admin,bank_holder,bank_iban,bank_reason,move_requested_to," +
  // Con il nome della colonna: Supabase rifiuta il nome del vincolo quando la
  // tabella è collegata a sé stessa (errore PGRST200).
  "first:first_booking_id(name,surname,email,phone)";

const PAGE = 500;
const ACTIVE_STATUSES: BookingStatus[] = ["pending", "proposed", "awaiting_payment", "confirmed", "paid"];
const calendarBooking = (b: Pick<Booking, "id" | "name" | "surname" | "starts_at" | "ends_at" | "status" | "mode">): CalendarBooking => ({
  id: b.id,
  name: `${b.name} ${b.surname}`,
  start: b.starts_at,
  end: b.ends_at,
  status: b.status,
  mode: b.mode,
});

// Destinatario di un'email: l'indirizzo lo legge il server dalla richiesta o
// dalla prenotazione.
// manage: con i pulsanti «Modifica» e «Annulla» per il paziente.
export type MailTarget = { id: string } | { booking_id: string; manage?: boolean };
export type MailContent = { subject: string; text: string };

// Casella dello studio (scheda «Messaggi»): letta al momento da Aruba, mai salvata.
export type MailFolder = "inbox" | "sent" | "junk" | "trash";
export type MailAddress = { name: string; address: string };
export type MailSummary = {
  uid: number;
  from: MailAddress | null;
  to: MailAddress[];
  subject: string;
  date: string;
  seen: boolean;
  answered: boolean;
  files: number;
};
export type MailMessage = {
  uid: number;
  from: MailAddress | null;
  replyTo: MailAddress[];
  to: MailAddress[];
  cc: MailAddress[];
  subject: string;
  date: string;
  text: string | null;
  html: string | null;
  files: { part: string; type: string; name: string; size: number }[];
};
export type MailCounts = Record<MailFolder, { total: number; unseen: number }>;
export type MailPage = { total: number; counts: MailCounts; messages: MailSummary[] };
export type OutgoingMail = {
  to: string[];
  subject: string;
  text: string;
  files: { name: string; type: string; data: string }[]; // base64
  hidden: boolean; // più destinatari: nessuno vede gli altri
  reply?: { folder: MailFolder; uid: number };
};

export type AdminUser = { id: string; email: string; you: boolean; active: boolean };

type BookingRowWithFirst = Booking & {
  first: Pick<Booking, "name" | "surname" | "email" | "phone"> | null;
};

// Le sedute successive non hanno dati propri: li prendono dalla prima prenotazione.
const withPatient = ({ first, ...b }: BookingRowWithFirst): Booking =>
  first ? { ...b, name: first.name, surname: first.surname, email: first.email, phone: first.phone } : b;

export type AvailabilityPreview = {
  slots: string[]; // ISO
  calendar: "ok" | "not_configured" | "error";
};

export type RequestsApi = {
  list(): Promise<ContactRequest[]>;
  countNew(): Promise<number>;
  setStatus(id: string, status: RequestStatus): Promise<void>;
  // Invia dalla casella dello studio; il testo non viene salvato.
  sendMail(target: MailTarget, mail: MailContent): Promise<{ code?: string; saved?: boolean }>;
  // Posta: in caso di errore lanciano un Error con il codice.
  mailCounts(): Promise<MailCounts>;
  mailList(folder: MailFolder, offset: number, query: string): Promise<MailPage>;
  mailRead(folder: MailFolder, uid: number): Promise<MailMessage>;
  mailAttachment(folder: MailFolder, uid: number, part: string): Promise<Blob>;
  mailSeen(folder: MailFolder, uid: number, seen: boolean): Promise<void>;
  mailMove(folder: MailFolder, uid: number, to: MailFolder): Promise<void>;
  mailDelete(uid: number): Promise<void>; // definitivo, solo dal cestino
  mailEmptyTrash(): Promise<void>;
  mailTidy(): Promise<number>; // vecchie copie: da «In arrivo» alle inviate
  mailSend(mail: OutgoingMail): Promise<{ saved: boolean }>; // saved: copia tra le inviate
  listAdmins(): Promise<AdminUser[]>;
  inviteAdmin(email: string): Promise<{ code?: string }>;
  removeAdmin(id: string): Promise<{ code?: string }>;
  remove(id: string): Promise<void>;
  countExpired(): Promise<number>;
  deleteExpired(): Promise<number>;
  getSettings(): Promise<BookingSettings>;
  saveSettings(settings: BookingSettings): Promise<void>;
  listBlocks(): Promise<BlockedPeriod[]>;
  addBlock(block: NewBlock): Promise<void>;
  removeBlock(id: string): Promise<void>;
  previewAvailability(): Promise<AvailabilityPreview>;
  getPayment(): Promise<PaymentSettings>;
  savePayment(p: PaymentSettings): Promise<void>;
  listBookings(): Promise<Booking[]>;
  // transfer vale solo per "confirm": true = prima si chiede il bonifico.
  manageBooking(
    action: BookingAction,
    id: string,
    transfer?: boolean,
    details?: TransferDetails,
    paid?: PaymentInfo, // solo per "mark_paid"
  ): Promise<{ code?: string }>;
  calendar(from: string, to: string): Promise<CalendarData>;
  bookingsBetween(from: string, to: string): Promise<CalendarBooking[]>;
  // email: solo se il paziente non l'aveva ancora e la seduta è online.
  schedule(
    id: string,
    mode: Booking["mode"],
    starts: string[],
    allowOverlap: boolean,
    email?: string,
  ): Promise<{ code?: string }>;
  move(id: string, start: string, allowOverlap: boolean): Promise<{ code?: string }>;
  // Rifiuta l'orario chiesto dal paziente (requested): l'appuntamento resta com'è.
  declineMove(id: string, requested: string): Promise<{ code?: string }>;
  // ids: tutte le prime prenotazioni del paziente.
  updatePatient(ids: string[], data: PatientData): Promise<{ code?: string }>;
  createBooking(input: NewBooking): Promise<{ code?: string; id?: string }>;
  // Note del paziente, dalla più recente. In caso di errore lanciano.
  listNotes(bookingIds: string[]): Promise<PatientNote[]>;
  addNote(bookingId: string, body: string): Promise<void>;
  updateNote(id: string, body: string): Promise<void>;
  deleteNote(id: string): Promise<void>;
};

async function invokeFunction(
  client: SupabaseClient,
  name: string,
  body: Record<string, unknown>,
): Promise<{ code?: string; data?: unknown }> {
  const { data, error } = await client.functions.invoke(name, { body });
  if (error) {
    // Il codice dell'errore (per esempio "payment_not_configured") arriva nel corpo.
    const context = (error as { context?: Response }).context;
    const res = context ? await context.json().catch(() => null) : null;
    return { code: (res as { code?: string } | null)?.code ?? "error" };
  }
  return { data };
}

const invokeManage = (client: SupabaseClient, body: Record<string, unknown>) =>
  invokeFunction(client, "manage-booking", body);

const hhmm = (t: string) => t.slice(0, 5);

// Uguale a MAX_TEXT in supabase/functions/reply-request.
export const REPLY_MAX = 5000;

const COLUMNS =
  "id,created_at,name,surname,email,phone,service,consultation_mode,preferred_time,message,status,status_changed_at";

export function supabaseApi(client: SupabaseClient): RequestsApi {
  // Appuntamenti attivi del periodo, con il nome del paziente.
  const bookingsBetween = async (from: string, to: string): Promise<CalendarBooking[]> => {
    const all: CalendarBooking[] = [];
    for (;;) {
      const { data, error } = await client
        .from("bookings")
        .select("id,starts_at,ends_at,mode,status,name,surname,first:first_booking_id(name,surname)")
        .in("status", ACTIVE_STATUSES)
        .lt("starts_at", to)
        .gt("ends_at", from)
        .order("starts_at", { ascending: true })
        .order("id", { ascending: true })
        .range(all.length, all.length + PAGE - 1);
      if (error) throw error;
      const page = (data ?? []) as unknown as (Booking & { first: Pick<Booking, "name" | "surname"> | null })[];
      all.push(...page.map((b) => calendarBooking({ ...b, ...(b.first ?? {}) })));
      if (page.length < PAGE) return all;
    }
  };
  // In Irlanda, come il resto: la posta non passa da server fuori UE.
  const mailbox = async (body: Record<string, unknown>): Promise<unknown> => {
    const { code, data } = await invokeFunction(client, "mailbox?forceFunctionRegion=eu-west-1", body);
    if (code) throw new Error(code);
    return data;
  };
  return {
    async mailCounts() {
      return ((await mailbox({ action: "unread" })) as { counts: MailCounts }).counts;
    },
    async mailList(folder, offset, query) {
      return (await mailbox({ action: "list", folder, offset, query })) as MailPage;
    },
    async mailRead(folder, uid) {
      return (await mailbox({ action: "read", folder, uid })) as MailMessage;
    },
    async mailAttachment(folder, uid, part) {
      return (await mailbox({ action: "attachment", folder, uid, part })) as Blob;
    },
    async mailSeen(folder, uid, seen) {
      await mailbox({ action: "seen", folder, uid, seen });
    },
    async mailMove(folder, uid, to) {
      await mailbox({ action: "move", folder, uid, to });
    },
    async mailDelete(uid) {
      await mailbox({ action: "delete", folder: "trash", uid });
    },
    async mailEmptyTrash() {
      await mailbox({ action: "empty_trash" });
    },
    async mailTidy() {
      return ((await mailbox({ action: "tidy" })) as { moved: number }).moved;
    },
    async mailSend({ reply, ...mail }) {
      return (await mailbox({ action: "send", ...mail, ...reply })) as { saved: boolean };
    },
    bookingsBetween,
    async list() {
      const { data, error } = await client
        .from("contact_requests")
        .select(COLUMNS)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as ContactRequest[];
    },
    // Solo il numero: nomi e messaggi non vengono scaricati.
    async countNew() {
      const { count, error } = await client
        .from("contact_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "new");
      if (error) throw error;
      return count ?? 0;
    },
    async setStatus(id, status) {
      const { error } = await client.from("contact_requests").update({ status }).eq("id", id);
      if (error) throw error;
    },
    async sendMail(target, mail) {
      // Eseguita in Irlanda, come il database: il testo non passa da server fuori UE.
      const { code, data } = await invokeFunction(client, "reply-request?forceFunctionRegion=eu-west-1", {
        ...target,
        ...mail,
      });
      return { code, saved: (data as { saved?: boolean } | undefined)?.saved };
    },
    async listAdmins() {
      const { code, data } = await invokeFunction(client, "manage-admins", { action: "list" });
      if (code) throw new Error(code);
      return (data as { admins: AdminUser[] }).admins;
    },
    async inviteAdmin(email) {
      const { code } = await invokeFunction(client, "manage-admins", { action: "invite", email });
      return { code };
    },
    async removeAdmin(id) {
      const { code } = await invokeFunction(client, "manage-admins", { action: "remove", id });
      return { code };
    },
    async remove(id) {
      const { error } = await client.from("contact_requests").delete().eq("id", id);
      if (error) throw error;
    },
    async countExpired() {
      const { data, error } = await client.rpc("count_expired_contact_requests");
      if (error) throw error;
      return Number(data ?? 0);
    },
    async deleteExpired() {
      const { data, error } = await client.rpc("delete_expired_contact_requests");
      if (error) throw error;
      return Number(data ?? 0);
    },
    async getSettings() {
      const [settings, hours] = await Promise.all([
        client
          .from("booking_settings")
          .select("session_minutes,buffer_minutes,min_notice_hours,max_days_ahead,closed_holidays,patron_day,confirm_window_hours")
          .single(),
        client
          .from("working_hours")
          .select("weekday,start_time,end_time")
          .order("weekday")
          .order("start_time"),
      ]);
      if (settings.error) throw settings.error;
      if (hours.error) throw hours.error;
      return {
        ...(settings.data as Omit<BookingSettings, "hours">),
        hours: (hours.data ?? []).map((h) => ({
          weekday: h.weekday as number,
          start_time: hhmm(h.start_time as string),
          end_time: hhmm(h.end_time as string),
        })),
      };
    },
    async saveSettings(s) {
      const { error } = await client.rpc("save_booking_settings", {
        p_session_minutes: s.session_minutes,
        p_buffer_minutes: s.buffer_minutes,
        p_min_notice_hours: s.min_notice_hours,
        p_max_days_ahead: s.max_days_ahead,
        p_hours: s.hours,
        p_closed_holidays: s.closed_holidays,
        p_patron_day: s.patron_day,
      });
      if (error) throw error;
      const { error: confirmError } = await client
        .from("booking_settings")
        .update({ confirm_window_hours: s.confirm_window_hours })
        .eq("id", true);
      if (confirmError) throw confirmError;
    },
    async listBlocks() {
      const { data, error } = await client
        .from("blocked_periods")
        .select("id,starts_at,ends_at,all_day,label")
        .gt("ends_at", new Date().toISOString())
        .order("starts_at");
      if (error) throw error;
      return (data ?? []) as BlockedPeriod[];
    },
    async addBlock(b) {
      const { error } = await client.rpc("add_blocked_period", {
        p_start_local: b.start_local,
        p_end_local: b.end_local,
        p_all_day: b.all_day,
        p_label: b.label,
      });
      if (error) throw error;
    },
    async removeBlock(id) {
      const { error } = await client.from("blocked_periods").delete().eq("id", id);
      if (error) throw error;
    },
    async previewAvailability() {
      const { data, error } = await client.functions.invoke("availability", { method: "GET" });
      if (error) throw error;
      return data as AvailabilityPreview;
    },
    async getPayment() {
      const { data, error } = await client.from("booking_settings").select(PAYMENT_COLUMNS).single();
      if (error) throw error;
      return data as PaymentSettings;
    },
    async savePayment(p) {
      const { error } = await client.from("booking_settings").update(p).eq("id", true);
      if (error) throw error;
    },
    async listBookings() {
      const read = async () => {
        // A pagine: i conteggi dei pazienti servono su tutte le sedute.
        const all: Booking[] = [];
        for (;;) {
          const { data, error } = await client
            .from("bookings")
            .select(BOOKING_COLUMNS)
            .order("starts_at", { ascending: true })
            .order("id", { ascending: true })
            .range(all.length, all.length + PAGE - 1);
          if (error) throw error;
          const page = ((data ?? []) as unknown as BookingRowWithFirst[]).map(withPatient);
          all.push(...page);
          if (page.length < PAGE) return all;
        }
      };
      const list = await read();
      if (!list.some((b) => isOverdue(b))) return list;
      // Scadenze superate: si liberano gli orari e si rilegge. Se non riesce,
      // l'elenco si mostra comunque.
      const { code } = await invokeManage(client, { action: "expire" });
      return code ? list : read();
    },
    async manageBooking(action, id, transfer, details, paid) {
      const { code } = await invokeManage(client, {
        action, id, transfer, transfer_details: details, payment_method: paid?.method, paid_on: paid?.on,
      });
      return { code };
    },
    async calendar(from, to) {
      // Prima gli orari (che fanno anche scadere le prenotazioni superate), poi i nomi.
      const { code, data } = await invokeManage(client, { action: "calendar", from, to });
      if (code) throw new Error(code);
      return { ...(data as CalendarData), bookings: await bookingsBetween(from, to) };
    },
    async schedule(id, mode, starts, allowOverlap, email) {
      const { code } = await invokeManage(client, { action: "schedule", id, mode, starts, allow_overlap: allowOverlap, email });
      return { code };
    },
    async move(id, start, allowOverlap) {
      const { code } = await invokeManage(client, { action: "move", id, start, allow_overlap: allowOverlap });
      return { code };
    },
    async declineMove(id, requested) {
      const { data, error } = await client.rpc("decline_move_request", { p_id: id, p_requested: requested });
      return error ? { code: "error" } : data === true ? {} : { code: "wrong_status" };
    },
    async updatePatient(ids, data) {
      const { code } = await invokeManage(client, { action: "update_patient", patient_ids: ids, ...data });
      return { code };
    },
    async listNotes(bookingIds) {
      const { data, error } = await client
        .from("patient_notes")
        .select("id,body,created_at")
        .in("booking_id", bookingIds)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as PatientNote[];
    },
    async addNote(bookingId, body) {
      const { error } = await client.from("patient_notes").insert({ booking_id: bookingId, body });
      if (error) throw error;
    },
    async updateNote(id, body) {
      // Con select: se la nota non c'è più, è un errore e non un salvataggio a vuoto.
      const { error } = await client.from("patient_notes").update({ body }).eq("id", id).select("id").single();
      if (error) throw error;
    },
    async deleteNote(id) {
      const { error } = await client.from("patient_notes").delete().eq("id", id);
      if (error) throw error;
    },
    async createBooking(input) {
      const { code, data } = await invokeManage(client, { action: "create", ...input });
      return { code, id: (data as { id?: string } | undefined)?.id };
    },
  };
}

// Solo in sviluppo (npm run dev, admin.html?demo): dati inventati per vedere
// l'interfaccia senza account e senza toccare il database. Non finisce nel build.
export function demoApi(): RequestsApi {
  const day = 86_400_000;
  const now = Date.now();
  type DemoMail = MailMessage & { folder: MailFolder; seen: boolean; answered: boolean };
  const studio = { name: "Dr.ssa Jerarda Damaris Ceglia", address: "info@jerardaceglia.it" };
  const demoMail = (uid: number, hours: number, m: Partial<DemoMail>): DemoMail => ({
    uid, folder: "inbox", from: studio, replyTo: [], to: [studio], cc: [], subject: "", text: null, html: null, files: [],
    seen: true, answered: false, date: new Date(now - hours * 3_600_000).toISOString(), ...m,
  });
  let mails: DemoMail[] = [
    demoMail(1, 2, {
      from: { name: "Esempio Quattro", address: "esempio.quattro@example.com" }, subject: "Domanda sull'orario", seen: false,
      text: "Buongiorno,\n\nè possibile spostare l'appuntamento nel pomeriggio?\n\nGrazie,\nEsempio Quattro",
    }),
    demoMail(2, 26, {
      from: { name: "Fornitore di esempio", address: "fatture@example.com" }, subject: "Fattura di dicembre",
      html: '<style>h1{color:#a33}</style><h1>Fattura di esempio</h1><p>In allegato trovi la fattura. <a href="https://example.com/">Apri il sito</a></p><img src="https://example.com/pixel.png"><script>document.title="BUCATO";parent.document.title="BUCATO"</script>',
      files: [{ part: "2", type: "application/pdf", name: "fattura-esempio.pdf", size: 84_000 }],
    }),
    demoMail(3, 50, {
      folder: "sent", to: [{ name: "", address: "esempio.sei@example.com" }], subject: "Coordinate per il bonifico",
      text: "Gentile Esempio,\n\necco le coordinate per il bonifico.",
    }),
  ];
  mails.push(
    demoMail(4, 60, { to: [{ name: "", address: "esempio.sette@example.com" }], subject: "Conferma della seduta", text: "Copia di un'email inviata." }),
    demoMail(5, 70, { folder: "trash", from: { name: "Pubblicità", address: "promo@example.com" }, subject: "Offerta di esempio", text: "Prova." }),
    demoMail(6, 80, { folder: "trash", from: { name: "Pubblicità", address: "promo@example.com" }, subject: "Altra offerta", text: "Prova." }),
    demoMail(7, 2, { subject: "Nuova richiesta di contatto da Esempio Uno", seen: false, text: "Nuova richiesta di contatto da Esempio Uno." }),
    demoMail(9, 3, {
      subject: "Cambio di orario da confermare", seen: false,
      text: "Esempio Otto chiede di spostare l'appuntamento online.",
    }),
    demoMail(10, 5, { from: { name: "", address: "Esempio.Sette@example.com" }, subject: "Grazie", text: "A presto." }),
    demoMail(8, 1, { from: { name: "Esempio Uno", address: "esempio.uno@example.com" }, subject: "Dimenticavo", text: "Va bene anche il mercoledì." }),
  );
  const isCopy = (m: DemoMail) => m.folder === "inbox" && m.from?.address === studio.address && !m.to.some((a) => a.address === studio.address);
  const mailCounts = () =>
    Object.fromEntries(
      (["inbox", "sent", "junk", "trash"] as const).map((f) => {
        const list = mails.filter((m) => m.folder === f);
        return [f, { total: list.length, unseen: list.filter((m) => !m.seen).length }];
      }),
    ) as MailCounts;
  let rows: ContactRequest[] = [
    {
      id: "demo-1",
      created_at: new Date(now - 2 * 3_600_000).toISOString(),
      name: "Esempio",
      surname: "Uno",
      email: "esempio.uno@example.com",
      phone: "+390000000000",
      service: "Psicoterapia individuale",
      consultation_mode: "Online",
      preferred_time: "Martedì pomeriggio",
      message: "Vorrei sapere se ci sono disponibilità il martedì dopo le 17.",
      status: "new",
      status_changed_at: null,
    },
    {
      id: "demo-2",
      created_at: new Date(now - 3 * day).toISOString(),
      name: "Esempio",
      surname: "Due",
      email: "esempio.due@example.com",
      phone: null,
      service: "Terapia di coppia",
      consultation_mode: "In presenza",
      preferred_time: null,
      message: "",
      status: "contacted",
      status_changed_at: new Date(now - 2 * day).toISOString(),
    },
    {
      id: "demo-3",
      created_at: new Date(now - 220 * day).toISOString(),
      name: "Esempio",
      surname: "Tre",
      email: "esempio.tre@example.com",
      phone: null,
      service: "Altro",
      consultation_mode: "Online",
      preferred_time: "Mattina",
      message: "Domanda sui costi.",
      status: "closed",
      status_changed_at: new Date(now - 200 * day).toISOString(),
    },
  ];
  const expired = (r: ContactRequest) =>
    (r.status === "closed" &&
      new Date(r.status_changed_at ?? r.created_at).getTime() < now - 182 * day) ||
    new Date(r.created_at).getTime() < now - 365 * day;
  let settings: BookingSettings = {
    session_minutes: 50,
    buffer_minutes: 10,
    min_notice_hours: 24,
    max_days_ahead: 60,
    hours: [1, 2, 3, 4, 5].flatMap((weekday) => [
      { weekday, start_time: "09:00", end_time: "13:00" },
      { weekday, start_time: "15:00", end_time: "19:00" },
    ]),
    closed_holidays: [...ALL_HOLIDAY_CODES],
    patron_day: null,
    confirm_window_hours: 48,
  };
  // In demo l'ora locale è trattata come ora del browser: basta per l'anteprima.
  let blocks: BlockedPeriod[] = [
    {
      id: "block-1",
      starts_at: new Date(new Date(now + 10 * day).setHours(0, 0, 0, 0)).toISOString(),
      ends_at: new Date(new Date(now + 17 * day).setHours(0, 0, 0, 0)).toISOString(),
      all_day: true,
      label: "Ferie",
    },
  ];
  let admins: AdminUser[] = [{ id: "a1", email: "studio@example.com", you: true, active: true }];
  let payment: PaymentSettings = {
    online_price_cents: 7000,
    payment_window_hours: 48,
    payment_cutoff_hours: 24,
    refund_notice_hours: 48,
    cancellation_note: null,
    video_platform: "Esempio Video",
    video_instructions: "Riceverai il link della videochiamata via email il giorno prima della seduta.",
    bank_holder: "Esempio Intestatario",
    bank_iban: "IT60X0542811101000000123456", // IBAN di esempio usato nella documentazione bancaria
  };
  const at = (days: number, hour: number) => {
    const d = new Date(now + days * day);
    d.setHours(hour, 0, 0, 0);
    return d.toISOString();
  };
  const demoBooking = (b: Partial<Booking> & Pick<Booking, "id" | "ref" | "status" | "mode" | "name" | "surname" | "starts_at">): Booking => ({
    created_at: new Date(now - 3_600_000).toISOString(),
    ends_at: new Date(Date.parse(b.starts_at) + 50 * 60_000).toISOString(),
    email: `${b.name.toLowerCase()}.${b.surname.toLowerCase()}@example.com`,
    phone: null,
    confirm_deadline: new Date(now + 40 * 3_600_000).toISOString(),
    payment_deadline: null,
    price_cents: null,
    pay_token: null,
    link_sent_at: null,
    paid_at: null,
    payment_method: null,
    first_booking_id: null,
    series_id: null,
    payment_waived: false,
    created_by_admin: false,
    bank_holder: null,
    bank_iban: null,
    bank_reason: null,
    move_requested_to: null,
    ...b,
  });
  const ACTIVE = ACTIVE_STATUSES;
  const overlaps = (start: number, end: number, skipId?: string) =>
    bookings.some(
      (x) => x.id !== skipId && ACTIVE.includes(x.status) && Date.parse(x.starts_at) < end && start < Date.parse(x.ends_at),
    );
  let bookings: Booking[] = [
    demoBooking({ id: "b1", ref: "A7K2C9", status: "pending", mode: "in_presenza", name: "Esempio", surname: "Quattro", starts_at: at(3, 10) }),
    demoBooking({ id: "b2", ref: "F31B07", status: "pending", mode: "online", name: "Esempio", surname: "Cinque", starts_at: at(4, 16) }),
    demoBooking({
      id: "b3", ref: "9D04EE", status: "awaiting_payment", mode: "online", name: "Esempio", surname: "Sei", starts_at: at(6, 11),
      payment_deadline: new Date(now + 30 * 3_600_000).toISOString(), price_cents: 7000,
    }),
    demoBooking({ id: "b4", ref: "C2A851", status: "confirmed", mode: "in_presenza", name: "Esempio", surname: "Sette", starts_at: at(1, 9) }),
    demoBooking({
      id: "b5", ref: "E81F3A", status: "proposed", mode: "in_presenza", name: "Esempio", surname: "Sette", starts_at: at(5, 9),
      confirm_deadline: null, first_booking_id: "b4", series_id: "s1",
    }),
    // Paziente con sedute già svolte, per la scheda Pazienti.
    demoBooking({
      id: "b7", ref: "4B19D0", status: "paid", mode: "in_presenza", name: "Esempio", surname: "Otto", starts_at: at(-21, 10),
      paid_at: at(-21, 11), payment_method: "bonifico", created_by_admin: true,
    }),
    demoBooking({
      id: "b8", ref: "5C20E1", status: "paid", mode: "in_presenza", name: "Esempio", surname: "Otto", starts_at: at(-14, 10),
      paid_at: at(-14, 11), first_booking_id: "b7",
    }),
    demoBooking({
      id: "b9", ref: "6D31F2", status: "confirmed", mode: "online", name: "Esempio", surname: "Otto", starts_at: at(-7, 10),
      first_booking_id: "b7",
    }),
    demoBooking({
      id: "b10", ref: "8F44A0", status: "paid", mode: "online", name: "Esempio", surname: "Otto", starts_at: at(6, 12),
      paid_at: at(-1, 11), payment_method: "bonifico", first_booking_id: "b7", move_requested_to: at(8, 16),
    }),
    demoBooking({
      id: "b6", ref: "07BD52", status: "proposed", mode: "in_presenza", name: "Esempio", surname: "Sette", starts_at: at(12, 9),
      confirm_deadline: null, first_booking_id: "b4", series_id: "s1",
    }),
  ];
  let notes: (PatientNote & { booking_id: string })[] = [
    { id: "n1", booking_id: "b4", body: "Preferisce il pomeriggio.", created_at: new Date(now - 2 * day).toISOString() },
  ];
  return {
    async listNotes(bookingIds) {
      return notes.filter((n) => bookingIds.includes(n.booking_id)).sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
    async addNote(bookingId, body) {
      notes = [...notes, { id: crypto.randomUUID(), booking_id: bookingId, body, created_at: new Date().toISOString() }];
    },
    async updateNote(id, body) {
      notes = notes.map((n) => (n.id === id ? { ...n, body } : n));
    },
    async deleteNote(id) {
      notes = notes.filter((n) => n.id !== id);
    },
    async listBookings() {
      bookings = bookings.map((b) => (isOverdue(b) ? { ...b, status: "expired" } : b));
      return bookings.map((b) => ({ ...b }));
    },
    async calendar(from, to) {
      const f = Date.parse(from);
      const t = Date.parse(to);
      const busy: CalendarInterval[] = [];
      // Impegni finti nel calendario Google: martedì 15-17, giovedì 9-10:30.
      for (let d = new Date(f); d.getTime() < t; d = new Date(d.getTime() + day)) {
        const wd = d.getDay();
        const slot = (h1: number, m1: number, h2: number, m2: number) =>
          busy.push({
            start: new Date(new Date(d).setHours(h1, m1, 0, 0)).toISOString(),
            end: new Date(new Date(d).setHours(h2, m2, 0, 0)).toISOString(),
          });
        if (wd === 2) slot(15, 0, 17, 0);
        if (wd === 4) slot(9, 0, 10, 30);
      }
      return {
        google: "ok",
        busy,
        settings: {
          session_minutes: settings.session_minutes,
          buffer_minutes: settings.buffer_minutes,
          timezone: "Europe/Rome",
          closed_holidays: settings.closed_holidays,
          patron_day: settings.patron_day,
        },
        hours: settings.hours.map((h) => ({ weekday: h.weekday, start: h.start_time, end: h.end_time })),
        blocks: blocks
          .filter((b) => Date.parse(b.starts_at) < t && Date.parse(b.ends_at) > f)
          .map((b) => ({ start: b.starts_at, end: b.ends_at, label: b.label })),
        bookings: bookings
          .filter((b) => ACTIVE.includes(b.status) && Date.parse(b.starts_at) < t && Date.parse(b.ends_at) > f)
          .map(calendarBooking),
      };
    },
    async bookingsBetween(from, to) {
      return bookings
        .filter((b) => ACTIVE.includes(b.status) && b.starts_at < to && b.ends_at > from)
        .map(calendarBooking);
    },
    async schedule(id, mode, starts, allowOverlap, email) {
      const b = bookings.find((x) => x.id === id);
      if (!b) return { code: "not_found" };
      const root = bookings.find((x) => x.id === (b.first_booking_id ?? b.id)) ?? b;
      const length = settings.session_minutes * 60_000;
      if (!allowOverlap && starts.some((s) => overlaps(Date.parse(s), Date.parse(s) + length))) return { code: "slot_taken" };
      if (mode === "online" && !root.email) {
        if (!email) return { code: "email_required" };
        root.email = email;
        bookings = bookings.map((x) => (x.id === root.id || x.first_booking_id === root.id ? { ...x, email } : x));
      }
      const series = starts.length > 1 ? crypto.randomUUID() : null;
      bookings = [
        ...bookings,
        ...starts.map((s) =>
          demoBooking({
            id: crypto.randomUUID(),
            ref: Math.random().toString(16).slice(2, 8).toUpperCase(),
            status: "proposed",
            mode,
            name: root.name,
            surname: root.surname,
            email: root.email,
            starts_at: s,
            ends_at: new Date(Date.parse(s) + length).toISOString(),
            confirm_deadline: null,
            first_booking_id: root.id,
            series_id: series,
          }),
        ),
      ];
      return {};
    },
    async declineMove(id, requested) {
      const b = bookings.find((x) => x.id === id);
      if (b?.move_requested_to !== requested) return { code: "wrong_status" };
      bookings = bookings.map((x) => (x.id === id ? { ...x, move_requested_to: null } : x));
      return {};
    },
    async updatePatient(ids, data) {
      const mine = (x: Booking) => ids.includes(x.first_booking_id ?? x.id);
      if (!data.email && bookings.some((x) => mine(x) && x.mode === "online")) return { code: "email_required" };
      bookings = bookings.map((x) => (mine(x) ? { ...x, ...data, email: data.email || null, phone: data.phone || null } : x));
      return {};
    },
    async createBooking(input) {
      const start = Date.parse(input.start);
      const length = settings.session_minutes * 60_000;
      if (!input.allow_overlap && overlaps(start, start + length)) return { code: "slot_taken" };
      const ids = input.patient_ids ?? [];
      const contact = { ...(input.email && { email: input.email }), ...(input.phone && { phone: input.phone }) };
      bookings = bookings.map((x) => (ids.includes(x.first_booking_id ?? x.id) ? { ...x, ...contact } : x));
      const id = crypto.randomUUID();
      bookings = [
        ...bookings,
        demoBooking({
          id,
          ref: Math.random().toString(16).slice(2, 8).toUpperCase(),
          status: input.transfer ? "awaiting_payment" : "confirmed",
          mode: input.mode,
          name: input.name,
          surname: input.surname,
          email: input.email || null,
          phone: input.phone || null,
          starts_at: new Date(start).toISOString(),
          ends_at: new Date(start + length).toISOString(),
          confirm_deadline: null,
          created_by_admin: true,
          first_booking_id: ids[0] ?? null,
          price_cents: input.transfer ? (input.transfer_details?.price_cents ?? payment.online_price_cents) : null,
          bank_holder: input.transfer_details?.holder ?? null,
          bank_iban: input.transfer_details?.iban ?? null,
          bank_reason: input.transfer_details?.reason ?? null,
          payment_deadline: input.transfer ? new Date(Date.now() + payment.payment_window_hours * 3_600_000).toISOString() : null,
        }),
      ];
      return { id };
    },
    async move(id, start, allowOverlap) {
      const b = bookings.find((x) => x.id === id);
      if (!b || !ACTIVE.includes(b.status)) return { code: "wrong_status" };
      const length = Date.parse(b.ends_at) - Date.parse(b.starts_at);
      const s = Date.parse(start);
      if (!allowOverlap && overlaps(s, s + length, id)) return { code: "slot_taken" };
      bookings = bookings.map((x) =>
        x.id === id ? { ...x, starts_at: new Date(s).toISOString(), ends_at: new Date(s + length).toISOString(), move_requested_to: null } : x,
      );
      return {};
    },
    async manageBooking(action, id, transfer, details, paid) {
      const b = bookings.find((x) => x.id === id);
      if (!b) return { code: "not_found" };
      if (action === "delete") {
        bookings = bookings.filter((x) => x.id !== id && x.first_booking_id !== id);
        notes = notes.filter((n) => n.booking_id !== id);
        return {};
      }
      if (action === "cancel_series") {
        bookings = bookings.map((x) =>
          x.series_id && x.series_id === b.series_id && x.status === "proposed" && x.starts_at >= b.starts_at
            ? { ...x, status: "cancelled" }
            : x,
        );
        return {};
      }
      const patch: Partial<Booking> =
        action === "mark_paid"
          ? b.status === "awaiting_payment" || b.status === "confirmed"
            ? {
                status: "paid",
                paid_at: paid ? `${paid.on}T12:00:00Z` : new Date().toISOString(),
                payment_method: paid?.method ?? (b.status === "awaiting_payment" ? "bonifico" : null),
              }
            : {}
        : action === "mark_unpaid" ? { status: "confirmed", paid_at: null, payment_method: null }
        : action === "decline" ? { status: "declined" }
        : action === "cancel" ? { status: "cancelled" }
        : action === "link_sent" ? { link_sent_at: new Date().toISOString() }
        : !transfer ? { status: "confirmed", payment_deadline: null, price_cents: null, bank_holder: null, bank_iban: null, bank_reason: null }
        : {
          status: "awaiting_payment",
          price_cents: details?.price_cents ?? payment.online_price_cents,
          bank_holder: details?.holder ?? null,
          bank_iban: details?.iban ?? null,
          bank_reason: details?.reason ?? null,
          payment_deadline: new Date(Date.now() + payment.payment_window_hours * 3_600_000).toISOString(),
        };
      bookings = bookings.map((x) => (x.id === id ? { ...x, ...patch } : x));
      return {};
    },
    async getPayment() {
      return { ...payment };
    },
    async savePayment(p) {
      payment = { ...p };
    },
    async previewAvailability() {
      const slots: string[] = [];
      for (let i = 2; i <= 9; i++) {
        const d = new Date(now + i * day);
        if (d.getDay() === 0 || d.getDay() === 6) continue;
        for (const h of [9, 10, 11, 15, 16, 17]) {
          if (i === 3 && h === 10) continue; // esempio: occupato nel calendario
          slots.push(new Date(new Date(d).setHours(h, 0, 0, 0)).toISOString());
        }
      }
      return { slots, calendar: "ok" };
    },
    async listBlocks() {
      return blocks
        .filter((b) => new Date(b.ends_at).getTime() > Date.now())
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
        .map((b) => ({ ...b }));
    },
    async addBlock(b) {
      blocks = [
        ...blocks,
        {
          id: `block-${Math.random().toString(36).slice(2)}`,
          starts_at: new Date(b.start_local).toISOString(),
          ends_at: new Date(b.end_local).toISOString(),
          all_day: b.all_day,
          label: b.label.trim() || null,
        },
      ];
    },
    async removeBlock(id) {
      blocks = blocks.filter((b) => b.id !== id);
    },
    async getSettings() {
      return {
        ...settings,
        hours: settings.hours.map((h) => ({ ...h })),
        closed_holidays: [...settings.closed_holidays],
      };
    },
    async saveSettings(s) {
      settings = { ...s, hours: s.hours.map((h) => ({ ...h })), closed_holidays: [...s.closed_holidays] };
    },
    async list() {
      return rows.map((r) => ({ ...r }));
    },
    async sendMail(target, mail) {
      await new Promise((r) => setTimeout(r, 600));
      const to = "id" in target ? rows.find((r) => r.id === target.id)?.email : undefined;
      if (to) mails = [...mails, demoMail(Math.max(...mails.map((m) => m.uid)) + 1, 0, { folder: "sent", to: [{ name: "", address: to }], ...mail })];
      return { saved: true };
    },
    async mailCounts() {
      return mailCounts();
    },
    async mailDelete(uid) {
      mails = mails.filter((m) => m.uid !== uid);
    },
    async mailEmptyTrash() {
      mails = mails.filter((m) => m.folder !== "trash");
    },
    async mailTidy() {
      const moved = mails.filter(isCopy).length;
      mails = mails.map((m) => (isCopy(m) ? { ...m, folder: "sent" } : m));
      return moved;
    },
    async mailList(folder, offset, query) {
      await new Promise((r) => setTimeout(r, 300));
      const q = query.toLowerCase();
      const hits = mails
        .filter((m) => m.folder === folder && (!q || JSON.stringify([m.from, m.to, m.subject]).toLowerCase().includes(q)))
        .sort((a, b) => b.date.localeCompare(a.date));
      return {
        total: hits.length,
        counts: mailCounts(),
        messages: hits.slice(offset, offset + 30).map((m) => ({ ...m, files: m.files.length })),
      };
    },
    async mailRead(_folder, uid) {
      await new Promise((r) => setTimeout(r, 300));
      const found = mails.find((m) => m.uid === uid);
      if (!found) throw new Error("message_gone");
      mails = mails.map((m) => (m.uid === uid ? { ...m, seen: true } : m));
      return { ...found };
    },
    async mailAttachment() {
      return new Blob(["Allegato di esempio"]);
    },
    async mailSeen(_folder, uid, seen) {
      mails = mails.map((m) => (m.uid === uid ? { ...m, seen } : m));
    },
    async mailMove(_folder, uid, to) {
      mails = mails.map((m) => (m.uid === uid ? { ...m, folder: to } : m));
    },
    async mailSend({ to, subject, text, files, reply }) {
      await new Promise((r) => setTimeout(r, 600));
      if (reply) mails = mails.map((m) => (m.uid === reply.uid ? { ...m, answered: true } : m));
      mails = [
        ...mails,
        {
          uid: Math.max(...mails.map((m) => m.uid)) + 1,
          folder: "sent",
          from: { name: "Dr.ssa Jerarda Damaris Ceglia", address: "info@jerardaceglia.it" },
          replyTo: [],
          to: to.map((address) => ({ name: "", address })),
          cc: [],
          subject,
          date: new Date().toISOString(),
          text,
          html: null,
          files: files.map((f, i) => ({ part: String(i + 2), type: f.type, name: f.name, size: f.data.length })),
          seen: true,
          answered: false,
        },
      ];
      return { saved: true };
    },
    async listAdmins() {
      return admins.map((a) => ({ ...a }));
    },
    async inviteAdmin(email) {
      if (admins.some((a) => a.you && a.email === email)) return { code: "already_you" };
      if (!admins.some((a) => a.email === email)) admins = [...admins, { id: crypto.randomUUID(), email, you: false, active: false }];
      return {};
    },
    async removeAdmin(id) {
      admins = admins.filter((a) => a.id !== id);
      return {};
    },
    async countNew() {
      return rows.filter((r) => r.status === "new").length;
    },
    async setStatus(id, status) {
      rows = rows.map((r) =>
        r.id === id ? { ...r, status, status_changed_at: new Date().toISOString() } : r,
      );
    },
    async remove(id) {
      rows = rows.filter((r) => r.id !== id);
    },
    async countExpired() {
      return rows.filter(expired).length;
    },
    async deleteExpired() {
      const before = rows.length;
      rows = rows.filter((r) => !expired(r));
      return before - rows.length;
    },
  };
}
