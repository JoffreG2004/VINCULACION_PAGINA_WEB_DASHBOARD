/* ==========================================================================
   Análisis de Datos - lógica del cliente
   Seguridad: todo lo que llega del servidor se inserta con textContent /
   createElement (NUNCA innerHTML). El servidor ya descartó nombres e
   identificaciones: aquí ni siquiera existen.
   ========================================================================== */
(() => {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const SVG_NS = "http://www.w3.org/2000/svg";
  const CSRF = document.querySelector('meta[name="csrf-token"]').content;
  const MAX_MB = Number(document.querySelector('meta[name="max-mb"]').content) || 5;
  const FONT = "Inter, Segoe UI, system-ui, Arial, sans-serif";

  // Paleta categórica en orden fijo (validada para daltonismo); "Otros" en gris.
  // Paleta verde de la plantilla (oscuro, medio, claro...); "Otros" en gris azulado.
  // Cada sector lleva su etiqueta y valor en la leyenda.
  const CAT = ["#2e7d6f", "#70af9a", "#a8d4b9", "#1b5248", "#d2eadf", "#4f9a87", "#8fc4ab", "#3b6f66"];
  const OTHER = "#9fb3be";
  const SEQ = ["#d6ece2", "#bfe0d0", "#a8d4b9", "#8cc3a8", "#70af9a", "#56998a", "#3f8c7c", "#2e7d6f", "#23675b", "#1b5248"];
  const BAR = "#a8d4b9", BAR_MAX = "#2e7d6f", INK = "#1b2b27", MUTED = "#667772", GRID = "#e6eeeb";

  // Colores por análisis en la comparación (verde de la marca + tonos distinguibles)
  const SERIES = ["#2e7d6f", "#e8a13c", "#3f66c9", "#d65f8c", "#8a5a10", "#9b86e0"];

  // Cada pestaña de análisis tiene su propio estado; todo vive solo en memoria.
  const newState = () => ({
    data: null, file: "", step: 1, rev: 0,
    cols: new Map(),          // key -> {key,name,type,view,sheet,sheetIdx,order}
    selected: [],             // keys
    checkL: new Set(), checkR: new Set(),
    collapsed: new Set(),
    view: 0,
    search: "", tableOpen: false,
    busy: null,               // carga en curso: {ctrl, demo}
  });
  const tabs = [];            // {id, type: "analysis"|"compare", name, named, scroll, state|cmp}
  let active = null;          // pestaña visible
  let state = newState();     // estado de la pestaña de análisis visible
  let seq = 0;                // ids únicos de pestañas, cargas y variables

  /* ---------------- utilidades DOM ---------------- */
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };
  const svg = (tag, attrs = {}) => {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };
  const svgText = (txt, attrs) => { const t = svg("text", attrs); t.textContent = txt; return t; };
  const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };
  const fmt = (n, d = 0) => (n === null || n === undefined || Number.isNaN(Number(n))) ? "—" :
    Number(n).toLocaleString("es-EC", { maximumFractionDigits: d });
  const pct = (a, b) => (b ? (100 * a) / b : 0);
  const plural = (n, s, p) => `${fmt(n)} ${n === 1 ? s : p}`;
  // "Edad" -> "edad", pero siglas como "IMC" o "T.A" se respetan
  const lower1 = (s) => {
    const first = s.split(" ")[0];
    if (first.length > 1 && first === first.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(first)) return s;
    return s.charAt(0).toLowerCase() + s.slice(1);
  };

  const ICONS = {
    num: "M4 20V10m6 10V4m6 16v-7m4 7H2",
    cat: "M12 3a9 9 0 1 0 9 9h-9z M14 2.5A8 8 0 0 1 21.5 10H14z",
    date: "M3 17l5-6 4 4 8-9 M3 21h18",
    analysis: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5",
    compare: "M5 20V9h4v11 M15 20V4h4v16 M2 20h20",
    edit: "M4 20h4L19 9l-4-4L4 16z",
    close: "M6 6l12 12 M18 6L6 18",
  };
  const icon = (kind) => {
    const s = svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
    ICONS[kind].split(" M").forEach((d, i) => s.appendChild(svg("path", { d: (i ? "M" : "") + d })));
    return s;
  };

  /* ---------------- tooltip / toast ---------------- */
  const tip = $("#tooltip");
  const bindTip = (node, title, line) => {
    node.addEventListener("mousemove", (e) => {
      clear(tip); tip.appendChild(el("b", null, title)); tip.appendChild(document.createTextNode(line));
      tip.style.left = e.clientX + "px"; tip.style.top = e.clientY + "px"; tip.hidden = false;
    });
    node.addEventListener("mouseleave", () => { tip.hidden = true; });
  };
  let toastT;
  function toast(msg, err = false) {
    const t = $("#toast");
    t.textContent = msg; t.className = "toast" + (err ? " error" : ""); t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 5000);
  }

  /* ---------------- navegación entre pasos ---------------- */
  function go(step) {
    state.step = step;
    showStep();
    renderTabs();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function showStep() {
    const cmp = active.type === "compare" ? active.cmp : null;
    const step = cmp ? 0 : state.step;
    document.body.dataset.step = cmp ? "compare" : String(step);
    [1, 2, 3, 4].forEach((s) => { $("#step" + s).hidden = s !== step; });
    $("#cmpSetup").hidden = !cmp || cmp.step !== "setup";
    $("#cmpResult").hidden = !cmp || cmp.step !== "result";
    $("#sideCompare").hidden = !cmp;
    $$("#stepList li").forEach((li) => {
      const s = Number(li.dataset.s);
      li.classList.toggle("current", s === step);
      li.classList.toggle("done", s < step);
    });
    const dash = step === 4;
    $("#sideSteps").hidden = dash || !!cmp;
    $("#sideViews").hidden = !dash;
    $("#privacyCard").hidden = dash;
    $("#fileCard").hidden = !dash;
    $("#newFileBtn").hidden = !dash;
    $("#sidebar").classList.remove("open");
    $("#menuBtn").setAttribute("aria-expanded", "false");
  }
  $$("[data-back]").forEach((b) => b.addEventListener("click", () => go(Number(b.dataset.back))));
  $("#newFileBtn").addEventListener("click", () => go(1));

  /* ---------------- PASO 1: carga ---------------- */
  const input = $("#fileInput");
  $$("[data-pick]").forEach((b) => b.addEventListener("click", () => input.click()));
  input.addEventListener("change", () => { if (input.files[0]) upload(input.files[0]); input.value = ""; });
  const zone = $("#uploadZone");
  ["dragenter", "dragover"].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add("drag"); }));
  ["dragleave", "drop"].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove("drag"); }));
  zone.addEventListener("drop", (e) => { const f = e.dataTransfer.files[0]; if (f) upload(f); });
  ["dragover", "drop"].forEach((ev) => window.addEventListener(ev, (e) => e.preventDefault()));
  $("#demoBtn").addEventListener("click", () => send("/api/demo", null, "Datos_demostracion.xlsx"));

  function upload(file) {
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    if (!["xlsx", "csv"].includes(ext)) return toast("Formato no permitido. Usa un archivo .xlsx o .csv.", true);
    if (file.size > MAX_MB * 1024 * 1024) return toast(`El archivo supera el límite de ${MAX_MB} MB.`, true);
    if (!file.size) return toast("El archivo está vacío.", true);
    const fd = new FormData();
    fd.append("archivo", file, file.name);
    send("/api/upload", fd, file.name);
  }

  // Refleja en la pantalla si la pestaña visible tiene una carga en curso
  function syncUpload() {
    const b = state.busy;
    $("#uploadHint").textContent = !b ? "o arrastra y suelta tu archivo .xlsx aquí"
      : b.demo ? "Generando datos ficticios…" : "Analizando y protegiendo los datos…";
    $("#progress").hidden = !b;
    $$("#step1 button").forEach((n) => { n.disabled = !!b; });
  }

  async function send(url, body, label) {
    const tab = active, st = state;   // la respuesta pertenece a esta pestaña aunque se cambie a otra
    if (st.busy) return;
    const ctrl = new AbortController();
    st.busy = { ctrl, demo: !body };
    syncUpload(); renderTabs();
    try {
      const res = await fetch(url, {
        method: "POST", body, credentials: "same-origin", cache: "no-store", signal: ctrl.signal,
        headers: { "X-CSRF-Token": CSRF, "X-Requested-With": "fetch" },
      });
      let data = null;
      try { data = await res.json(); } catch { /* no JSON */ }
      if (!tabs.includes(tab)) return;   // la pestaña se cerró: se descarta el resultado
      if (!res.ok || !data || !data.ok) throw new Error((data && data.error) || "No se pudo procesar el archivo.");
      loadData(tab, data, label);
      if (tab === active) { renderFile(); go(2); } else { st.step = 2; tab.scroll = 0; }
      const h = data.totals.hidden;
      toast((tab === active ? "" : `${tab.name}: `) +
        (h ? `Se ocultaron ${plural(h, "columna con datos personales", "columnas con datos personales")}.` : "Archivo cargado."));
    } catch (err) {
      if (tabs.includes(tab)) toast((tab === active ? "" : `${tab.name}: `) + String(err.message || err).slice(0, 200), true);
    } finally {
      st.busy = null;
      if (tab === active) syncUpload();
      renderTabs();
    }
  }

  function loadData(tab, data, label) {
    const st = tab.state;
    st.data = data;
    st.file = label;
    st.rev = ++seq;
    st.cols.clear();
    st.selected = []; st.checkL.clear(); st.checkR.clear(); st.collapsed.clear();
    st.search = "";
    let order = 0;
    data.sheets.forEach((sh, si) => sh.columns.forEach((c) => {
      st.cols.set(c.key, { ...c, sheet: sh.name, sheetIdx: si, rows: sh.rows, order: order++ });
    }));
    if (!tab.named) tab.name = uniqueName(label.replace(/\.(xlsx|csv)$/i, "").replace(/_/g, " "), tab);
  }

  function renderFile() {
    $("#searchInput").value = state.search;
    $("#pickFile").textContent = state.file;
    const t = state.data.totals, meta = $("#pickMeta");
    clear(meta);
    meta.append(
      document.createTextNode(`${plural(t.sheets, "hoja detectada", "hojas detectadas")} · ${plural(t.available, "columna disponible", "columnas disponibles")}`),
    );
    if (t.hidden) {
      meta.append(document.createTextNode(" · "));
      meta.append(el("b", null, `${plural(t.hidden, "dato personal oculto", "datos personales ocultos")}`));
    }
    renderPicker();
  }

  /* ---------------- PASO 2: selector de columnas ---------------- */
  const search = $("#searchInput");
  search.addEventListener("input", () => { state.search = search.value; renderPicker(); });

  function matches(c) {
    const q = search.value.trim().toLowerCase();
    return !q || c.name.toLowerCase().includes(q) || c.sheet.toLowerCase().includes(q);
  }
  const available = () => [...state.cols.values()].filter((c) => !state.selected.includes(c.key));
  const selectedCols = (st = state) => st.selected.map((k) => st.cols.get(k)).sort((a, b) => a.order - b.order);

  function renderList(container, cols, checks, side) {
    clear(container);
    if (!cols.length) {
      container.appendChild(el("p", "empty-list", side === "L"
        ? (search.value ? "Sin resultados para la búsqueda." : "Todas las columnas fueron seleccionadas.")
        : "Aún no hay columnas seleccionadas. Márcalas a la izquierda y usa la flecha."));
      return;
    }
    const groups = new Map();
    cols.forEach((c) => { if (!groups.has(c.sheetIdx)) groups.set(c.sheetIdx, []); groups.get(c.sheetIdx).push(c); });
    groups.forEach((list, si) => {
      const gid = side + si;
      const open = !state.collapsed.has(gid);
      const head = el("div", "group-h");
      const toggle = el("button", "group-toggle");
      toggle.type = "button";
      toggle.setAttribute("aria-expanded", String(open));
      const chev = svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
      chev.appendChild(svg("path", { d: "m6 9 6 6 6-6" }));
      toggle.append(chev, el("span", "gname", list[0].sheet), el("span", "gcount", list.length));
      toggle.addEventListener("click", () => { open ? state.collapsed.add(gid) : state.collapsed.delete(gid); renderPicker(); });

      // Seleccionar / deseleccionar todo en esta hoja
      const allMarked = list.every((c) => checks.has(c.key));
      const selAll = el("button", "group-all", allMarked ? "Deseleccionar todo" : "Seleccionar todo");
      selAll.type = "button";
      selAll.setAttribute("aria-label", `${allMarked ? "Deseleccionar" : "Seleccionar"} todas las columnas de ${list[0].sheet}`);
      selAll.addEventListener("click", () => {
        list.forEach((c) => (allMarked ? checks.delete(c.key) : checks.add(c.key)));
        state.collapsed.delete(gid);
        renderPicker();
      });
      head.append(toggle, selAll);
      if (side === "L") {
        // Precargar todo: pasa todas las columnas de esta hoja a la selección
        const pre = el("button", "group-all group-pre", "Precargar todo");
        pre.type = "button";
        pre.title = `Añadir todas las columnas de ${list[0].sheet} a la selección`;
        pre.addEventListener("click", () => {
          move(list.map((c) => c.key), true);
          toast(`Se añadieron ${plural(list.length, "columna", "columnas")} de ${list[0].sheet}.`);
        });
        head.appendChild(pre);
      }
      container.appendChild(head);
      if (!open) return;
      list.forEach((c) => {
        const row = el("label", "item" + (checks.has(c.key) ? " checked" : ""));
        const cb = el("input"); cb.type = "checkbox"; cb.checked = checks.has(c.key);
        cb.addEventListener("change", () => { cb.checked ? checks.add(c.key) : checks.delete(c.key); renderPicker(); });
        row.append(cb, el("span", "iname", c.name), el("span", "type-tag", c.type));
        row.title = c.name;
        row.addEventListener("dblclick", (e) => { e.preventDefault(); side === "L" ? move([c.key], true) : move([c.key], false); });
        container.appendChild(row);
      });
    });
  }

  function renderPicker() {
    const avail = available().filter(matches).sort((a, b) => a.order - b.order);
    const sel = selectedCols();
    // limpia marcas de columnas que ya no están visibles en su lado
    [...state.checkL].forEach((k) => { if (!avail.some((c) => c.key === k)) state.checkL.delete(k); });
    [...state.checkR].forEach((k) => { if (!state.selected.includes(k)) state.checkR.delete(k); });

    renderList($("#availList"), avail, state.checkL, "L");
    renderList($("#selList"), sel, state.checkR, "R");
    $("#availCount").textContent = `${plural(available().length, "disponible", "disponibles")}`;
    $("#selCount").textContent = plural(sel.length, "columna", "columnas");
    $("#availFoot").textContent = state.checkL.size
      ? `${plural(state.checkL.size, "columna marcada", "columnas marcadas")} para añadir`
      : "Marca columnas o haz doble clic para añadirlas.";
    $("#selFoot").textContent = state.checkR.size
      ? `${plural(state.checkR.size, "columna marcada", "columnas marcadas")} para quitar`
      : "Se conservará el orden de las columnas.";
    $("#addAll").disabled = !avail.length;
    $("#addSel").disabled = !state.checkL.size;
    $("#remAll").disabled = !sel.length;
    $("#remSel").disabled = !state.checkR.size;
    $("#toStep3").disabled = !sel.length;
  }

  function move(keys, add) {
    if (add) keys.forEach((k) => { if (!state.selected.includes(k)) state.selected.push(k); state.checkL.delete(k); });
    else { state.selected = state.selected.filter((k) => !keys.includes(k)); keys.forEach((k) => state.checkR.delete(k)); }
    renderPicker();
  }
  $("#addAll").addEventListener("click", () => move(available().filter(matches).map((c) => c.key), true));
  $("#addSel").addEventListener("click", () => move([...state.checkL], true));
  $("#remAll").addEventListener("click", () => move([...state.selected], false));
  $("#remSel").addEventListener("click", () => move([...state.checkR], false));
  $("#toStep3").addEventListener("click", () => { renderConfirm(); go(3); });

  /* ---------------- PASO 3: confirmar ---------------- */
  function viewTitle(c) {
    if (c.view.kind === "num") return `Distribución por ${lower1(c.name)}`;
    if (c.view.kind === "date") return `Tendencia ${c.view.granularity} · ${c.name}`;
    return `Distribución de ${lower1(c.name)}`;
  }
  const kindLabel = { num: "Rangos de valores", cat: "Frecuencia por categoría", date: "Evolución en el tiempo" };

  function kpiCard(label, value, foot) {
    const k = el("article", "card kpi");
    k.append(el("p", "kpi-label", label), el("p", "kpi-value", value), el("p", "kpi-foot", foot));
    k.title = `${label}: ${value}`;
    return k;
  }

  function renderConfirm() {
    const sel = selectedCols(), t = state.data.totals;
    const sheets = new Set(sel.map((c) => c.sheet));
    const box = $("#confirmKpis"); clear(box);
    box.append(
      kpiCard("Registros", fmt(Math.max(...sel.map((c) => c.rows))), "Filas con datos"),
      kpiCard("Columnas seleccionadas", fmt(sel.length), `de ${fmt(t.available)} disponibles`),
      kpiCard("Hojas", fmt(sheets.size), [...sheets].join(" · ")),
      kpiCard("Datos personales", fmt(t.hidden), "Ocultos automáticamente"),
    );
    const list = $("#confirmList"); clear(list);
    sel.forEach((c, i) => {
      const li = el("li");
      const ic = el("span", "ic"); ic.appendChild(icon(c.view.kind));
      const tx = el("span", "tx");
      tx.append(el("b", null, viewTitle(c)), el("span", null, `${c.sheet} · ${kindLabel[c.view.kind]}`));
      li.append(ic, tx, el("span", "n", String(i + 1).padStart(2, "0")));
      list.appendChild(li);
    });
    $("#viewsCount").textContent = plural(sel.length, "vista", "vistas");
    $("#hiddenTitle").textContent = t.hidden
      ? `${plural(t.hidden, "columna con datos personales fue excluida", "columnas con datos personales fueron excluidas")} y no se analizarán.`
      : "No se detectaron columnas con datos personales.";
  }
  $("#toStep4").addEventListener("click", () => { buildViews(); state.view = 0; go(4); renderView(); });

  /* ---------------- PASO 4: dashboard ---------------- */
  function buildViews() {
    const nav = $("#viewList"); clear(nav);
    const sel = selectedCols();
    sel.forEach((c, i) => {
      const b = el("button", "view-item");
      b.type = "button";
      b.style.animationDelay = `${i * 40}ms`;
      const tx = el("span");
      tx.append(el("small", null, `Opción ${i + 1}`), el("span", "t", viewTitle(c)));
      b.append(icon(c.view.kind), tx);
      b.title = viewTitle(c);
      b.addEventListener("click", () => { state.view = i; renderView(); $("#sidebar").classList.remove("open"); window.scrollTo({ top: 0, behavior: "smooth" }); });
      nav.appendChild(b);
    });
    const sheets = [...new Set(sel.map((c) => c.sheet))];
    $("#fileCardName").textContent = state.file;
    $("#fileCardName").title = state.file;
    $("#fileCardMeta").textContent = `${fmt(Math.max(...sel.map((c) => c.rows)))} registros · ${plural(sel.length, "columna", "columnas")}`;
    $("#footSource").textContent = `Fuente: ${state.file} · ${sheets.join(" y ")}`;
    $("#footNote").textContent = state.data.source === "demo" ? "Vista de ejemplo · Datos ficticios" : "Solo datos agregados · Nombres e identificaciones excluidos";
  }

  const realItems = (v) => v.items.filter((i) => !i.other);
  const topItem = (v) => realItems(v).reduce((a, b) => (b.count > a.count ? b : a), realItems(v)[0] || v.items[0]);

  function renderView() {
    const sel = selectedCols();
    const c = sel[state.view];
    if (!c) return;
    $$("#viewList .view-item").forEach((b, i) => b.classList.toggle("active", i === state.view));
    const v = c.view, top = topItem(v), unit = v.unit ? ` ${v.unit}` : "";
    $("#viewTitle").textContent = viewTitle(c);
    $("#viewSub").textContent = `Una visión clara de los ${fmt(v.total)} registros analizados.`;

    // KPIs
    const k = $("#viewKpis"); clear(k);
    const topFoot = `${plural(top.count, "registro", "registros")} · ${fmt(pct(top.count, v.total))} %`;
    k.append(kpiCard("Registros analizados", fmt(v.total), v.total < c.rows ? `De ${fmt(c.rows)} filas (resto vacías)` : "Total de la hoja"));
    if (v.kind === "num") {
      k.append(
        kpiCard(`${c.name} media`, `${fmt(v.stats.mean, 1)}${unit}`, `Mediana ${fmt(v.stats.median, 1)}${unit}`),
        kpiCard("Grupo predominante", `${top.label}${unit}`, topFoot),
        kpiCard("Grupos", fmt(v.items.length), `Rango ${fmt(v.stats.min, 1)} – ${fmt(v.stats.max, 1)}${unit}`),
      );
    } else if (v.kind === "date") {
      k.append(
        kpiCard("Periodo", v.granularity === "mensual" ? plural(v.items.length, "mes", "meses") : plural(v.items.length, "año", "años"),
          `${v.items[0].label} – ${v.items[v.items.length - 1].label}`),
        kpiCard(v.granularity === "mensual" ? "Mes con más registros" : "Año con más registros", top.label, topFoot),
        kpiCard(v.granularity === "mensual" ? "Promedio por mes" : "Promedio por año", fmt(v.total / v.items.length, 1), "Registros por periodo"),
      );
    } else {
      const real = realItems(v);
      const low = real.reduce((a, b) => (b.count < a.count ? b : a), real[0]);
      k.append(
        kpiCard("Más frecuente", top.label, topFoot),
        kpiCard("Categorías", fmt(real.length), v.items.some((i) => i.other) ? "Más el grupo «Otros»" : "Distribución completa"),
        kpiCard("Menos frecuente", low.label, `${plural(low.count, "registro", "registros")} · ${fmt(pct(low.count, v.total))} %`),
      );
    }

    // Gráfico principal
    const groupWord = v.kind === "num" ? "rango" : v.kind === "date" ? (v.granularity === "mensual" ? "mes" : "año") : "categoría";
    $("#mainTitle").textContent = v.kind === "date" ? `Registros por ${groupWord}` : `Registros por ${v.kind === "num" ? "grupo de " : ""}${lower1(c.name)}`;
    $("#mainSub").textContent = `Número de registros en cada ${groupWord}`;
    if (v.kind === "date") drawLine(v); else drawBars(v, v.kind === "num" ? `Rango de ${lower1(c.name)}${v.unit ? ` (${v.unit})` : ""}` : c.name);

    // Gráfico lateral
    drawSide(c, sel);

    // Hallazgo
    if (v.kind === "date") {
      $("#insightTitle").textContent = `${top.label} fue el periodo con más registros.`;
    } else if (v.kind === "num") {
      $("#insightTitle").textContent = `El grupo de ${top.label}${unit} concentra la mayor proporción de registros.`;
    } else {
      $("#insightTitle").textContent = `«${top.label}» es la categoría más frecuente en ${lower1(c.name)}.`;
    }
    $("#insightText").textContent =
      `Representa el ${fmt(pct(top.count, v.total))} % del total (${fmt(top.count)} de ${fmt(v.total)}). ` +
      "Los gráficos describen los datos; no constituyen una recomendación clínica.";

    // Tabla
    $("#thGroup").textContent = v.kind === "num" ? `Rango${v.unit ? ` (${v.unit})` : ""}` : v.kind === "date" ? "Periodo" : "Categoría";
    const tb = $("#tableBody"); clear(tb);
    v.items.forEach((it) => {
      const tr = el("tr", it === top ? "max" : "");
      tr.append(el("td", null, it.label), el("td", "r", fmt(it.count)), el("td", "r", `${fmt(pct(it.count, v.total), 1)} %`));
      tb.appendChild(tr);
    });
    $$("#step4 .card, #step4 .insight").forEach((n, i) => { n.classList.remove("reveal"); void n.offsetWidth; n.style.animationDelay = `${i * 40}ms`; n.classList.add("reveal"); });
  }

  /* ---- ejes comunes ---- */
  function niceTicks(max) {
    const raw = Math.max(max, 1) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw && (s >= 1 ? Number.isInteger(s) : true)) || 10 * mag;
    const out = [];
    for (let t = 0; t <= max + step * 0.0001 || out.length < 2; t += step) out.push(Math.round(t * 100) / 100);
    if (out[out.length - 1] < max) out.push(out[out.length - 1] + step);
    return out;
  }
  function frame(root, H) {
    clear(root);
    const W = Math.max(320, Math.round(root.getBoundingClientRect().width) || 680);
    root.setAttribute("viewBox", `0 0 ${W} ${H}`);
    root.setAttribute("font-family", FONT);
    return W;
  }
  function yAxis(root, ticks, pl, pr, W, y) {
    ticks.forEach((t) => {
      root.appendChild(svg("line", { x1: pl, x2: W - pr, y1: y(t), y2: y(t), stroke: GRID, "stroke-width": 1 }));
      root.appendChild(svgText(fmt(t), { x: pl - 10, y: y(t) + 4, "text-anchor": "end", "font-size": 11.5, fill: MUTED }));
    });
  }
  const trunc = (s, n) => (s.length > n ? s.slice(0, Math.max(1, n - 1)) + "…" : s);

  /* ---- barras verticales ---- */
  function drawBars(v, axisTitle) {
    const root = $("#mainChart"), H = 320;
    const W = frame(root, H), pl = 44, pr = 10, pt = 28, pb = 58;
    const items = v.items, max = Math.max(...items.map((i) => i.count), 1);
    const ticks = niceTicks(max), ymax = ticks[ticks.length - 1];
    const ih = H - pt - pb, iw = W - pl - pr;
    const y = (val) => pt + ih - (val / ymax) * ih;
    yAxis(root, ticks, pl, pr, W, y);
    const bw = iw / items.length, w = Math.min(64, bw * 0.62);
    const maxChars = Math.max(3, Math.floor(bw / 7.2));
    items.forEach((it, i) => {
      const cx = pl + bw * i + bw / 2, x = cx - w / 2, top = y(it.count), h = pt + ih - top;
      const r = Math.min(6, w / 2, h);
      const isMax = it.count === max;
      if (h > 0) {
        const d = `M ${x} ${pt + ih} V ${top + r} Q ${x} ${top} ${x + r} ${top} H ${x + w - r} Q ${x + w} ${top} ${x + w} ${top + r} V ${pt + ih} Z`;
        const p = svg("path", { d, fill: it.other ? OTHER : isMax ? BAR_MAX : BAR, class: "bar" });
        root.appendChild(p);
      }
      root.appendChild(svgText(fmt(it.count), { x: cx, y: top - 8, "text-anchor": "middle", "font-size": 13, "font-weight": 700, fill: INK }));
      root.appendChild(svgText(trunc(it.label, maxChars), { x: cx, y: pt + ih + 20, "text-anchor": "middle", "font-size": 12, fill: MUTED }));
      const hit = svg("rect", { x: pl + bw * i, y: pt, width: bw, height: ih + 24, fill: "transparent" });
      bindTip(hit, it.label, `${fmt(it.count)} registros · ${fmt(pct(it.count, v.total), 1)} %`);
      root.appendChild(hit);
    });
    root.appendChild(svgText(axisTitle, { x: pl + iw / 2, y: H - 8, "text-anchor": "middle", "font-size": 12.5, fill: MUTED }));
  }

  /* ---- línea (tendencia) ---- */
  function drawLine(v) {
    const root = $("#mainChart"), H = 320;
    const W = frame(root, H), pl = 44, pr = 16, pt = 28, pb = 58;
    const items = v.items, max = Math.max(...items.map((i) => i.count), 1);
    const ticks = niceTicks(max), ymax = ticks[ticks.length - 1];
    const ih = H - pt - pb, iw = W - pl - pr;
    const y = (val) => pt + ih - (val / ymax) * ih;
    const inset = 18;
    const step = items.length > 1 ? (iw - inset * 2) / (items.length - 1) : 0;
    const x = (i) => (items.length > 1 ? pl + inset + step * i : pl + iw / 2);
    yAxis(root, ticks, pl, pr, W, y);

    const defs = svg("defs"), g = svg("linearGradient", { id: "areaGrad", x1: 0, y1: 0, x2: 0, y2: 1 });
    g.append(svg("stop", { offset: "0%", "stop-color": "#2e7d6f", "stop-opacity": 0.22 }), svg("stop", { offset: "100%", "stop-color": "#2e7d6f", "stop-opacity": 0 }));
    defs.appendChild(g); root.appendChild(defs);
    const pts = items.map((it, i) => `${x(i).toFixed(1)},${y(it.count).toFixed(1)}`);
    root.appendChild(svg("path", { d: `M ${x(0)} ${pt + ih} L ${pts.join(" L ")} L ${x(items.length - 1)} ${pt + ih} Z`, fill: "url(#areaGrad)" }));
    root.appendChild(svg("path", { d: `M ${pts.join(" L ")}`, fill: "none", stroke: BAR_MAX, "stroke-width": 2.5, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    const every = Math.ceil(items.length / Math.max(1, Math.floor(iw / 60)));
    items.forEach((it, i) => {
      const isMax = it.count === max;
      root.appendChild(svg("circle", { cx: x(i), cy: y(it.count), r: isMax ? 6 : 4, fill: "#fff", stroke: BAR_MAX, "stroke-width": 2.5 }));
      if (isMax || i === 0 || i === items.length - 1) {
        root.appendChild(svgText(fmt(it.count), { x: x(i), y: y(it.count) - 12, "text-anchor": "middle", "font-size": 13, "font-weight": 700, fill: INK }));
      }
      if (i % every === 0 || i === items.length - 1) {
        root.appendChild(svgText(it.label, { x: x(i), y: pt + ih + 20, "text-anchor": "middle", "font-size": 12, fill: MUTED }));
      }
      const hw = items.length > 1 ? step : iw;
      const hit = svg("rect", { x: x(i) - hw / 2, y: pt, width: hw, height: ih + 24, fill: "transparent" });
      bindTip(hit, it.label, `${fmt(it.count)} registros · ${fmt(pct(it.count, v.total), 1)} %`);
      root.appendChild(hit);
    });
    root.appendChild(svgText(v.granularity === "mensual" ? "Mes" : "Año", { x: pl + iw / 2, y: H - 8, "text-anchor": "middle", "font-size": 12.5, fill: MUTED }));
  }

  /* ---- gráfico lateral: dona o estadísticas ---- */
  const PREF = /nivel|riesgo|diagn|resultado|estado|categor|clasif|sexo|g[eé]nero/i;
  function companion(c, sel) {
    const cats = sel.filter((x) => x.view.kind === "cat" && x.key !== c.key && x.view.items.length <= 8);
    return cats.find((x) => PREF.test(x.name)) || cats[0] || (c.view.kind === "cat" ? c : null);
  }

  function drawSide(c, sel) {
    const card = $("#sideChartCard"), root = $("#donut"), legend = $("#legend");
    clear(root); clear(legend);
    card.querySelectorAll(".stats-grid").forEach((n) => n.remove());
    const comp = companion(c, sel);
    if (!comp) {
      root.parentElement.hidden = true;
      $("#sideTitle").textContent = c.view.kind === "num" ? `Resumen de ${lower1(c.name)}` : "Resumen";
      $("#sideSub").textContent = "Medidas descriptivas de la columna";
      const dl = el("dl", "stats-grid");
      const st = c.view.stats || {};
      const rows = c.view.kind === "num"
        ? [["Media", st.mean], ["Mediana", st.median], ["Mínimo", st.min], ["Máximo", st.max], ["Desv. est.", st.std], ["Registros", c.view.total]]
        : [["Registros", c.view.total], ["Periodos", c.view.items.length]];
      rows.forEach(([kk, vv]) => { const d = el("div"); d.append(el("dt", null, kk), el("dd", null, fmt(vv, 2))); dl.appendChild(d); });
      card.appendChild(dl);
      return;
    }
    root.parentElement.hidden = false;
    const v = comp.view;
    $("#sideTitle").textContent = comp === c ? `Participación · ${c.name}` : comp.name;
    $("#sideSub").textContent = "Participación sobre el total de registros";
    const cx = 100, cy = 100, R = 90, r = 62;
    let a0 = -Math.PI / 2;
    v.items.forEach((it, i) => {
      const frac = it.count / v.total, a1 = a0 + frac * Math.PI * 2;
      const color = it.other ? OTHER : v.ordinal ? SEQ[Math.round(i * (SEQ.length - 1) / Math.max(1, v.items.length - 1))] : CAT[i % CAT.length];
      const p = svg("path", { d: arc(cx, cy, R, r, a0, a1), fill: color, stroke: "#fff", "stroke-width": 2 });
      bindTip(p, it.label, `${fmt(it.count)} registros · ${fmt(frac * 100, 1)} %`);
      p.addEventListener("mouseenter", () => root.classList.add("dim"));
      p.addEventListener("mouseleave", () => root.classList.remove("dim"));
      root.appendChild(p);
      a0 = a1;
      const li = el("li"), sw = el("span", "sw");
      sw.style.background = color;
      li.append(sw, el("span", "lb", it.label), el("span", "vl", `${fmt(it.count)} · ${fmt(frac * 100)} %`));
      li.title = it.label;
      legend.appendChild(li);
    });
    root.appendChild(svgText(fmt(v.total), { x: cx, y: cy + 6, "text-anchor": "middle", "font-size": 30, "font-weight": 800, fill: INK, "font-family": FONT }));
    root.appendChild(svgText("registros", { x: cx, y: cy + 26, "text-anchor": "middle", "font-size": 12, fill: MUTED, "font-family": FONT }));
  }

  function arc(cx, cy, R, r, a0, a1) {
    if (a1 - a0 >= Math.PI * 2 - 1e-6) a1 = a0 + Math.PI * 2 - 1e-4;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad, a) => `${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`;
    return `M ${p(R, a0)} A ${R} ${R} 0 ${large} 1 ${p(R, a1)} L ${p(r, a1)} A ${r} ${r} 0 ${large} 0 ${p(r, a0)} Z`;
  }

  /* ---------------- Exportar gráfico (PNG) ---------------- */
  function exportChart(src, title, sub, legend = []) {
    const vb = src.getAttribute("viewBox").split(" ").map(Number);
    const W = vb[2], H = vb[3], head = 70 + legend.length * 20, pad = 24;
    const out = svg("svg", { xmlns: SVG_NS, width: W + pad * 2, height: H + head + pad, viewBox: `0 0 ${W + pad * 2} ${H + head + pad}`, "font-family": FONT });
    out.appendChild(svg("rect", { width: "100%", height: "100%", fill: "#ffffff" }));
    out.appendChild(svgText(title, { x: pad, y: 34, "font-size": 20, "font-weight": 700, fill: INK }));
    out.appendChild(svgText(sub, { x: pad, y: 56, "font-size": 13, fill: MUTED }));
    legend.forEach((l, i) => {
      out.appendChild(svg("rect", { x: pad, y: 69 + i * 20, width: 11, height: 11, rx: 3, fill: l.color }));
      out.appendChild(svgText(trunc(l.text, Math.floor(W / 6.8)), { x: pad + 18, y: 79 + i * 20, "font-size": 12.5, fill: INK }));
    });
    const g = svg("g", { transform: `translate(${pad} ${head})` });
    Array.from(src.childNodes).forEach((n) => { if (!(n.tagName === "rect" && n.getAttribute("fill") === "transparent")) g.appendChild(n.cloneNode(true)); });
    out.appendChild(g);
    const blob = new Blob([new XMLSerializer().serializeToString(out)], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const scale = 2, canvas = document.createElement("canvas");
      canvas.width = (W + pad * 2) * scale; canvas.height = (H + head + pad) * scale;
      const ctx = canvas.getContext("2d");
      ctx.scale(scale, scale); ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob((png) => {
        if (!png) return toast("No se pudo exportar el gráfico.", true);
        const a = document.createElement("a");
        const slug = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 60);
        a.href = URL.createObjectURL(png); a.download = `grafico-${slug || "dashboard"}.png`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }, "image/png");
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast("No se pudo exportar el gráfico.", true); };
    img.src = url;
  }
  $("#exportBtn").addEventListener("click", () => exportChart($("#mainChart"), $("#viewTitle").textContent, $("#mainSub").textContent));

  /* ---------------- Mostrar / ocultar tabla ---------------- */
  const tBtn = $("#tableToggle"), tCard = $("#tableCard");
  function syncTable() {
    const open = state.tableOpen;
    tCard.hidden = !open;
    tBtn.setAttribute("aria-expanded", String(open));
    tBtn.querySelector("span").textContent = open ? "Ocultar tabla" : "Mostrar tabla";
  }
  tBtn.addEventListener("click", () => {
    state.tableOpen = !state.tableOpen;
    syncTable();
    if (state.tableOpen) tCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  /* ---------------- menú móvil / resize ---------------- */
  const sidebar = $("#sidebar"), menuBtn = $("#menuBtn");
  menuBtn.addEventListener("click", () => {
    const open = sidebar.classList.toggle("open");
    menuBtn.setAttribute("aria-expanded", String(open));
  });
  let rT;
  window.addEventListener("resize", () => { clearTimeout(rT); rT = setTimeout(() => {
    if (active.type === "compare") { if (active.cmp.step === "result") renderCmpResult(); } else if (state.step === 4) renderView();
  }, 150); });

  /* ---------------- Pestañas internas ----------------
     Un solo juego de paneles (ids únicos) que se vuelve a dibujar con el estado
     de la pestaña activa. Al cerrar una pestaña su estado se descarta. */
  const tabList = $("#tabList"), closeDlg = $("#closeDialog");
  const NAME_MAX = 40;
  let editing = null;          // pestaña cuyo nombre se está editando
  let closing = null;          // pestaña pendiente de confirmación de cierre

  const tabById = (id) => tabs.find((t) => t.id === id);
  // Un análisis tiene datos disponibles cuando su dashboard está generado
  const isReady = (t) => t.type === "analysis" && !!t.state.data && t.state.step === 4;
  const readyTabs = () => tabs.filter(isReady);

  function uniqueName(raw, self) {
    const base = trunc(raw.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, "").replace(/\s+/g, " ").trim(), NAME_MAX) || "Análisis";
    const used = new Set(tabs.filter((t) => t !== self).map((t) => t.name.toLowerCase()));
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    return name;
  }

  function addTab(type) {
    const tab = { id: ++seq, type, name: "", named: false, scroll: 0 };
    if (type === "compare") {
      tab.cmp = { step: "setup", sources: [], vars: [newVar()], view: 0, notice: "" };
      tab.name = uniqueName("Comparación", tab);
    } else {
      tab.state = newState();
      tab.num = 1;             // número libre más bajo, aunque otra pestaña ya use el nombre de su archivo
      while (tabs.some((t) => t.num === tab.num)) tab.num++;
      tab.name = uniqueName(`Análisis ${tab.num}`, tab);
    }
    tabs.push(tab);
    return tab;
  }

  // Vacía todo lo dibujado para que no queden datos de otra pestaña en la página
  const PANEL_IDS = ["pickFile", "pickMeta", "availList", "selList", "confirmKpis", "confirmList", "viewsCount", "hiddenTitle",
    "viewList", "viewTitle", "viewSub", "viewKpis", "mainTitle", "mainSub", "mainChart", "sideTitle", "sideSub", "donut", "legend",
    "insightTitle", "insightText", "tableBody", "footSource", "footNote", "fileCardName", "fileCardMeta",
    "cmpNotice", "cmpSources", "cmpVars", "cmpFoot", "cmpViewList", "cmpTitle", "cmpSub", "cmpResNotice", "cmpKpis", "cmpChartTitle",
    "cmpChartSub", "cmpChart", "cmpLegend", "cmpInsightTitle", "cmpInsightText", "cmpNotes", "cmpCaption", "cmpThead", "cmpTbody", "cmpSource"];
  function clearPanels() {
    PANEL_IDS.forEach((id) => clear(document.getElementById(id)));
    $$("#sideChartCard .stats-grid").forEach((n) => n.remove());
    $("#fileCardName").removeAttribute("title");
    clear(tip); tip.hidden = true;
    zone.classList.remove("drag");
  }

  function activate(tab, focus = false) {
    if (active && active !== tab) active.scroll = window.scrollY;
    active = tab;
    state = tab.state || newState();
    renderActive();
    renderTabs();
    window.scrollTo({ top: tab.scroll, behavior: "instant" });
    if (focus) focusTab(tab);
  }

  function renderActive() {
    clearPanels();
    $("#tabPanel").setAttribute("aria-labelledby", `tab-${active.id}`);
    if (active.type === "compare") { syncCompare(active); renderCompare(); return; }
    search.value = state.search;
    syncUpload();
    syncTable();
    if (state.data) renderFile();
    if (state.data && state.step === 3) renderConfirm();
    if (state.step === 4) buildViews();
    showStep();
    if (state.step === 4) renderView();
  }

  const focusTab = (tab) => {
    const b = document.getElementById(`tab-${tab.id}`);
    if (b) { b.focus({ preventScroll: true }); b.parentElement.scrollIntoView({ block: "nearest", inline: "nearest" }); }
  };

  function renderTabs() {
    $("#compareBtn").hidden = readyTabs().length < 2;
    if (editing) return;                         // no interrumpir la edición del nombre
    const focused = tabList.contains(document.activeElement) ? document.activeElement.id : "";
    const left = tabList.scrollLeft;
    clear(tabList);
    tabs.forEach((t) => {
      const on = t === active;
      const box = el("div", "tab-item" + (on ? " active" : "") + (t.state && t.state.busy ? " loading" : ""));
      box.setAttribute("role", "presentation");
      const b = el("button", "tab");
      b.type = "button"; b.id = `tab-${t.id}`;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(on));
      b.setAttribute("aria-controls", "tabPanel");
      b.tabIndex = on ? 0 : -1;
      b.title = t.state && t.state.file ? `${t.name} · ${t.state.file}` : t.name;
      b.append(icon(t.type), el("span", null, t.name));
      b.addEventListener("click", () => { if (t !== active) activate(t, true); });
      b.addEventListener("dblclick", () => renameTab(t));
      b.addEventListener("keydown", (e) => tabKeys(e, t));
      box.appendChild(b);
      if (on) box.appendChild(tabAction(t, "edit", `Cambiar nombre de ${t.name}`, () => renameTab(t)));
      if (tabs.length > 1 || t.type === "compare" || t.state.data || t.state.busy) {
        box.appendChild(tabAction(t, "close", `Cerrar ${t.name}`, () => askClose(t), on));
      }
      tabList.appendChild(box);
    });
    tabList.scrollLeft = left;
    if (focused) { const n = document.getElementById(focused); if (n) n.focus({ preventScroll: true }); }
  }

  function tabAction(t, kind, label, fn, on = true) {
    const b = el("button", "tab-act");
    b.type = "button"; b.id = `tab-${t.id}-${kind}`; b.title = label;
    b.setAttribute("aria-label", label);
    b.tabIndex = on ? 0 : -1;
    b.appendChild(icon(kind));
    b.addEventListener("click", fn);
    return b;
  }

  function tabKeys(e, t) {
    const i = tabs.indexOf(t), n = tabs.length;
    const to = { ArrowRight: (i + 1) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); if (tabs[to] !== active) activate(tabs[to], true); }
    else if (e.key === "Delete") { e.preventDefault(); askClose(t); }
    else if (e.key === "F2") { e.preventDefault(); renameTab(t); }
  }

  function renameTab(t) {
    const btn = document.getElementById(`tab-${t.id}`);
    if (editing || !btn) return;
    editing = t;
    const inp = el("input", "tab-input");
    inp.type = "text"; inp.value = t.name; inp.maxLength = NAME_MAX; inp.autocomplete = "off"; inp.spellcheck = false;
    inp.setAttribute("aria-label", `Nuevo nombre para ${t.name}`);
    const done = (save, refocus) => {
      if (editing !== t) return;
      editing = null;
      const raw = inp.value.trim();
      if (save && raw && raw !== t.name) {
        t.name = uniqueName(raw, t); t.named = true;
        if (t.name !== raw) toast(`El nombre quedó como «${t.name}».`);
      }
      renderTabs();
      if (active.type === "compare") { syncCompare(active); renderCompare(); }
      if (refocus) focusTab(t);
    };
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); done(true, true); }
      if (e.key === "Escape") { e.preventDefault(); done(false, true); }
    });
    inp.addEventListener("blur", () => done(true, false));
    btn.parentElement.replaceChildren(inp);
    inp.focus(); inp.select();
  }

  function askClose(t) {
    if (t.type === "compare" || !t.state.data) return closeTab(t);
    closing = t;
    const used = tabs.filter((x) => x.type === "compare" && x.cmp.sources.some((s) => s.id === t.id)).map((x) => `«${x.name}»`);
    $("#closeTitle").textContent = `¿Cerrar «${t.name}»?`;
    $("#closeText").textContent = "Se descartarán el archivo cargado, las columnas seleccionadas y los resultados de esta pestaña. Los demás análisis no cambian." +
      (used.length ? ` También se quitará de ${joinY(used)}.` : "");
    closeDlg.showModal();
    $("#closeCancel").focus();
  }
  $("#closeCancel").addEventListener("click", () => closeDlg.close());
  $("#closeOk").addEventListener("click", () => { const t = closing; closeDlg.close(); if (t) closeTab(t); });
  closeDlg.addEventListener("close", () => { closing = null; clear($("#closeTitle")); clear($("#closeText")); });

  function closeTab(t) {
    const i = tabs.indexOf(t);
    if (i < 0) return;
    tabs.splice(i, 1);
    if (t.state) {
      if (t.state.busy) t.state.busy.ctrl.abort();
      t.state.data = null; t.state.cols.clear(); t.state.selected = [];
    }
    if (!tabs.some((x) => x.type === "analysis")) addTab("analysis");   // siempre queda un análisis
    tabs.filter((x) => x.type === "compare").forEach((x) => syncCompare(x));
    if (t === active) { active = null; activate(tabs[Math.min(i, tabs.length - 1)], true); }
    else {
      if (active.type === "compare") renderCompare();
      renderTabs(); focusTab(active);
    }
  }

  $("#newTabBtn").addEventListener("click", () => activate(addTab("analysis"), true));
  $("#compareBtn").addEventListener("click", () => {
    const ready = readyTabs(), tab = addTab("compare");
    if (ready.length === 2) ready.forEach((t) => addSource(tab.cmp, t));
    activate(tab, true);
  });

  /* ---------------- Comparación ----------------
     Trabaja solo con los agregados que ya recibió cada análisis (conteos,
     promedios, sumas): no pide ni recibe filas. */
  const UNITS = ["kg", "g", "mg", "mcg", "lb", "lbs", "cm", "mm", "m", "km", "ml", "l", "dl", "mg/dl", "mmhg", "bpm", "lpm", "kcal", "h", "min", "seg", "años", "meses", "dias", "días", "%", "°c", "°f", "usd", "$"];
  const AGE_GROUPS = ["0–11", "12–17", "18–29", "30–44", "45–64", "65+"];   // mismos grupos que app.py
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const MEASURES = {
    count: "Cantidad de registros", pct: "Porcentaje de registros",
    mean: "Promedio", median: "Mediana", sum: "Suma", total: "Cantidad de registros con dato",
    rcount: "Cantidad por rango", rpct: "Porcentaje por rango",
  };
  const KINDS = { cat: "categórica", ord: "numérica de pocos valores", num: "numérica", date: "de fecha" };
  const FAMILY = { cat: "texto", ord: "número", num: "número", date: "fecha" };

  function newVar() { return { id: ++seq, cols: {}, measure: "" }; }   // cols: idPestaña -> {key, auto}
  const kindOf = (c) => (c.view.kind === "cat" && c.view.ordinal ? "ord" : c.view.kind);
  const family = (c) => FAMILY[kindOf(c)];
  const plain = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const joinY = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} y ${a[a.length - 1]}`);
  function unitOf(c) {
    if (c.view.unit) return c.view.unit;
    const p = c.name.match(/[([]\s*([^)\]]+?)\s*[)\]]/), words = c.name.split(" ");
    const cand = p ? p[1] : words.length > 1 ? words[words.length - 1] : "";
    return UNITS.includes(cand.toLowerCase()) && (p || cand.length > 1) ? cand.replace(/^lbs$/i, "lb") : "";
  }

  function addSource(cmp, tab) {
    const slot = SERIES.findIndex((_, i) => !cmp.sources.some((s) => s.slot === i));
    cmp.sources.push({ id: tab.id, rev: tab.state.rev, name: tab.name, slot });
    cmp.vars.forEach((v) => autoMatch(cmp, v));
  }
  function removeSources(cmp, ids) {
    cmp.sources = cmp.sources.filter((s) => !ids.includes(s.id));
    cmp.vars.forEach((v) => { ids.forEach((id) => { delete v.cols[id]; }); autoMatch(cmp, v); });
  }

  // Sugiere una columna SOLO si tiene el mismo nombre, el mismo tipo y es la única
  // candidata. Lo demás queda para que la persona lo asocie.
  function autoMatch(cmp, v) {
    const manual = cmp.sources.filter((s) => v.cols[s.id] && !v.cols[s.id].auto && v.cols[s.id].key)
      .map((s) => tabById(s.id).state.cols.get(v.cols[s.id].key));
    const id = (c) => `${plain(c.name)}|${family(c)}`;
    const same = manual.length && plain(manual[0].name) && manual.every((c) => id(c) === id(manual[0]));
    cmp.sources.forEach((s) => {
      if (v.cols[s.id] && !v.cols[s.id].auto) return;
      delete v.cols[s.id];
      if (!same) return;
      const hit = selectedCols(tabById(s.id).state).filter((c) => id(c) === id(manual[0]));
      if (hit.length === 1) v.cols[s.id] = { key: hit[0].key, auto: true };
    });
  }

  // Quita las fuentes cerradas o con un archivo distinto al que se configuró
  function syncCompare(tab) {
    const cmp = tab.cmp, lost = [];
    cmp.sources.forEach((s) => {
      const t = tabById(s.id);
      if (t) s.name = t.name;
      if (!t || !isReady(t) || t.state.rev !== s.rev) lost.push(s);
    });
    if (!lost.length) return;
    removeSources(cmp, lost.map((s) => s.id));
    cmp.notice = `Se quitó ${joinY(lost.map((s) => `«${s.name}»`))} de la comparación porque se cerró o cambió su archivo.`;
    if (cmp.step === "result" && !canRun(cmp)) {
      cmp.step = "setup";
      cmp.notice += " Revisa la configuración para volver a generar la comparación.";
    }
  }

  /* ---- reglas de compatibilidad: {status: "pending"|"error"|"ok", msg, measures, notes} ---- */
  function evaluate(cmp, v) {
    const src = cmp.sources.map((s) => {
      const t = tabById(s.id), r = v.cols[s.id];
      return { ...s, name: t.name, file: t.state.file, demo: t.state.data.source === "demo", col: r && r.key ? t.state.cols.get(r.key) : null };
    });
    const stop = (status, msg) => ({ status, msg, measures: [], notes: [] });
    if (src.length < 2) return stop("pending", "Elige al menos dos análisis.");
    const missing = src.filter((s) => !s.col);
    if (missing.length) return stop("pending", `Falta elegir la columna equivalente en ${joinY(missing.map((s) => `«${s.name}»`))}.`);

    const a = src[0], b = src.find((s) => family(s.col) !== family(a.col));
    if (b) {
      return stop("error", `No se pueden comparar: «${a.col.name}» (${a.name}) es ${KINDS[kindOf(a.col)]} y «${b.col.name}» (${b.name}) es ${KINDS[kindOf(b.col)]}. ` +
        `Elige en «${b.name}» una columna de tipo ${family(a.col)}, o cambia la de «${a.name}».`);
    }
    const notes = [], kinds = new Set(src.map((s) => kindOf(s.col)));
    if (kinds.has("cat")) {
      const sets = src.map((s) => new Set(realItems(s.col.view).map((i) => i.label.toLowerCase())));
      const alone = src.find((_, i) => !sets.some((o, k) => k !== i && [...o].some((x) => sets[i].has(x))));
      if (alone) {
        return stop("error", `«${alone.col.name}» (${alone.name}) no tiene ninguna categoría en común con los otros análisis. ` +
          "Elige columnas con las mismas respuestas o unifica los textos en los archivos.");
      }
      return { status: "ok", msg: "", measures: ["count", "pct"], notes, src, mode: "cat" };
    }
    if (kinds.has("date")) return { status: "ok", msg: "", measures: ["count", "pct"], notes, src, mode: "date" };

    const units = src.map((s) => unitOf(s.col)), known = new Set(units.filter(Boolean).map((u) => u.toLowerCase()));
    if (known.size > 1) {
      return stop("error", `Las unidades son distintas (${src.map((s, i) => `${s.name}: ${units[i] || "sin unidad"}`).join("; ")}). ` +
        "Elige columnas con la misma unidad o convierte los valores en el archivo.");
    }
    if (known.size && units.some((u) => !u)) notes.push(`Solo algunas columnas indican la unidad (${units.find(Boolean)}); confirma que todas usan la misma.`);
    const measures = [], onlyOrd = !kinds.has("num"), onlyNum = !kinds.has("ord");
    if (onlyOrd) measures.push("count", "pct");
    if (src.every((s) => statsOf(s.col))) measures.push("mean", ...(onlyNum ? ["median"] : []), "sum");
    else notes.push("El promedio y la suma no están disponibles: algún análisis agrupa valores poco frecuentes en «Otros» para proteger la privacidad.");
    if (!onlyOrd) {
      measures.push("total");
      if (onlyNum && rangeLabels(src)) measures.push("rcount", "rpct");
      else notes.push("La distribución por rangos no se ofrece porque los rangos de cada análisis son distintos.");
    }
    return { status: "ok", msg: "", measures, notes, src, mode: "num" };
  }
  const canRun = (cmp) => cmp.sources.length >= 2 && cmp.vars.length > 0 && cmp.vars.every((v) => evaluate(cmp, v).status === "ok");

  // Promedio y suma. En columnas de pocos valores se calculan con los conteos, salvo que haya «Otros».
  function statsOf(c) {
    const v = c.view;
    if (v.kind === "num") return v.stats;
    if (v.items.some((i) => i.other)) return null;
    const sum = v.items.reduce((acc, i) => acc + ordValue(i.label) * i.count, 0);
    return Number.isFinite(sum) ? { sum, mean: sum / v.total } : null;
  }
  const ordValue = (label) => Number(label.replace(/^'/, ""));
  // Rangos comunes: grupos de edad estándar o exactamente los mismos rangos
  function rangeLabels(src) {
    const lists = src.map((s) => s.col.view.items.map((i) => i.label));
    if (src.every((s, i) => s.col.view.unit === "años" && lists[i].every((l) => AGE_GROUPS.includes(l)))) {
      return AGE_GROUPS.filter((g) => lists.some((l) => l.includes(g)));
    }
    return lists.every((l) => l.join("|") === lists[0].join("|")) ? lists[0] : null;
  }

  /* ---- periodos alineados por clave AAAA o AAAA-MM ---- */
  const toIdx = (key) => (key.length > 4 ? Number(key.slice(0, 4)) * 12 + Number(key.slice(5)) - 1 : Number(key));
  function alignDates(src, notes) {
    const months = src.flatMap((s) => s.col.view.items.map((i) => i.key)).filter((k) => k.length > 4).map(toIdx);
    const mixed = new Set(src.map((s) => s.col.view.granularity)).size > 1;
    const yearly = mixed || !months.length || Math.max(...months) - Math.min(...months) > 36;
    if (yearly && months.length) notes.push("Los meses se sumaron por año para usar la misma escala en todos los análisis; algún año puede estar incompleto.");
    const maps = src.map((s) => {
      const m = new Map();
      s.col.view.items.forEach((i) => { const k = toIdx(yearly ? i.key.slice(0, 4) : i.key); m.set(k, (m.get(k) || 0) + i.count); });
      return m;
    });
    const spans = maps.map((m) => [Math.min(...m.keys()), Math.max(...m.keys())]);
    const lo = Math.min(...spans.map((s) => s[0])), hi = Math.max(...spans.map((s) => s[1]));
    const range = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
    // Fuera del periodo que cubre un análisis no hay dato (no es un cero)
    const counts = maps.map((m, i) => range.map((k) => (k < spans[i][0] || k > spans[i][1] ? null : m.get(k) || 0)));
    if (counts.some((c) => c.includes(null))) notes.push("Los análisis cubren periodos distintos: «n/d» indica periodos fuera del archivo, no cero registros.");
    if (!range.some((_, i) => counts.filter((c) => c[i] !== null).length > 1)) notes.push("No hay periodos en común: se pueden ver las tendencias, pero no comparar el mismo momento.");
    return { groups: range.map((k) => ({ label: yearly ? String(k) : `${MESES[k % 12]} ${String(Math.floor(k / 12)).slice(2)}` })), counts, axis: yearly ? "Año" : "Mes" };
  }

  /* ---- resultado de una variable ---- */
  function compute(cmp, v) {
    const ev = evaluate(cmp, v), { src, mode } = ev, notes = [...ev.notes];
    const m = ev.measures.includes(v.measure) ? v.measure : ev.measures[0];
    const names = [...new Set(src.map((s) => s.col.name))], one = names.length === 1;
    const isPct = m === "pct" || m === "rpct", isStat = ["mean", "median", "sum"].includes(m), ranges = m === "rcount" || m === "rpct";
    const unit = mode === "num" ? src.map((s) => unitOf(s.col)).find(Boolean) || "" : "";
    const res = {
      m, mode, src, notes, names, measure: MEASURES[m], axis: "",
      title: `Comparación de ${one ? lower1(names[0]) : joinY(names.map((n) => `«${n}»`))}`,
      unit: isPct ? "%" : isStat ? unit : "registros", dec: isPct ? 1 : isStat ? 2 : 0,
    };
    if (isStat || m === "total") {
      res.type = "scalar";
      res.groups = [{ label: one ? names[0] : res.measure }];
      res.values = src.map((s) => [isStat ? statsOf(s.col)[m] : s.col.view.total]);
      if (m === "sum") notes.push("La suma depende del número de registros; para comparar el nivel típico usa el promedio.");
    } else {
      let counts;
      if (mode === "date") {
        const d = alignDates(src, notes);
        res.type = "line"; res.groups = d.groups; res.axis = d.axis; counts = d.counts;
      } else {
        res.type = "bars";
        const maps = src.map((s) => new Map(realItems(s.col.view).map((i) => [i.label.toLowerCase(), i])));
        const others = src.map((s) => (s.col.view.items.find((i) => i.other) || { count: 0 }).count);
        let labels;
        if (ranges) labels = rangeLabels(src);
        else {
          const seen = new Map();
          maps.forEach((mp) => mp.forEach((i, k) => { if (!seen.has(k)) seen.set(k, i.label); }));
          const share = (l) => Math.max(...maps.map((mp, i) => (mp.has(l.toLowerCase()) ? mp.get(l.toLowerCase()).count / src[i].col.view.total : 0)));
          labels = [...seen.values()].sort(mode === "num" ? (x, y) => ordValue(x) - ordValue(y) : (x, y) => share(y) - share(x));
        }
        // Si un análisis tiene «Otros», una categoría ausente puede estar ahí dentro: no es cero
        counts = maps.map((mp, i) => labels.map((l) => { const it = mp.get(l.toLowerCase()); return it ? it.count : others[i] ? null : 0; }));
        res.groups = labels.map((label) => ({ label }));
        if (counts.some((c) => c.includes(null))) notes.push("«n/d»: el análisis no muestra ese grupo por separado; puede estar dentro de «Otros».");
        if (others.some(Boolean)) {
          res.groups.push({ label: "Otros (agrupados)", other: true });
          counts.forEach((c, i) => c.push(others[i]));
          notes.push("«Otros» reúne grupos pequeños o poco frecuentes, distintos en cada análisis; por eso aparece en la tabla y no en el gráfico.");
        }
        res.axis = ranges ? `Rango de ${one ? lower1(names[0]) : "valores"}${unit ? ` (${unit})` : ""}` : one ? names[0] : mode === "num" ? "Valor" : "Categoría";
      }
      res.values = isPct ? counts.map((c, i) => c.map((n) => (n === null ? null : pct(n, src[i].col.view.total)))) : counts;
      if (!isPct && new Set(src.map((s) => s.col.view.total)).size > 1) notes.push("Los análisis tienen distinto número de registros; el porcentaje permite comparar proporciones.");
    }
    res.by = res.type === "scalar" ? "por análisis" : `por ${mode === "date" ? res.axis.toLowerCase() : ranges ? "rango" : mode === "num" ? "valor" : "categoría"} y análisis`;
    if (ranges) { res.measure = isPct ? MEASURES.pct : MEASURES.count; }
    const demo = src.filter((s) => s.demo).map((s) => `«${s.name}»`);
    if (demo.length) notes.push(`Datos ficticios de demostración en ${joinY(demo)}.`);
    return res;
  }
  const show = (res, n) => (n === null ? "n/d" : fmt(n, res.dec) + (res.unit === "%" ? " %" : ""));
  const showU = (res, n) => show(res, n) + (n !== null && res.unit && res.unit !== "%" ? ` ${res.unit}` : "");

  function explain(res) {
    const { src, values, groups } = res, q = (i) => `«${src[i].name}»`;
    if (res.type === "line") {
      return `Mayor valor de cada análisis: ${joinY(values.map((c, i) => {
        const mx = Math.max(...c.filter((n) => n !== null));
        return `${q(i)} en ${groups[c.indexOf(mx)].label} (${showU(res, mx)})`;
      }))}.`;
    }
    let best = null;
    groups.forEach((g, gi) => {
      if (g.other) return;
      const vals = values.map((c, i) => [c[gi], i]).filter(([n]) => n !== null).sort((x, y) => y[0] - x[0]);
      if (vals.length < 2) return;
      const hi = vals[0], lo = vals[vals.length - 1];
      if (!best || hi[0] - lo[0] > best.d) best = { d: hi[0] - lo[0], hi, lo, g };
    });
    if (!best) return "No hay grupos con valores en más de un análisis.";
    if (best.d < 1e-9) return "Los análisis tienen los mismos valores en esta medida.";
    const pair = `${q(best.hi[1])} (${showU(res, best.hi[0])}) frente a ${q(best.lo[1])} (${showU(res, best.lo[0])}).`;
    return res.type === "scalar" ? `El valor más alto es el de ${pair}` : `La mayor diferencia está en «${best.g.label}»: ${pair}`;
  }

  /* ---- pantalla de configuración ---- */
  function renderCompare() {
    const cmp = active.cmp, result = cmp.step === "result";
    $("#cmpSteps").hidden = result;
    $("#cmpViewList").hidden = !result;
    $("#cmpSideSub").textContent = result ? "Explora las variables" : "Elige qué comparar";
    showStep();
    [$("#cmpNotice"), $("#cmpResNotice")].forEach((n) => { n.textContent = cmp.notice; n.hidden = !cmp.notice; });
    if (result) renderCmpResult(); else renderCmpSetup();
  }

  function renderCmpSetup() {
    const cmp = active.cmp, focused = document.activeElement ? document.activeElement.id : "";
    const box = $("#cmpSources"); clear(box);
    tabs.filter((t) => t.type === "analysis").forEach((t) => {
      const on = cmp.sources.some((s) => s.id === t.id), ready = isReady(t);
      const off = !ready || (!on && cmp.sources.length >= SERIES.length);
      const row = el("label", "item" + (on ? " checked" : "") + (off ? " off" : ""));
      const cb = el("input"); cb.type = "checkbox"; cb.checked = on; cb.disabled = off;
      cb.id = `cmp-${active.id}-src-${t.id}`;
      cb.addEventListener("change", () => { cb.checked ? addSource(cmp, t) : removeSources(cmp, [t.id]); cmp.notice = ""; renderCompare(); });
      const name = el("span", "iname", t.name);
      name.appendChild(el("small", null, !ready ? "Sin datos: genera primero su dashboard"
        : off ? `Máximo ${SERIES.length} análisis por comparación`
          : `${t.state.data.source === "demo" ? "Datos ficticios" : t.state.file} · ${plural(t.state.selected.length, "columna", "columnas")}`));
      row.append(cb, name);
      box.appendChild(row);
    });
    $("#cmpSrcCount").textContent = plural(cmp.sources.length, "elegido", "elegidos");

    const list = $("#cmpVars"); clear(list);
    cmp.vars.forEach((v, i) => list.appendChild(varCard(cmp, v, i)));
    const ok = canRun(cmp);
    $("#cmpRun").disabled = !ok;
    $("#cmpFoot").textContent = ok ? "Todo listo para comparar."
      : cmp.sources.length < 2 ? "Elige al menos dos análisis con datos." : "Completa o corrige las variables indicadas.";
    const n = focused && document.getElementById(focused);
    if (n && n !== document.activeElement) n.focus({ preventScroll: true });
  }

  function varCard(cmp, v, i) {
    const pid = `cmp-${active.id}-var-${v.id}`, ev = evaluate(cmp, v);
    const card = el("section", "cmp-var"), head = el("div", "cmp-var-head"), h = el("h4", null, `Variable ${i + 1}`), fields = el("div", "cmp-fields");
    h.id = pid; card.setAttribute("aria-labelledby", pid);
    head.appendChild(h);
    if (cmp.vars.length > 1) {
      const rm = el("button", "link-btn", "Quitar");
      rm.type = "button"; rm.setAttribute("aria-label", `Quitar variable ${i + 1}`);
      rm.addEventListener("click", () => { cmp.vars = cmp.vars.filter((x) => x !== v); renderCompare(); $("#cmpAddVar").focus(); });
      head.appendChild(rm);
    }
    const field = (id, label, hint) => {
      const f = el("div", "cmp-field"), l = el("label", null, label), s = el("select"), sm = el("small", null, hint);
      s.id = id; l.htmlFor = id; l.title = label; sm.id = `${id}-hint`;
      s.setAttribute("aria-describedby", sm.id);
      f.append(l, s, sm);
      fields.appendChild(f);
      return s;
    };
    const option = (val, text) => { const o = el("option", null, text); o.value = val; return o; };
    cmp.sources.forEach((s) => {
      const t = tabById(s.id), r = v.cols[s.id], groups = new Map();
      const sel = field(`${pid}-col-${s.id}`, `Columna en ${t.name}`,
        !r || !r.key ? "Elige la columna equivalente." : r.auto ? "Sugerida por tener el mismo nombre; puedes cambiarla." : "Elegida por ti.");
      sel.appendChild(option("", "Elegir columna…"));
      selectedCols(t.state).forEach((c) => {
        if (!groups.has(c.sheetIdx)) { const g = el("optgroup"); g.label = c.sheet; groups.set(c.sheetIdx, g); sel.appendChild(g); }
        groups.get(c.sheetIdx).appendChild(option(c.key, `${c.name} (${c.type})`));
      });
      sel.value = r ? r.key : "";
      sel.addEventListener("change", () => { v.cols[s.id] = { key: sel.value, auto: false }; autoMatch(cmp, v); renderCompare(); });
    });
    if (cmp.sources.length) {
      const ok = ev.status === "ok";
      const ms = field(`${pid}-measure`, "Medida", ok ? "La misma para todos los análisis." : "Disponible al asociar columnas compatibles.");
      ms.disabled = !ok;
      if (ok) {
        if (!ev.measures.includes(v.measure)) v.measure = ev.measures[0];
        ev.measures.forEach((m) => ms.appendChild(option(m, MEASURES[m])));
        ms.value = v.measure;
        ms.addEventListener("change", () => { v.measure = ms.value; renderCompare(); });
      } else ms.appendChild(option("", "—"));
    }
    card.append(head, fields);
    const text = ev.status === "ok" ? ev.notes.join(" ") : ev.msg;
    if (text) {
      const p = el("p", "cmp-msg" + ({ error: " error", ok: " warn" }[ev.status] || ""), text);
      if (ev.status === "error") p.setAttribute("role", "alert");
      card.appendChild(p);
    }
    return card;
  }

  $("#cmpAddVar").addEventListener("click", () => {
    active.cmp.vars.push(newVar());
    renderCompare();
    const first = $("#cmpVars").lastElementChild.querySelector("select");
    if (first) first.focus();
  });
  const cmpGo = (step) => {
    Object.assign(active.cmp, { step, notice: "" });
    renderCompare();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  $("#cmpRun").addEventListener("click", () => { active.cmp.view = 0; cmpGo("result"); });
  $("#cmpEdit").addEventListener("click", () => cmpGo("setup"));
  $("#cmpExport").addEventListener("click", () => {
    const res = compute(active.cmp, active.cmp.vars[active.cmp.view]);
    exportChart($("#cmpChart"), res.title, $("#cmpChartSub").textContent,
      res.src.map((s) => ({ color: SERIES[s.slot], text: `${s.name} · ${s.col.name} · ${plural(s.col.view.total, "registro", "registros")}${s.demo ? " · datos ficticios" : ""}` })));
  });

  /* ---- pantalla de resultados ---- */
  function renderCmpResult() {
    const cmp = active.cmp;
    cmp.view = Math.min(cmp.view, cmp.vars.length - 1);
    const all = cmp.vars.map((v) => compute(cmp, v)), res = all[cmp.view];
    const nav = $("#cmpViewList"), had = nav.contains(document.activeElement); clear(nav);
    all.forEach((r, i) => {
      const b = el("button", "view-item" + (i === cmp.view ? " active" : "")), tx = el("span");
      b.type = "button"; b.title = r.title;
      if (i === cmp.view) b.setAttribute("aria-current", "true");
      tx.append(el("small", null, `Variable ${i + 1}`), el("span", "t", r.title));
      b.append(icon(r.type === "line" ? "date" : "num"), tx);
      b.addEventListener("click", () => { cmp.view = i; renderCmpResult(); $("#sidebar").classList.remove("open"); window.scrollTo({ top: 0, behavior: "smooth" }); });
      nav.appendChild(b);
    });
    if (had) nav.children[cmp.view].focus();

    const label = res.measure + (res.unit && res.unit !== "registros" ? ` (${res.unit})` : "");
    $("#cmpTitle").textContent = res.title;
    $("#cmpSub").textContent = `${joinY(res.src.map((s) => s.name))} · Medida usada: ${res.measure.toLowerCase()}.`;
    const k = $("#cmpKpis"); clear(k);
    res.src.forEach((s) => k.append(kpiCard(s.name, fmt(s.col.view.total), `Registros con dato en «${s.col.name}»`)));
    $("#cmpChartTitle").textContent = `${label} ${res.by}`;
    $("#cmpChartSub").textContent = `Medida: ${label} · ${res.names.join(" / ")}`;
    drawCompare(res);

    const lg = $("#cmpLegend"); clear(lg);
    res.src.forEach((s) => {
      const li = el("li"), sw = el("span", "sw");
      sw.style.background = SERIES[s.slot]; li.title = s.name;
      li.append(sw, el("span", "lb", s.name), el("span", "vl", `${s.col.name} · ${plural(s.col.view.total, "registro", "registros")}${s.demo ? " · ficticios" : ""}`));
      lg.appendChild(li);
    });

    $("#cmpInsightTitle").textContent = explain(res);
    $("#cmpInsightText").textContent = `Se compara ${label.charAt(0).toLowerCase()}${label.slice(1)} con los datos agrupados de cada análisis. ` +
      "Los gráficos describen los datos; no constituyen una recomendación clínica.";
    const nt = $("#cmpNotes"); clear(nt);
    res.notes.forEach((t) => nt.appendChild(el("li", null, t)));

    // Tabla resumen
    $("#cmpCaption").textContent = `Tabla resumen · ${label}`;
    const th = $("#cmpThead"), tb = $("#cmpTbody"), textCols = res.type === "scalar" ? 2 : 1; clear(th); clear(tb);
    const line = (cells, tag, cls = "") => {
      const tr = el("tr", cls);
      cells.forEach((c, i) => { const n = el(tag, i >= textCols ? "r" : "", c); if (tag === "th") n.scope = "col"; tr.appendChild(n); });
      return tr;
    };
    if (res.type === "scalar") {
      th.appendChild(line(["Análisis", "Columna", label, "Registros"], "th"));
      res.src.forEach((s, i) => tb.appendChild(line([s.name, s.col.name, show(res, res.values[i][0]), fmt(s.col.view.total)], "td")));
    } else {
      th.appendChild(line([res.axis, ...res.src.map((s) => s.name)], "th"));
      res.groups.forEach((g, gi) => tb.appendChild(line([g.label, ...res.values.map((c) => show(res, c[gi]))], "td")));
      tb.appendChild(line(["Total de registros", ...res.src.map((s) => fmt(s.col.view.total))], "td", "max"));
    }
    $("#cmpSource").textContent = `Fuente: ${res.src.map((s) => `${s.name} (${s.file} · ${s.col.sheet})`).join(" · ")}`;
  }

  /* ---- barras agrupadas o líneas, un color por análisis ---- */
  function drawCompare(res) {
    const root = $("#cmpChart"), H = 340, isLine = res.type === "line", n = res.src.length;
    const keep = res.groups.map((_, i) => i).filter((i) => !res.groups[i].other);
    const vals = res.values.map((c) => keep.map((i) => c[i])), flat = vals.flat().filter((x) => x !== null);
    const hi = Math.max(...flat, 0), lo = Math.min(...flat, 0), raw = (hi - lo || 1) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw && (res.unit !== "registros" || Number.isInteger(s))) || Math.max(1, 10 * mag);
    const t0 = Math.floor(lo / step + 1e-9), t1 = Math.max(Math.ceil(hi / step - 1e-9), t0 + 1);
    const ticks = Array.from({ length: t1 - t0 + 1 }, (_, i) => (t0 + i) * step);
    const tickTxt = (t) => fmt(t, step < 1 ? Math.min(6, 1 - Math.floor(Math.log10(step))) : step % 1 ? 1 : 0) + (res.unit === "%" ? " %" : "");
    root.style.minWidth = isLine ? "" : `${keep.length * (n * 20 + 24) + 80}px`;   // muchas barras: desplazamiento horizontal
    const W = frame(root, H), pl = Math.max(44, 16 + 7 * Math.max(...ticks.map((t) => tickTxt(t).length)));
    const ends = isLine && W > 560, pr = ends ? 130 : 14, pt = 28, pb = 58, ih = H - pt - pb, iw = W - pl - pr;
    const y = (v) => pt + ih - ((v - ticks[0]) / (ticks[ticks.length - 1] - ticks[0])) * ih;
    ticks.forEach((t) => {
      root.appendChild(svg("line", { x1: pl, x2: W - pr, y1: y(t), y2: y(t), stroke: GRID, "stroke-width": 1 }));
      root.appendChild(svgText(tickTxt(t), { x: pl - 10, y: y(t) + 4, "text-anchor": "end", "font-size": 11.5, fill: MUTED }));
    });
    const gw = iw / keep.length, cx = (i) => pl + gw * i + gw / 2, color = (s) => SERIES[res.src[s].slot];

    if (isLine) {
      const last = [];
      vals.forEach((c, s) => {
        let d = "", pen = false;
        c.forEach((v, i) => {
          if (v !== null) { d += `${pen ? "L" : "M"} ${cx(i).toFixed(1)} ${y(v).toFixed(1)} `; last[s] = { s, x: cx(i), y: y(v) }; }
          pen = v !== null;
        });
        root.appendChild(svg("path", { d, fill: "none", stroke: color(s), "stroke-width": 2.5, "stroke-linejoin": "round", "stroke-linecap": "round" }));
        c.forEach((v, i) => { if (v !== null && keep.length <= 40) root.appendChild(svg("circle", { cx: cx(i), cy: y(v), r: 4, fill: "#fff", stroke: color(s), "stroke-width": 2.5 })); });
      });
      if (ends) {                                // nombre de cada análisis al final de su línea
        let prev = -Infinity;
        last.sort((p, q) => p.y - q.y).forEach((p) => {
          const ly = Math.max(p.y, prev + 16); prev = ly;
          root.appendChild(svg("line", { x1: p.x + 6, y1: p.y, x2: W - pr + 4, y2: ly, stroke: color(p.s), "stroke-width": 1, "stroke-dasharray": "2 3" }));
          root.appendChild(svg("circle", { cx: W - pr + 9, cy: ly, r: 4, fill: color(p.s) }));
          root.appendChild(svgText(trunc(res.src[p.s].name, 15), { x: W - pr + 18, y: ly + 4, "font-size": 12, fill: INK }));
        });
      }
    } else {
      const w = Math.min(res.type === "scalar" ? 72 : 44, (gw * 0.82) / n), bw = w - 2, font = w >= 34 ? 12 : 10.5;
      vals.forEach((c, s) => c.forEach((v, i) => {
        const x = cx(i) - (w * n) / 2 + w * s + 1, mid = x + bw / 2;
        if (v === null) { root.appendChild(svgText("n/d", { x: mid, y: y(0) - 6, "text-anchor": "middle", "font-size": 10, fill: MUTED })); return; }
        const top = y(v), base = y(0), h = Math.abs(base - top), r = Math.min(4, bw / 2, h), dir = v < 0 ? -1 : 1;
        if (h > 0) root.appendChild(svg("path", { d: `M ${x} ${base} V ${top + r * dir} Q ${x} ${top} ${x + r} ${top} H ${x + bw - r} Q ${x + bw} ${top} ${x + bw} ${top + r * dir} V ${base} Z`, fill: color(s) }));
        const txt = fmt(v, res.type === "scalar" ? res.dec : res.unit === "%" && w >= 34 ? 1 : 0);
        if (res.type === "scalar" || txt.length * font * 0.58 <= w + 2) {
          root.appendChild(svgText(txt, { x: mid, y: top + (v < 0 ? 15 : -7), "text-anchor": "middle", "font-size": font, "font-weight": 700, fill: INK }));
        }
      }));
    }
    const every = isLine ? Math.ceil(keep.length / Math.max(1, Math.floor(iw / 56))) : 1, chars = Math.max(3, Math.floor(gw / 7));
    keep.forEach((gi, i) => {
      const label = res.groups[gi].label;
      if (i % every === 0) root.appendChild(svgText(isLine ? label : trunc(label, chars), { x: cx(i), y: pt + ih + 20, "text-anchor": "middle", "font-size": 12, fill: MUTED }));
      const hit = svg("rect", { x: pl + gw * i, y: pt, width: gw, height: ih + 24, fill: "transparent" });
      bindTip(hit, label, res.src.map((s, k) => `${s.name}: ${showU(res, vals[k][i])}`).join(" · "));
      root.appendChild(hit);
    });
    if (res.axis) root.appendChild(svgText(res.axis, { x: pl + iw / 2, y: H - 8, "text-anchor": "middle", "font-size": 12.5, fill: MUTED }));
  }

  activate(addTab("analysis"));
})();
