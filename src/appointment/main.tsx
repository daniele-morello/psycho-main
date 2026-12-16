import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { demoApi, liveApi } from "@/appointment/api";
import AppointmentPage, { type View } from "@/appointment/AppointmentPage";
import "@/admin/admin.css";

// Il link dell'email è appuntamento.html#modifica=CODICE oppure #annulla=CODICE.
const link = /^#(modifica|annulla)=([0-9a-f-]{36})$/i.exec(window.location.hash);
const demo = import.meta.env.DEV ? new URLSearchParams(window.location.search).get("demo") : null;
const view: View = link?.[1].toLowerCase() === "annulla" ? "cancel" : "move";
const api = demo !== null ? demoApi(demo) : link ? liveApi(link[2]) : null;

// Un altro link aperto nella stessa scheda cambia solo la parte dopo il cancelletto.
window.addEventListener("hashchange", () => window.location.reload());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppointmentPage api={api} first={view} />
  </StrictMode>,
);
