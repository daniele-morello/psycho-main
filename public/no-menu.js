// Niente menu del tasto destro né scorciatoia del sorgente (Ctrl+U, su Mac Cmd+Alt+U).
// È un deterrente, non una protezione: il browser riceve comunque la pagina, quindi
// nel codice non devono mai esserci segreti.
// Il menu resta nei campi di testo (incolla) e sui link (copia email e telefono).
document.addEventListener("contextmenu", function (e) {
  var el = e.target instanceof Element ? e.target : null;
  if (!el || !el.closest("a[href], input, textarea, select, [contenteditable]")) e.preventDefault();
});
document.addEventListener("keydown", function (e) {
  if ((e.ctrlKey || e.metaKey) && e.code === "KeyU") e.preventDefault();
});
