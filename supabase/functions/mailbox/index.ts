import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { corsHeaders, json, readJson } from "../_shared/http.ts";
import {
  deleteFromTrash,
  type Folder,
  folderCounts,
  FOLDERS,
  listMessages,
  moveMessage,
  readAttachment,
  readMessage,
  saveSentCopy,
  setSeen,
  threadOf,
  tidyCopies,
  withMailbox,
} from "../_shared/mailbox.ts";
import { sendFromStudio } from "../_shared/studioMail.ts";

// Casella info@jerardaceglia.it dall'area riservata (scheda «Posta»).
//
// Accesso: solo con il token di sessione di un admin che ha completato il secondo
// fattore (is_admin, controllato dal database).
//
// Azioni: unread, list, read, attachment, seen, move, delete, empty_trash, tidy, send.
// L'eliminazione definitiva vale solo per i messaggi già nel cestino.
//
// PRIVACY: nulla viene salvato su Supabase. I messaggi restano nella casella Aruba.

const METHODS = "POST";
const MAX_REQUEST = 8_000_000; // 5 MB di allegati, in base64
const MAX_FILES = 5_000_000;
const MAX_TEXT = 20_000;
const MAX_TO = 10;
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

const folderOf = (v: unknown): Folder | null => FOLDERS.find((f) => f === v) ?? null;
const uidOf = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);
const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

type File = { filename: string; content: string; encoding: "base64"; contentType: string };
// null = allegati non validi o troppo grandi.
function filesOf(v: unknown): File[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 10) return null;
  let size = 0;
  const files: File[] = [];
  for (const f of v as Record<string, unknown>[]) {
    const filename = line(f?.name, 150).replace(/[\\/]/g, "_");
    if (!filename || typeof f.data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(f.data)) return null;
    size += f.data.length * 0.75;
    const type = typeof f.type === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(f.type) ? f.type : "application/octet-stream";
    files.push({ filename, content: f.data, encoding: "base64", contentType: type });
  }
  return size > MAX_FILES ? null : files;
}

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
  if (!Deno.env.get("ARUBA_SMTP_PASSWORD")) return json(request, METHODS, 503, { code: "mail_not_configured" });

  const body = await readJson(request, MAX_REQUEST);
  const action = body?.action;
  const folder = folderOf(body?.folder);
  const uid = uidOf(body?.uid);
  const ok = (data: Record<string, unknown> = { ok: true }) => json(request, METHODS, 200, data);
  const invalid = () => json(request, METHODS, 400, { code: "invalid" });

  try {
    if (action === "unread") {
      const counts = await withMailbox((c, p) => folderCounts(c, p));
      return ok({ unseen: counts.inbox.unseen, counts });
    }
    if (action === "empty_trash") {
      await withMailbox((c, p) => deleteFromTrash(c, p, null));
      return ok();
    }
    if (action === "tidy") return ok({ moved: await withMailbox((c, p) => tidyCopies(c, p)) });

    if (action === "list" && folder) {
      const offset = typeof body?.offset === "number" && Number.isInteger(body.offset) && body.offset >= 0 ? body.offset : 0;
      const query = line(body?.query, 100);
      return ok(await withMailbox((c, p) => listMessages(c, p, folder, offset, query)));
    }

    if (action === "send") return await send();

    if (!folder || !uid) return invalid();
    if (action === "read") return ok(await withMailbox((c, p) => readMessage(c, p, folder, uid)));
    if (action === "seen") {
      await withMailbox((c, p) => setSeen(c, p, folder, uid, body?.seen === true));
      return ok();
    }
    if (action === "delete") {
      if (folder !== "trash") return invalid();
      await withMailbox((c, p) => deleteFromTrash(c, p, uid));
      return ok();
    }
    if (action === "move") {
      const to = folderOf(body?.to);
      if (!to || to === folder) return invalid();
      await withMailbox((c, p) => moveMessage(c, p, folder, uid, to));
      return ok();
    }
    if (action === "attachment") {
      const part = typeof body?.part === "string" && /^\d+(\.\d+){0,10}$/.test(body.part) ? body.part : null;
      if (!part) return invalid();
      const bytes = await withMailbox((c, p) => readAttachment(c, p, folder, uid, part));
      const headers = corsHeaders(request, METHODS);
      // Sempre come file da scaricare: il browser non lo apre né lo esegue.
      headers.set("Content-Type", "application/octet-stream");
      headers.set("Cache-Control", "no-store");
      return new Response(new Uint8Array(bytes), { status: 200, headers });
    }
    return invalid();
  } catch (e) {
    const { message, authenticationFailed, code } = e as { message?: string; authenticationFailed?: boolean; code?: string };
    if (message === "not_found") return json(request, METHODS, 404, { code: "message_gone" });
    if (message === "too_large" || message === "folder_missing") return json(request, METHODS, 400, { code: message });
    // Solo codici tecnici: il messaggio d'errore può contenere indirizzi.
    console.error(JSON.stringify({ event: "mailbox_failed", action: String(action), auth: !!authenticationFailed, code: code ?? "unknown" }));
    return json(request, METHODS, 502, { code: authenticationFailed ? "mail_auth" : "mailbox_unavailable" });
  }

  async function send(): Promise<Response> {
    const to = Array.isArray(body?.to) ? [...new Set(body.to.map((a) => (typeof a === "string" ? a.trim() : "")))] : [];
    const subject = line(body?.subject, 150);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    const files = filesOf(body?.files);
    if (!to.length || to.length > MAX_TO || to.some((a) => a.length > 254 || !EMAIL.test(a))) return invalid();
    if (!subject || !text || text.length > MAX_TEXT) return invalid();
    if (!files) return json(request, METHODS, 400, { code: "too_large" });
    const reply = folder && uid ? { folder, uid } : null;

    const thread = reply ? await withMailbox((c, p) => threadOf(c, p, reply.folder, reply.uid)) : {};
    const { code, raw } = await sendFromStudio({ to, subject, text, files, hidden: body?.hidden === true, ...thread });
    if (code || !raw) return json(request, METHODS, code === "mail_not_configured" ? 503 : 502, { code: code ?? "mail_uncertain" });

    return ok({ ok: true, saved: await saveSentCopy(raw, reply) });
  }
});
