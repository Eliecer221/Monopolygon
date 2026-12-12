/* Tema claro/oscuro compartido por todas las páginas. */
(function () {
  var KEY = "monopolygon.tema";
  var root = document.documentElement;

  function guardado() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function preferido() {
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "oscuro" : "claro";
  }
  function actual() { return root.dataset.theme === "oscuro" ? "oscuro" : "claro"; }

  function aplicar(tema, persistir) {
    var t = tema === "oscuro" ? "oscuro" : "claro";
    root.dataset.theme = t;
    root.style.colorScheme = t === "oscuro" ? "dark" : "light";
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", t === "oscuro" ? "#14100d" : "#fbf6ef");
    var btn = document.getElementById("tema-btn");
    if (btn) {
      var destino = t === "oscuro" ? "claro" : "oscuro";
      var icon = btn.querySelector(".tema-icon");
      var label = btn.querySelector(".tema-label");
      if (icon) icon.textContent = destino === "oscuro" ? "🌙" : "☀️";
      if (label) label.textContent = destino === "oscuro" ? "Oscuro" : "Claro";
      btn.setAttribute("aria-label", "Cambiar a modo " + destino);
      btn.setAttribute("title", "Cambiar a modo " + destino);
      btn.setAttribute("aria-pressed", String(t === "oscuro"));
    }
    if (persistir) { try { localStorage.setItem(KEY, t); } catch (e) {} }
  }

  function alternar() { aplicar(actual() === "oscuro" ? "claro" : "oscuro", true); }

  function crearBoton() {
    if (document.getElementById("tema-btn")) return;
    // Dentro de la app (iframe) el botón vive en la barra superior de index.html.
    if (window.self !== window.top) return;
    var btn = document.createElement("button");
    btn.id = "tema-btn";
    btn.type = "button";
    btn.className = "tema-btn";
    btn.innerHTML = '<span class="tema-icon" aria-hidden="true">🌙</span><span class="tema-label">Oscuro</span>';
    btn.addEventListener("click", alternar);

    var host = document.getElementById("appbar") ||
      document.querySelector(".topbar-actions") ||
      document.querySelector(".top") ||
      document.querySelector("header") ||
      document.body;
    if (host === document.body) btn.classList.add("tema-btn-fijo");
    host.appendChild(btn);
    aplicar(actual(), false);
  }

  aplicar(guardado() || preferido(), false);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", crearBoton);
  } else {
    crearBoton();
  }
  window.addEventListener("storage", function (e) {
    if (e.key === KEY) aplicar(e.newValue || preferido(), false);
  });
  if (window.matchMedia) {
    var mq = window.matchMedia("(prefers-color-scheme: dark)");
    if (mq.addEventListener) {
      mq.addEventListener("change", function () {
        if (!guardado()) aplicar(preferido(), false);
      });
    }
  }
})();
