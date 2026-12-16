// Chiamate della pagina «Il tuo appuntamento» (funzione patient-booking).

export type Appointment = {
  starts_at: string;
  mode: "online" | "in_presenza";
  status: string;
  hours: number; // fino a quante ore prima si può cambiare
  limit: string;
  can_change: boolean;
  requested_to?: string | null; // nuovo orario chiesto, ancora da confermare
};

export type AppointmentApi = {
  get(): Promise<Appointment>;
  slots(): Promise<string[]>;
  move(start: string): Promise<void>; // chiede il cambio: lo conferma la professionista
  cancel(): Promise<void>;
};

// In caso di errore lanciano un Error con il codice.
export function liveApi(token: string): AppointmentApi {
  const call = async <T>(action: string, extra: Record<string, unknown> = {}): Promise<T> => {
    // Eseguita in Irlanda, come il database.
    const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/patient-booking?forceFunctionRegion=eu-west-1`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ token, action, ...extra }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null);
    if (!response?.ok || !data) throw new Error(data?.code ?? "unavailable");
    return data as T;
  };
  return {
    get: () => call<Appointment>("get"),
    slots: () => call<{ slots: string[] }>("slots").then((r) => r.slots),
    move: (start) => call("move", { start }),
    cancel: () => call("cancel"),
  };
}

// Dati inventati, solo in sviluppo: ?demo, ?demo=tardi, ?demo=annullato, ?demo=occupato,
// ?demo=pagato, ?demo=bonifico, ?demo=chiesto, ?demo=errore.
export function demoApi(kind: string): AppointmentApi {
  const HOUR = 3_600_000;
  const at = (days: number, hour: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d.toISOString();
  };
  const starts = kind === "tardi" ? at(1, 10) : at(6, 10);
  let requested: string | null = kind === "chiesto" ? at(8, 16) : null;
  let status = kind === "annullato" ? "cancelled" : kind === "pagato" ? "paid" : kind === "bonifico" ? "awaiting_payment" : "confirmed";
  let taken = kind === "occupato";
  const wait = () => new Promise((r) => setTimeout(r, 400));
  return {
    async get() {
      await wait();
      if (kind === "errore") throw new Error("not_found");
      const limit = Date.parse(starts) - 48 * HOUR;
      const active = ["confirmed", "paid", "awaiting_payment"].includes(status);
      return { starts_at: starts, mode: "online", status, hours: 48, limit: new Date(limit).toISOString(), can_change: active && limit > Date.now(), requested_to: requested };
    },
    async slots() {
      await wait();
      const all: string[] = [];
      for (let d = 2; d < 40; d++) if (d % 7 < 5) for (const h of [9, 10, 11, 15, 16, 17]) all.push(at(d, h));
      return all;
    },
    async move(start) {
      await wait();
      if (taken) {
        taken = false;
        throw new Error("slot_taken");
      }
      requested = start;
    },
    async cancel() {
      await wait();
      status = "cancelled";
    },
  };
}
