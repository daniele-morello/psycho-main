// Niente menu del tasto destro in nessun punto della pagina, né scorciatoie per il
// sorgente e per «Esamina» (Ctrl+U, F12, Ctrl+Maiusc+I/J/C/K/E, su Mac Cmd+Alt+...).
// È un deterrente, non una protezione: gli strumenti restano nel menu del browser e
// la pagina arriva comunque al visitatore. Nel codice non devono mai esserci segreti.
//
// Con il dito resta la pressione prolungata: serve a incollare e a copiare i numeri,
// e sul telefono non esiste «Esamina».
(function () {
  var touch = false;
  window.addEventListener("pointerdown", function (e) {
    touch = e.pointerType === "touch";
  }, true);
  window.addEventListener("contextmenu", function (e) {
    if (!touch) e.preventDefault();
  }, true);
  window.addEventListener("keydown", function (e) {
    var command = e.ctrlKey || e.metaKey;
    var source = command && e.code === "KeyU";
    var tools = command && (e.shiftKey || (e.metaKey && e.altKey)) && /^Key[IJCKE]$/.test(e.code);
    if (e.code === "F12" || source || tools) e.preventDefault();
  }, true);
})();
