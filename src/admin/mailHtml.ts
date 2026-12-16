// Prepara un'email HTML ricevuta per mostrarla in un riquadro isolato (iframe
// sandbox senza script). Le immagini esterne restano bloccate finché non si
// chiede di vederle: servono spesso a sapere se e quando un'email è stata letta.

const POLICY = (images: boolean) =>
  `default-src 'none'; style-src 'unsafe-inline'; img-src data:${images ? " https:" : ""}; font-src data:`;

export const hasRemoteImages = (html: string) => /(?:src|background)\s*=\s*["']?\s*(?:https?:)?\/\/|url\(\s*["']?\s*(?:https?:)?\/\//i.test(html);

export function safeMailHtml(html: string, images: boolean): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,meta,base,link,iframe,frame,frameset,object,embed,title").forEach((e) => e.remove());
  doc.querySelectorAll("form").forEach((e) => e.replaceWith(...Array.from(e.childNodes)));
  doc.querySelectorAll("a[href],area[href]").forEach((a) => {
    const href = a.getAttribute("href") ?? "";
    if (/^(https?:|mailto:)/i.test(href.trim())) {
      a.setAttribute("target", "_blank");
      a.setAttribute("rel", "noopener noreferrer");
      a.setAttribute("title", href); // si vede dove porta prima di aprirlo
    } else a.removeAttribute("href");
  });
  const styles = Array.from(doc.head.querySelectorAll("style"), (s) => s.outerHTML).join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY(images)}"><meta name="referrer" content="no-referrer"><style>body{margin:0;font:15px/1.6 system-ui,sans-serif;color:#292524;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style>${styles}</head>${doc.body.outerHTML}</html>`;
}
