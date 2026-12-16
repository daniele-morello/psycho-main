import { createClient, type User } from "npm:@supabase/supabase-js@2.57.4";
import { corsHeaders, json, readJson } from "../_shared/http.ts";
import { sendStudioMail } from "../_shared/studioMail.ts";

// Persone che possono entrare nell'area riservata.
//
// Accesso: solo un admin con il secondo fattore (is_admin). Ogni persona ha la sua
// password e la sua app di autenticazione: niente credenziali condivise.
//
//   list    email e stato di chi ha accesso
//   invite  dà l'accesso a un indirizzo e gli manda il link per scegliere la
//           password; ripetuto per chi ha già l'accesso, manda un link nuovo
//   remove  toglie l'accesso eliminando l'account (mai il proprio)
//
// Dopo "remove" una sessione già aperta può leggere fino alla scadenza del suo
// token (al massimo un'ora), poi non si rinnova più.

const METHODS = "POST";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REDIRECT = "https://jerardaceglia.it/admin.html";
const MAX_ADMINS = 5;

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request, METHODS) });
  if (request.method !== "POST") return json(request, METHODS, 405, { code: "invalid" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = request.headers.get("authorization") ?? "";
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return json(request, METHODS, 503, { code: "unavailable" });
  if (!authorization.startsWith("Bearer ")) return json(request, METHODS, 401, { code: "unauthorized" });

  const noSession = { persistSession: false, autoRefreshToken: false };
  const asCaller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: noSession,
  });
  const { data: isAdmin, error: adminError } = await asCaller.rpc("is_admin");
  if (adminError || isAdmin !== true) return json(request, METHODS, 403, { code: "forbidden" });
  const { data: caller } = await asCaller.auth.getUser(authorization.slice("Bearer ".length));
  if (!caller.user) return json(request, METHODS, 401, { code: "unauthorized" });

  const service = createClient(supabaseUrl, serviceRoleKey, { auth: noSession });
  const { data: listed, error: listError } = await service.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (listError) return json(request, METHODS, 503, { code: "unavailable" });
  const users = listed.users as User[];
  const admins = users.filter((u) => u.app_metadata?.role === "admin");
  // Chi è stato rimosso mentre era collegato non può più gestire gli accessi.
  if (!admins.some((u) => u.id === caller.user.id)) return json(request, METHODS, 403, { code: "forbidden" });

  const body = await readJson(request);

  if (body?.action === "list") {
    return json(request, METHODS, 200, {
      admins: admins.map((u) => ({
        id: u.id,
        email: u.email ?? "",
        you: u.id === caller.user.id,
        // Se l'elenco non riporta le app collegate vale l'ultimo ingresso.
        active: u.factors ? u.factors.some((f) => f.status === "verified") : !!u.last_sign_in_at,
      })),
    });
  }

  if (body?.action === "remove") {
    const id = typeof body.id === "string" && UUID.test(body.id) ? body.id : null;
    if (!id || id === caller.user.id || !admins.some((u) => u.id === id)) {
      return json(request, METHODS, 400, { code: "invalid" });
    }
    const { error } = await service.auth.admin.deleteUser(id);
    if (error) return json(request, METHODS, 503, { code: "unavailable" });
    return json(request, METHODS, 200, { ok: true });
  }

  if (body?.action === "invite") {
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!EMAIL.test(email) || email.length > 254) return json(request, METHODS, 400, { code: "invalid" });
    const existing = users.find((u) => u.email?.toLowerCase() === email);
    if (existing?.id === caller.user.id) return json(request, METHODS, 409, { code: "already_you" });
    if (!admins.some((u) => u.id === existing?.id) && admins.length >= MAX_ADMINS) {
      return json(request, METHODS, 409, { code: "too_many" });
    }

    const { data: link, error: linkError } = await service.auth.admin.generateLink({
      type: existing ? "recovery" : "invite",
      email,
      options: { redirectTo: REDIRECT },
    });
    if (linkError || !link.user || !link.properties?.action_link) {
      console.error(JSON.stringify({ event: "admin_link_failed", status: linkError?.status ?? null }));
      return json(request, METHODS, 503, { code: "unavailable" });
    }
    const { error: roleError } = await service.auth.admin.updateUserById(link.user.id, { app_metadata: { role: "admin" } });
    if (roleError) return json(request, METHODS, 503, { code: "unavailable" });

    const failure = await sendStudioMail({
      to: email,
      subject: "Accesso all'area riservata – Studio Dr.ssa Ceglia",
      heading: "Accesso all'area riservata",
      text: [
        "Ciao,",
        "hai ricevuto l'accesso all'area riservata dello studio della Dr.ssa Jerarda Damaris Ceglia.",
        "Con il pulsante qui sotto colleghi la tua app di autenticazione (ad esempio Google Authenticator) e scegli una password personale. Il link vale per poco tempo e si usa una volta sola: non inoltrarlo.",
        "Se non aspettavi questa email, ignorala e avvisa lo studio.",
      ].join("\n\n"),
      button: { label: "Attiva l'accesso", url: link.properties.action_link },
      copy: false, // il link dà accesso: non deve restare in un'altra casella
    });
    if (failure) return json(request, METHODS, 502, { code: failure });
    return json(request, METHODS, 200, { ok: true });
  }

  return json(request, METHODS, 400, { code: "invalid" });
});
