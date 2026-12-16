// Lettura della casella dello studio su Aruba (IMAP), per la scheda «Posta»
// dell'area riservata.
//
// PRIVACY: i messaggi si leggono sul momento e restano nella casella. Qui non si
// salva nulla nel database e nei log finiscono solo codici tecnici.
//
// Segreto usato: ARUBA_SMTP_PASSWORD, la stessa password della casella.

import { ImapFlow } from "npm:imapflow@2.15.0";
import { Buffer } from "node:buffer";
import { THERAPIST_EMAIL } from "./email.ts";

export const FOLDERS = ["inbox", "sent", "junk", "trash"] as const;
export type Folder = (typeof FOLDERS)[number];
type Address = { name: string; address: string };
type Paths = Record<Folder, string | null>;

const PAGE = 30;
const MAX_TEXT = 500_000; // byte di testo scaricati per messaggio
export const MAX_ATTACHMENT = 10_000_000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export async function withMailbox<T>(
  run: (client: Any, paths: Paths) => Promise<T>,
  options: Record<string, unknown> = {},
): Promise<T> {
  const client: Any = new ImapFlow({
    host: "imaps.aruba.it",
    port: 993,
    secure: true,
    auth: { user: THERAPIST_EMAIL, pass: Deno.env.get("ARUBA_SMTP_PASSWORD") ?? "" },
    logger: false,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
    ...options,
  } as Any);
  // Un collegamento caduto fuori da una richiesta non deve fermare la funzione.
  client.on("error", () => undefined);
  await client.connect();
  try {
    return await run(client, folderPaths(await client.list()));
  } finally {
    await client.logout().catch(() => client.close());
  }
}

// Aruba segna le cartelle speciali; se non lo fa si riconoscono dal nome.
function folderPaths(list: Any[]): Paths {
  const find = (use: string, name: RegExp) =>
    (list.find((f) => f.specialUse === use) ?? list.find((f) => name.test(f.name)))?.path ?? null;
  return {
    inbox: "INBOX",
    sent: find("\\Sent", /^(sent|sent items|sent messages|inviat[ai]|posta inviata)$/i),
    junk: find("\\Junk", /^(junk|spam|posta indesiderata)$/i),
    trash: find("\\Trash", /^(trash|deleted|deleted items|cestino)$/i),
  };
}

const people = (list: Any[] | undefined): Address[] =>
  (list ?? []).filter((a) => a.address).map((a) => ({ name: a.name ?? "", address: a.address }));

type Part = { part: string; type: string; name: string; size: number };
type Parts = { text: Part | null; html: Part | null; files: Part[] };

// Testo e allegati di un messaggio, dalla sua struttura (senza scaricarlo).
function partsOf(root: Any): Parts {
  const found: Parts = { text: null, html: null, files: [] };
  const visit = (node: Any) => {
    if (!node) return;
    const type = String(node.type ?? "").toLowerCase();
    // Un'email allegata è un allegato: non si entra nel suo contenuto.
    if (node.childNodes?.length && type !== "message/rfc822") {
      for (const child of node.childNodes) visit(child);
      return;
    }
    const name = node.dispositionParameters?.filename ?? node.parameters?.name ?? "";
    const entry = { part: node.part ?? "1", type, name, size: Number(node.size ?? 0) };
    const attached = node.disposition === "attachment" || !!name;
    if (!attached && type === "text/plain" && !found.text) found.text = entry;
    else if (!attached && type === "text/html" && !found.html) found.html = entry;
    else if (!type.startsWith("multipart/")) found.files.push({ ...entry, name: name || (type === "message/rfc822" ? "email.eml" : "allegato") });
  };
  visit(root);
  return found;
}

async function download(client: Any, uid: number, part: string, maxBytes: number): Promise<Buffer> {
  const { content } = await client.download(String(uid), part, { uid: true, maxBytes });
  if (!content) throw new Error("not_found");
  const chunks: Uint8Array[] = [];
  for await (const chunk of content) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function inFolder<T>(client: Any, paths: Paths, folder: Folder, run: () => Promise<T>): Promise<T> {
  const path = paths[folder];
  if (!path) throw new Error("folder_missing");
  const lock = await client.getMailboxLock(path);
  try {
    return await run();
  } finally {
    lock.release();
  }
}

export async function unreadCount(client: Any): Promise<number> {
  return (await client.status("INBOX", { unseen: true })).unseen ?? 0;
}

export async function listMessages(client: Any, paths: Paths, folder: Folder, offset: number, query: string) {
  if (!paths[folder]) return { total: 0, unseen: 0, messages: [] };
  const unseen = await unreadCount(client);
  return inFolder(client, paths, folder, async () => {
    let total = client.mailbox.exists as number;
    let range: string;
    let uid = false;
    if (query) {
      const hits = ((await client.search({ or: [{ from: query }, { to: query }, { subject: query }] }, { uid: true })) || []) as number[];
      const page = hits.sort((a, b) => b - a).slice(offset, offset + PAGE);
      total = hits.length;
      range = page.join(",");
      uid = true;
    } else {
      const last = total - offset;
      range = last > 0 ? `${Math.max(1, last - PAGE + 1)}:${last}` : "";
    }
    if (!range) return { total, unseen, messages: [] };
    const messages = [];
    const fields = { uid: true, flags: true, envelope: true, bodyStructure: true, internalDate: true };
    for await (const m of client.fetch(range, fields, { uid })) {
      messages.push({
        uid: m.uid as number,
        from: people(m.envelope?.from)[0] ?? null,
        to: people(m.envelope?.to),
        subject: m.envelope?.subject ?? "",
        date: new Date(m.internalDate ?? m.envelope?.date ?? 0).toISOString(),
        seen: m.flags.has("\\Seen"),
        answered: m.flags.has("\\Answered"),
        files: partsOf(m.bodyStructure).files.length,
      });
    }
    return { total, unseen, messages: messages.sort((a, b) => b.uid - a.uid) };
  });
}

export function readMessage(client: Any, paths: Paths, folder: Folder, uid: number) {
  return inFolder(client, paths, folder, async () => {
    const m = await client.fetchOne(String(uid), { uid: true, envelope: true, bodyStructure: true, internalDate: true }, { uid: true });
    if (!m) throw new Error("not_found");
    const { text, html, files } = partsOf(m.bodyStructure);
    const body = async (p: Part | null) => (p ? (await download(client, uid, p.part, MAX_TEXT)).toString("utf8") : null);
    const result = {
      uid,
      from: people(m.envelope?.from)[0] ?? null,
      replyTo: people(m.envelope?.replyTo),
      to: people(m.envelope?.to),
      cc: people(m.envelope?.cc),
      subject: m.envelope?.subject ?? "",
      date: new Date(m.internalDate ?? m.envelope?.date ?? 0).toISOString(),
      text: await body(text),
      html: await body(html),
      files,
    };
    await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
    return result;
  });
}

export function readAttachment(client: Any, paths: Paths, folder: Folder, uid: number, part: string) {
  return inFolder(client, paths, folder, async () => {
    const m = await client.fetchOne(String(uid), { uid: true, bodyStructure: true }, { uid: true });
    const file = m && partsOf(m.bodyStructure).files.find((f) => f.part === part);
    if (!file) throw new Error("not_found");
    if (file.size > MAX_ATTACHMENT * 1.4) throw new Error("too_large"); // size è in base64
    return download(client, uid, part, MAX_ATTACHMENT * 1.4);
  });
}

export function setSeen(client: Any, paths: Paths, folder: Folder, uid: number, seen: boolean) {
  return inFolder(client, paths, folder, () =>
    seen
      ? client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true })
      : client.messageFlagsRemove(String(uid), ["\\Seen"], { uid: true }));
}

export function moveMessage(client: Any, paths: Paths, folder: Folder, uid: number, to: Folder) {
  const target = paths[to];
  if (!target) throw new Error("folder_missing");
  return inFolder(client, paths, folder, async () => {
    if (!(await client.messageMove(String(uid), target, { uid: true }))) throw new Error("not_found");
  });
}

// Riferimenti per tenere la risposta nella stessa conversazione.
export function threadOf(client: Any, paths: Paths, folder: Folder, uid: number) {
  return inFolder(client, paths, folder, async () => {
    const m = await client.fetchOne(String(uid), { uid: true, envelope: true, headers: ["references"] }, { uid: true });
    if (!m) throw new Error("not_found");
    const id = m.envelope?.messageId as string | undefined;
    const earlier = (m.headers?.toString("utf8") ?? "").match(/<[^<>\s]+>/g) ?? [];
    return id ? { inReplyTo: id, references: [...earlier.slice(-20), id] } : {};
  });
}

// Dopo l'invio: copia tra le inviate e segno di risposta sul messaggio.
export async function storeSent(client: Any, paths: Paths, raw: Uint8Array, reply: { folder: Folder; uid: number } | null) {
  if (reply) {
    await inFolder(client, paths, reply.folder, () => client.messageFlagsAdd(String(reply.uid), ["\\Answered"], { uid: true }))
      .catch(() => undefined);
  }
  if (!paths.sent) throw new Error("folder_missing");
  await client.append(paths.sent, Buffer.from(raw), ["\\Seen"]);
}
