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
  // v3: colores bien distintos entre sí para que cada grupo se diferencie (orden fijo).
  const CAT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647",
    "#0f9fb5", "#a0522d", "#7c8b00", "#c2185b"];
  const OTHER = "#9fb3be";
  const SEQ = ["#d6ece2", "#bfe0d0", "#a8d4b9", "#8cc3a8", "#70af9a", "#56998a", "#3f8c7c", "#2e7d6f", "#23675b", "#1b5248"];
  const BAR = "#a8d4b9", BAR_MAX = "#2e7d6f", INK = "#1b2b27", MUTED = "#667772", GRID = "#e6eeeb";

  const state = {
    data: null, file: "", step: 1,
    cols: new Map(),          // key -> {key,name,type,view,sheet,sheetIdx,order}
    selected: [],             // keys
    checkL: new Set(), checkR: new Set(),
    collapsed: new Set(),
    view: 0,
  };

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
    document.body.dataset.step = String(step);
    [1, 2, 3, 4].forEach((s) => { $("#step" + s).hidden = s !== step; });
    $$("#stepList li").forEach((li) => {
      const s = Number(li.dataset.s);
      li.classList.toggle("current", s === step);
      li.classList.toggle("done", s < step);
    });
    const dash = step === 4;
    $("#sideSteps").hidden = dash;
    $("#sideViews").hidden = !dash;
    $("#privacyCard").hidden = dash;
    $("#fileCard").hidden = !dash;
    $("#newFileBtn").hidden = !dash;
    $("#sidebar").classList.remove("open");
    window.scrollTo({ top: 0, behavior: "smooth" });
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

  let busy = false;
  async function send(url, body, label) {
    if (busy) return;
    busy = true;
    const hint = $("#uploadHint"), old = "o arrastra y suelta tu archivo .xlsx aquí";
    hint.textContent = body ? "Analizando y protegiendo los datos…" : "Generando datos ficticios…";
    $("#progress").hidden = false;
    $$("#step1 button").forEach((b) => { b.disabled = true; });
    try {
      const res = await fetch(url, {
        method: "POST", body, credentials: "same-origin", cache: "no-store",
        headers: { "X-CSRF-Token": CSRF, "X-Requested-With": "fetch" },
      });
      let data = null;
      try { data = await res.json(); } catch { /* no JSON */ }
      if (!res.ok || !data || !data.ok) throw new Error((data && data.error) || "No se pudo procesar el archivo.");
      loadData(data, label);
      go(2);
      const h = data.totals.hidden;
      toast(h ? `Se ocultaron ${plural(h, "columna con datos personales", "columnas con datos personales")}.` : "Archivo cargado.");
    } catch (err) {
      toast(String(err.message || err).slice(0, 200), true);
    } finally {
      busy = false;
      hint.textContent = old;
      $("#progress").hidden = true;
      $$("#step1 button").forEach((b) => { b.disabled = false; });
    }
  }

  function loadData(data, label) {
    state.data = data;
    state.file = label;
    state.cols.clear();
    state.selected = []; state.checkL.clear(); state.checkR.clear(); state.collapsed.clear();
    let order = 0;
    data.sheets.forEach((sh, si) => sh.columns.forEach((c) => {
      state.cols.set(c.key, { ...c, sheet: sh.name, sheetIdx: si, rows: sh.rows, order: order++ });
    }));
    $("#searchInput").value = "";
    $("#pickFile").textContent = label;
    const t = data.totals, meta = $("#pickMeta");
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
  search.addEventListener("input", renderPicker);

  function matches(c) {
    const q = search.value.trim().toLowerCase();
    return !q || c.name.toLowerCase().includes(q) || c.sheet.toLowerCase().includes(q);
  }
  const available = () => [...state.cols.values()].filter((c) => !state.selected.includes(c.key));
  const selectedCols = () => state.selected.map((k) => state.cols.get(k)).sort((a, b) => a.order - b.order);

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
  $("#toStep4").addEventListener("click", () => {
    buildViews(); state.view = 0; resetBuilder(); ideasDrawn = ""; state.board = [];
    $("#boardCount").textContent = "0";
    go(4); showPane("ideas");
  });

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
      b.addEventListener("click", () => { state.view = i; showPane("view"); });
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
      const color = it.other ? OTHER : CAT[i % CAT.length];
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
  $("#exportBtn").addEventListener("click", () => exportSvg($("#mainChart"), $("#viewTitle").textContent, $("#mainSub").textContent));

  /* ---------------- Mostrar / ocultar tabla ---------------- */
  const tBtn = $("#tableToggle"), tCard = $("#tableCard");
  tBtn.addEventListener("click", () => {
    const open = tCard.hidden;
    tCard.hidden = !open;
    tBtn.setAttribute("aria-expanded", String(open));
    tBtn.querySelector("span").textContent = open ? "Ocultar tabla" : "Mostrar tabla";
    if (open) tCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  /* =====================================================================
     v3 · Paneles del paso 4 (vista por columna, ideas, constructor, tablero)
     ===================================================================== */
  state.pane = "ideas";
  state.board = [];
  function showPane(name) {
    state.pane = name;
    ["view", "ideas", "builder", "board"].forEach((p) => {
      $("#pane" + p.charAt(0).toUpperCase() + p.slice(1)).hidden = p !== name;
    });
    $$(".views.tools .view-item").forEach((b) => b.classList.toggle("active", b.dataset.pane === name));
    if (name !== "view") $$("#viewList .view-item").forEach((b) => b.classList.remove("active"));
    $("#sidebar").classList.remove("open");
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (name === "view") renderView();
    if (name === "builder") { syncBuilderUI(); runBuilder(); }
    if (name === "board") renderBoard();
    if (name === "ideas") renderIdeas();
  }
  $$("[data-pane]").forEach((b) => b.addEventListener("click", () => showPane(b.dataset.pane)));

  /* ---------- utilidades comunes ---------- */
  async function api(url, payload) {
    const res = await fetch(url, {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "X-CSRF-Token": CSRF, "X-Requested-With": "fetch", "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    let data = null;
    try { data = await res.json(); } catch { /* no JSON */ }
    if (!res.ok || !data || !data.ok) throw new Error((data && data.error) || "No se pudo generar el gráfico.");
    return data;
  }
  const pathIcon = (d) => {
    const s = svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
    d.split(" M").forEach((p, i) => s.appendChild(svg("path", { d: (i ? "M" : "") + p })));
    return s;
  };
  const AGG_LBL = { mean: "Promedio", sum: "Suma", median: "Mediana", min: "Mínimo", max: "Máximo" };
  const CHART_TYPES = [
    ["bar", "Barras", "M4 20V11m5 9V6m5 14v-8m5 8V4M2 20h20"],
    ["barh", "Barras horizontales", "M4 5h9M4 10h16M4 15h6M4 20h12M3 3v19"],
    ["stacked", "Apiladas", "M5 20v-6h4v6M5 14V9h4v5M14 20v-9h4v9M14 11V5h4v6"],
    ["line", "Líneas", "M3 17l5-6 4 4 8-9M3 21h18"],
    ["donut", "Circular", "M12 3a9 9 0 1 0 9 9h-9z M14 2.5A8 8 0 0 1 21.5 10H14z"],
    ["heatmap", "Mapa de calor", "M4 4h4v4H4z M10 4h4v4h-4z M16 4h4v4h-4z M4 10h4v4H4z M10 10h4v4h-4z M16 10h4v4h-4z M4 16h4v4H4z M10 16h4v4h-4z M16 16h4v4h-4z"],
    ["table", "Tabla", "M3 5h18v14H3z M3 10h18 M9 5v14"],
  ];
  const chartIcon = (type) => pathIcon((CHART_TYPES.find((t) => t[0] === type) || CHART_TYPES[0])[2]);
  const colByKey = (k) => state.cols.get(k);
  const sheetCols = (si) => selectedCols().filter((c) => c.sheetIdx === si);
  const kindHint = (c) => (c.kind === "num" ? " · rangos" : c.kind === "date" ? " · por mes" : "");

  function exportSvg(src, title, sub) {
    const vb = (src.getAttribute("viewBox") || "0 0 600 300").split(" ").map(Number);
    const W = vb[2], H = vb[3], head = 70, pad = 24;
    const out = svg("svg", { xmlns: SVG_NS, width: W + pad * 2, height: H + head + pad, viewBox: `0 0 ${W + pad * 2} ${H + head + pad}`, "font-family": FONT });
    out.appendChild(svg("rect", { width: "100%", height: "100%", fill: "#ffffff" }));
    out.appendChild(svgText(title, { x: pad, y: 34, "font-size": 20, "font-weight": 700, fill: INK }));
    out.appendChild(svgText(sub || "", { x: pad, y: 56, "font-size": 13, fill: MUTED }));
    const g = svg("g", { transform: `translate(${pad} ${head})` });
    Array.from(src.childNodes).forEach((n) => { if (!(n.tagName === "rect" && n.getAttribute("fill") === "transparent")) g.appendChild(n.cloneNode(true)); });
    out.appendChild(g);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(out)], { type: "image/svg+xml;charset=utf-8" }));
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
        const slug = title.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 60);
        a.href = URL.createObjectURL(png); a.download = `grafico-${slug || "dashboard"}.png`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }, "image/png");
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast("No se pudo exportar el gráfico.", true); };
    img.src = url;
  }

  /* =====================================================================
     Motor de gráficos genérico (barras, apiladas, horizontales, líneas,
     circular, mapa de calor y tabla) con colores distintos por grupo.
     ===================================================================== */
  const colorOf = (i, name) => (name === "Otros" ? OTHER : CAT[i % CAT.length]);

  function renderChart(target, r, opts = {}) {
    const { svgEl, legendEl, tableEl, emptyEl } = target;
    const compact = !!opts.compact;
    clear(svgEl); if (legendEl) clear(legendEl); if (tableEl) clear(tableEl);
    if (!compact) svgEl.style.height = "";
    svgEl.hidden = false; if (tableEl) tableEl.hidden = true; if (emptyEl) emptyEl.hidden = true;
    svgEl.classList.remove("dim");
    if (!r || r.empty || !r.labels.length) {
      svgEl.hidden = true;
      if (emptyEl) { emptyEl.hidden = false; emptyEl.textContent = (r && r.message) || "No hay datos para mostrar con esta configuración."; }
      return;
    }
    const chart = opts.chart || r.chart;
    const multi = r.series.length > 1;
    const dec = r.agg === "count" && !r.pct ? 0 : 1;
    const fv = (v) => (v === null || v === undefined ? "<3" : fmt(v, dec) + (r.pct ? " %" : ""));
    const tipLine = (sName, v) => `${multi ? sName + ": " : ""}${v === null ? "Oculto (menos de 3 personas)" : fv(v)}`;

    // Leyenda (solo si hay varios grupos)
    if (legendEl && multi && chart !== "heatmap" && chart !== "table") {
      r.series.forEach((s, i) => {
        const li = el("li"), sw = el("span", "sw");
        sw.style.background = colorOf(i, s.name);
        li.append(sw, el("span", null, s.name));
        legendEl.appendChild(li);
      });
    }

    if (chart === "table") {
      if (!tableEl) return;
      svgEl.hidden = true; tableEl.hidden = false;
      tableEl.appendChild(buildTable(r, fv));
      return;
    }
    if (chart === "donut") return drawDonutChart(svgEl, legendEl, r, fv, compact);
    if (chart === "heatmap") return drawHeat(svgEl, r, fv, compact);
    if (chart === "line") return drawLines(svgEl, r, fv, tipLine, compact);
    if (chart === "barh") return drawHBars(svgEl, r, fv, tipLine, compact, opts.multicolor !== false);
    return drawVBars(svgEl, r, fv, tipLine, compact, chart === "stacked", opts.multicolor !== false);
  }

  function buildTable(r, fv) {
    const t = el("table"), thead = el("thead"), tr = el("tr");
    tr.appendChild(el("th", null, r.x_label));
    r.series.forEach((s) => tr.appendChild(el("th", null, s.name)));
    thead.appendChild(tr); t.appendChild(thead);
    const tb = el("tbody");
    r.labels.forEach((lab, i) => {
      const row = el("tr");
      row.appendChild(el("td", null, lab));
      r.series.forEach((s) => {
        const v = s.values[i];
        row.appendChild(el("td", v === null ? "sup" : "", v === null ? "<3 (oculto)" : fv(v)));
      });
      tb.appendChild(row);
    });
    t.appendChild(tb);
    return t;
  }

  function sizeOf(svgEl, defH) {
    const W = Math.max(280, Math.round(svgEl.getBoundingClientRect().width) || 640);
    const H = Math.max(160, Math.round(svgEl.getBoundingClientRect().height) || defH);
    svgEl.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svgEl.setAttribute("font-family", FONT);
    return [W, H];
  }
  const allValues = (r) => r.series.flatMap((s) => s.values).filter((v) => v !== null && v !== undefined);

  function xLabels(svgEl, labels, xOf, y, bw, compact) {
    if (compact) return;
    const rotate = labels.length > 8 || labels.some((l) => l.length * 6.5 > bw);
    labels.forEach((lab, i) => {
      const x = xOf(i);
      const t = svgText(trunc(lab, rotate ? 18 : Math.max(4, Math.floor(bw / 6.5))), rotate
        ? { x, y: y + 12, "text-anchor": "end", "font-size": 11.5, fill: MUTED, transform: `rotate(-35 ${x} ${y + 12})` }
        : { x, y: y + 18, "text-anchor": "middle", "font-size": 12, fill: MUTED });
      const tt = svg("title"); tt.textContent = lab; t.appendChild(tt);
      svgEl.appendChild(t);
    });
    return rotate;
  }

  function drawVBars(svgEl, r, fv, tipLine, compact, stacked, multicolor) {
    const [W, H] = sizeOf(svgEl, 400);
    const labels = r.labels, S = r.series, n = labels.length;
    const longLab = labels.some((l) => l.length > 8) || n > 8;
    const pl = compact ? 8 : 50, pr = compact ? 8 : 12, pt = compact ? 8 : 26, pb = compact ? 6 : (longLab ? 86 : 50);
    const iw = W - pl - pr, ih = H - pt - pb;
    const totals = labels.map((_, i) => S.reduce((a, s) => a + (s.values[i] || 0), 0));
    const max = Math.max(1e-9, ...(stacked ? totals : allValues(r)));
    const ticks = niceTicks(max), ymax = ticks[ticks.length - 1];
    const y = (v) => pt + ih - (v / ymax) * ih;
    if (!compact) yAxis(svgEl, ticks, pl, pr, W, y);
    const bw = iw / n, inner = Math.min(bw * 0.74, stacked ? 70 : 34 * S.length + 20);
    const single = S.length === 1;
    const colorBar = (si, li) => (single ? (multicolor && n <= CAT.length ? colorOf(li, labels[li]) : BAR_MAX) : colorOf(si, S[si].name));
    const showVals = !compact && (stacked ? n <= 24 : n * S.length <= 30);
    labels.forEach((lab, i) => {
      const gx = pl + bw * i + (bw - inner) / 2;
      if (stacked) {
        let acc = 0;
        S.forEach((s, si) => {
          const v = s.values[i]; if (!v) return;
          const y1 = y(acc + v), y0 = y(acc);
          const rect = svg("rect", { x: gx, y: y1, width: inner, height: Math.max(0, y0 - y1), fill: colorBar(si, i), stroke: "#fff", "stroke-width": 1.5, class: "mark" });
          bindTip(rect, lab, tipLine(s.name, v));
          svgEl.appendChild(rect); acc += v;
        });
        if (showVals) svgEl.appendChild(svgText(fv(totals[i]), { x: gx + inner / 2, y: y(totals[i]) - 7, "text-anchor": "middle", "font-size": 12, "font-weight": 700, fill: INK }));
      } else {
        const w = inner / S.length;
        S.forEach((s, si) => {
          const v = s.values[i];
          const x = gx + w * si;
          if (v === null) {
            if (!compact) svgEl.appendChild(svgText("<3", { x: x + w / 2, y: pt + ih - 6, "text-anchor": "middle", "font-size": 10, fill: MUTED }));
            return;
          }
          const top = y(v), h = pt + ih - top, rr = Math.min(5, (w - 2) / 2, h);
          const bx = x + (single ? 0 : 1), bwid = Math.max(1, w - (single ? 0 : 2));
          const d = h <= 0 ? "" : `M ${bx} ${pt + ih} V ${top + rr} Q ${bx} ${top} ${bx + rr} ${top} H ${bx + bwid - rr} Q ${bx + bwid} ${top} ${bx + bwid} ${top + rr} V ${pt + ih} Z`;
          const p = svg("path", { d, fill: colorBar(si, i), class: "mark" });
          bindTip(p, lab, tipLine(s.name, v));
          svgEl.appendChild(p);
          if (showVals) svgEl.appendChild(svgText(fv(v), { x: bx + bwid / 2, y: top - 6, "text-anchor": "middle", "font-size": S.length > 2 ? 10 : 12, "font-weight": 700, fill: INK }));
        });
      }
    });
    xLabels(svgEl, labels, (i) => pl + bw * i + bw / 2, pt + ih, bw, compact);
    if (!compact) svgEl.appendChild(svgText(r.x_label, { x: pl + iw / 2, y: H - 6, "text-anchor": "middle", "font-size": 12.5, fill: MUTED }));
  }

  function drawHBars(svgEl, r, fv, tipLine, compact, multicolor) {
    const labels = r.labels, S = r.series, n = labels.length;
    const rowH = compact ? Math.max(6, 120 / n) : Math.max(26, 12 + 16 * S.length);
    if (!compact) svgEl.style.height = Math.max(300, n * rowH + 60) + "px";
    const [W, H] = sizeOf(svgEl, 400);
    const maxChars = Math.min(26, Math.max(...labels.map((l) => l.length)));
    const pl = compact ? 6 : Math.min(220, 16 + maxChars * 7), pr = compact ? 6 : 56, pt = compact ? 6 : 10, pb = compact ? 6 : 34;
    const iw = W - pl - pr, ih = H - pt - pb, rh = ih / n;
    const max = Math.max(1e-9, ...allValues(r));
    const ticks = niceTicks(max), xmax = ticks[ticks.length - 1];
    const x = (v) => pl + (v / xmax) * iw;
    if (!compact) ticks.forEach((t) => {
      svgEl.appendChild(svg("line", { x1: x(t), x2: x(t), y1: pt, y2: pt + ih, stroke: GRID }));
      svgEl.appendChild(svgText(fmt(t), { x: x(t), y: H - 12, "text-anchor": "middle", "font-size": 11.5, fill: MUTED }));
    });
    const single = S.length === 1;
    labels.forEach((lab, i) => {
      const gy = pt + rh * i, inner = rh * 0.72, h = inner / S.length;
      if (!compact) {
        const t = svgText(trunc(lab, 26), { x: pl - 10, y: gy + rh / 2 + 4, "text-anchor": "end", "font-size": 12.5, fill: INK });
        const tt = svg("title"); tt.textContent = lab; t.appendChild(tt);
        svgEl.appendChild(t);
      }
      S.forEach((s, si) => {
        const v = s.values[i];
        const yy = gy + (rh - inner) / 2 + h * si;
        if (v === null) { if (!compact) svgEl.appendChild(svgText("<3", { x: pl + 6, y: yy + h / 2 + 4, "font-size": 10, fill: MUTED })); return; }
        const w = Math.max(0, x(v) - pl);
        const color = single ? (multicolor && n <= CAT.length ? colorOf(i, lab) : BAR_MAX) : colorOf(si, s.name);
        const rr = Math.min(5, (h - 2) / 2, w);
        const y0 = yy + (single ? 0 : 1), hh = Math.max(1, h - (single ? 0 : 2));
        const d = w <= 0 ? "" : `M ${pl} ${y0} H ${pl + w - rr} Q ${pl + w} ${y0} ${pl + w} ${y0 + rr} V ${y0 + hh - rr} Q ${pl + w} ${y0 + hh} ${pl + w - rr} ${y0 + hh} H ${pl} Z`;
        const p = svg("path", { d, fill: color, class: "mark" });
        bindTip(p, lab, tipLine(s.name, v));
        svgEl.appendChild(p);
        if (!compact) svgEl.appendChild(svgText(fv(v), { x: pl + w + 6, y: y0 + hh / 2 + 4, "font-size": S.length > 2 ? 10 : 12, "font-weight": 700, fill: INK }));
      });
    });
  }

  function drawLines(svgEl, r, fv, tipLine, compact) {
    const [W, H] = sizeOf(svgEl, 400);
    const labels = r.labels, S = r.series, n = labels.length;
    const pl = compact ? 8 : 50, pr = compact ? 8 : 18, pt = compact ? 8 : 24, pb = compact ? 8 : 54;
    const iw = W - pl - pr, ih = H - pt - pb, inset = compact ? 4 : 16;
    const max = Math.max(1e-9, ...allValues(r));
    const ticks = niceTicks(max), ymax = ticks[ticks.length - 1];
    const y = (v) => pt + ih - (v / ymax) * ih;
    const step = n > 1 ? (iw - inset * 2) / (n - 1) : 0;
    const x = (i) => (n > 1 ? pl + inset + step * i : pl + iw / 2);
    if (!compact) yAxis(svgEl, ticks, pl, pr, W, y);
    S.forEach((s, si) => {
      const c = S.length === 1 ? BAR_MAX : colorOf(si, s.name);
      let d = "", pen = false;
      s.values.forEach((v, i) => {
        if (v === null) { pen = false; return; }
        d += `${pen ? "L" : "M"} ${x(i).toFixed(1)} ${y(v).toFixed(1)} `; pen = true;
      });
      svgEl.appendChild(svg("path", { d, fill: "none", stroke: c, "stroke-width": compact ? 2 : 2.5, "stroke-linejoin": "round", "stroke-linecap": "round" }));
      if (!compact) s.values.forEach((v, i) => {
        if (v === null) return;
        const dot = svg("circle", { cx: x(i), cy: y(v), r: 4.5, fill: "#fff", stroke: c, "stroke-width": 2.5, class: "mark" });
        bindTip(dot, labels[i], tipLine(s.name, v));
        svgEl.appendChild(dot);
      });
    });
    if (!compact && S.length === 1) {
      const vals = S[0].values, mx = Math.max(...vals.filter((v) => v !== null)), i = vals.indexOf(mx);
      if (i >= 0) svgEl.appendChild(svgText(fv(mx), { x: x(i), y: y(mx) - 12, "text-anchor": "middle", "font-size": 12.5, "font-weight": 700, fill: INK }));
    }
    if (!compact) {
      const every = Math.ceil(n / Math.max(1, Math.floor(iw / 64)));
      labels.forEach((lab, i) => { if (i % every === 0 || i === n - 1) svgEl.appendChild(svgText(trunc(lab, 12), { x: x(i), y: pt + ih + 20, "text-anchor": "middle", "font-size": 12, fill: MUTED })); });
      svgEl.appendChild(svgText(r.x_label, { x: pl + iw / 2, y: H - 8, "text-anchor": "middle", "font-size": 12.5, fill: MUTED }));
    }
  }

  function drawDonutChart(svgEl, legendEl, r, fv, compact) {
    const [W, H] = sizeOf(svgEl, 400);
    const s = r.series[0], vals = s.values.map((v) => v || 0);
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    const R = Math.min(W, H) / 2 - (compact ? 4 : 16), rin = R * 0.62, cx = W / 2, cy = H / 2;
    let a0 = -Math.PI / 2;
    r.labels.forEach((lab, i) => {
      const v = vals[i]; if (!v) return;
      const a1 = a0 + (v / total) * Math.PI * 2;
      const c = colorOf(i, lab);
      const p = svg("path", { d: arc(cx, cy, R, rin, a0, a1), fill: c, stroke: "#fff", "stroke-width": 2, class: "mark" });
      bindTip(p, lab, `${fv(v)} · ${fmt((v / total) * 100, 1)} % del total`);
      svgEl.appendChild(p);
      a0 = a1;
      if (legendEl) {
        const li = el("li"), sw = el("span", "sw");
        sw.style.background = c;
        li.append(sw, el("span", null, `${lab} · ${fv(v)} (${fmt((v / total) * 100)} %)`));
        legendEl.appendChild(li);
      }
    });
    if (!compact) {
      svgEl.appendChild(svgText(fmt(r.pct ? r.total : total, 0), { x: cx, y: cy + 8, "text-anchor": "middle", "font-size": 30, "font-weight": 800, fill: INK }));
      svgEl.appendChild(svgText("registros", { x: cx, y: cy + 28, "text-anchor": "middle", "font-size": 12, fill: MUTED }));
    }
  }

  function drawHeat(svgEl, r, fv, compact) {
    const rows = r.labels, cols = r.series.map((s) => s.name);
    const cellH = compact ? 0 : 34;
    if (!compact) svgEl.style.height = Math.max(260, rows.length * cellH + 110) + "px";
    const [W, H] = sizeOf(svgEl, 400);
    const maxChars = Math.min(24, Math.max(...rows.map((l) => l.length)));
    const pl = compact ? 4 : Math.min(200, 16 + maxChars * 7), pt = compact ? 4 : 70, pr = compact ? 4 : 10, pb = compact ? 4 : 30;
    const cw = (W - pl - pr) / cols.length, ch = (H - pt - pb) / rows.length;
    const max = Math.max(1e-9, ...allValues(r));
    const ramp = ["#f1f8f5", "#d6ece2", "#bfe0d0", "#a8d4b9", "#8cc3a8", "#70af9a", "#56998a", "#3f8c7c", "#2e7d6f", "#23675b", "#1b5248"];
    if (!compact) cols.forEach((c, j) => {
      const x = pl + cw * j + cw / 2;
      const t = svgText(trunc(c, 16), cols.length > 5
        ? { x, y: pt - 8, "font-size": 11.5, fill: INK, "text-anchor": "start", transform: `rotate(-35 ${x} ${pt - 8})` }
        : { x, y: pt - 10, "font-size": 12, fill: INK, "text-anchor": "middle", "font-weight": 600 });
      svgEl.appendChild(t);
    });
    rows.forEach((lab, i) => {
      if (!compact) svgEl.appendChild(svgText(trunc(lab, 24), { x: pl - 10, y: pt + ch * i + ch / 2 + 4, "text-anchor": "end", "font-size": 12.5, fill: INK }));
      r.series.forEach((s, j) => {
        const v = s.values[i];
        const k = v === null ? -1 : Math.round((v / max) * (ramp.length - 1));
        const fill = v === null ? "#eef1f0" : ramp[Math.max(0, k)];
        const rect = svg("rect", { x: pl + cw * j + 1, y: pt + ch * i + 1, width: Math.max(1, cw - 2), height: Math.max(1, ch - 2), rx: compact ? 1 : 6, fill, class: "mark" });
        bindTip(rect, `${lab} · ${s.name}`, v === null ? "Oculto (menos de 3 personas)" : fv(v));
        svgEl.appendChild(rect);
        if (!compact && cw > 34) svgEl.appendChild(svgText(v === null ? "<3" : fv(v), {
          x: pl + cw * j + cw / 2, y: pt + ch * i + ch / 2 + 4, "text-anchor": "middle", "font-size": 11.5,
          "font-weight": 600, fill: v === null ? MUTED : (k >= 6 ? "#ffffff" : INK) }));
      });
    });
    if (!compact) svgEl.appendChild(svgText(`Filas: ${r.x_label} · Columnas: ${r.series_label || ""}`, { x: pl, y: H - 8, "font-size": 12, fill: MUTED }));
  }

  /* =====================================================================
     Constructor
     ===================================================================== */
  const B = { sheet: 0, chart: "bar", x: "", y: "count", agg: "mean", pct: false, series: "", filters: [],
    top: 0, order: "", title: "", titleEdited: false, result: null, req: 0, table: false };

  function builderSheets() { return [...new Set(selectedCols().map((c) => c.sheetIdx))]; }

  function resetBuilder() {
    const sh = builderSheets();
    B.sheet = sh[0] || 0;
    const cols = sheetCols(B.sheet);
    const pick = cols.find((c) => c.kind === "cat" && /diagn|nivel|ciudad|provincia|estado/i.test(c.name)) || cols.find((c) => c.kind === "cat") || cols[0];
    Object.assign(B, { chart: "bar", x: pick ? pick.key : "", y: "count", agg: "mean", pct: false, series: "", filters: [],
      top: 0, order: "", title: "", titleEdited: false, result: null, table: false });
  }

  function fillSelect(sel, items, value) {
    clear(sel);
    items.forEach(([v, t]) => sel.appendChild(new Option(t, v)));
    sel.value = value;
    if (sel.value !== value && items.length) sel.value = items[0][0];
    return sel.value;
  }

  function syncBuilderUI() {
    const sheets = builderSheets();
    $("#fSheetWrap").hidden = sheets.length < 2;
    fillSelect($("#bSheet"), sheets.map((si) => [String(si), state.data.sheets[si].name]), String(B.sheet));
    const cols = sheetCols(B.sheet);
    // tipos de gráfico
    const box = $("#bTypes"); clear(box);
    CHART_TYPES.forEach(([id, label]) => {
      const b = el("button", "ctype"); b.type = "button";
      b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(B.chart === id));
      b.append(chartIcon(id), el("span", null, label));
      b.addEventListener("click", () => { touch(); B.chart = id; syncBuilderUI(); runBuilder(); });
      box.appendChild(b);
    });
    B.x = fillSelect($("#bX"), cols.map((c) => [c.key, c.name + kindHint(c)]), B.x);
    const nums = cols.filter((c) => c.kind === "num" || c.kind === "ord");
    B.y = fillSelect($("#bY"), [["count", "Cantidad de registros"], ...nums.map((c) => [c.key, c.name])], B.y);
    $("#bAggWrap").hidden = B.y === "count";
    $("#bAgg").value = B.agg;
    const pctOk = B.y === "count" || B.agg === "sum";
    $("#bPctWrap").classList.toggle("disabled", !pctOk);
    if (!pctOk) B.pct = false;
    $("#bPct").checked = B.pct;
    const noSeries = B.chart === "donut";
    $("#bSeriesWrap").hidden = noSeries;
    if (noSeries) B.series = "";
    B.series = fillSelect($("#bSeries"), [["", "(Ninguno)"], ...cols.filter((c) => c.key !== B.x).map((c) => [c.key, c.name + kindHint(c)])], B.series);
    $("#bTop").value = String(B.top);
    $("#bOrder").value = B.order;
    renderFilters();
    updateTitle();
  }

  function filterDesc() {
    return B.filters.map((f) => {
      const c = colByKey(f.col); if (!c) return "";
      const OPS = { gte: "≥", gt: ">", lte: "≤", lt: "<", eq: "=", between: "entre" };
      if (c.kind === "cat" || c.kind === "ord") {
        if (!f.values || !f.values.length) return "";
        const vs = f.values.length > 3 ? `${f.values.slice(0, 3).join(", ")}…` : f.values.join(", ");
        return `${c.name} ${f.op === "not_in" ? "no es" : "es"} ${vs}`;
      }
      if (f.value === "" || f.value === undefined) return "";
      if (c.kind === "date") return f.op === "between" ? `${c.name} del ${f.value} al ${f.value2 || "…"}` : `${c.name} ${f.op === "gte" ? "desde" : "hasta"} ${f.value}`;
      return f.op === "between" ? `${c.name} entre ${f.value} y ${f.value2 || "…"}` : `${c.name} ${OPS[f.op] || ""} ${f.value}`;
    }).filter(Boolean);
  }

  function autoTitle() {
    const x = colByKey(B.x), s = colByKey(B.series), y = colByKey(B.y);
    if (!x) return "Gráfico";
    const measure = B.pct ? "Porcentaje de registros" : B.y === "count" ? "Cantidad de registros" : `${AGG_LBL[B.agg]} de ${lower1(y ? y.name : "")}`;
    let t = `${measure} por ${lower1(x.name)}`;
    if (s && B.chart !== "donut") t += ` y ${lower1(s.name)}`;
    if (B.top) t = `Top ${B.top} · ` + t;
    return t;
  }
  function updateTitle() {
    if (!B.titleEdited) B.title = autoTitle();
    $("#bTitle").value = B.title;
    $("#pTitle").textContent = B.title;
    const fd = filterDesc();
    $("#pSub").textContent = fd.length ? `Filtros: ${fd.join(" · ")}` : "Sin filtros · todos los registros";
  }

  /* ---------- Filtros ---------- */
  const OPS_BY_KIND = {
    cat: [["in", "es"], ["not_in", "no es"]],
    ord: [["in", "es"], ["not_in", "no es"]],
    num: [["gte", "≥ (desde)"], ["gt", "> (más de)"], ["lte", "≤ (hasta)"], ["lt", "< (menos de)"], ["eq", "= (igual)"], ["between", "entre"]],
    date: [["gte", "desde"], ["lte", "hasta"], ["between", "entre"]],
  };
  function newFilter(colKey) {
    const c = colByKey(colKey);
    return { col: colKey, op: OPS_BY_KIND[c.kind][0][0], values: [], value: "", value2: "" };
  }
  function renderFilters() {
    const box = $("#bFilters"); clear(box);
    const cols = sheetCols(B.sheet);
    B.filters = B.filters.filter((f) => cols.some((c) => c.key === f.col));
    B.filters.forEach((f, idx) => {
      const c = colByKey(f.col);
      const row = el("div", "filter");
      const sc = el("select"); sc.setAttribute("aria-label", "Columna del filtro");
      fillSelect(sc, cols.map((k) => [k.key, k.name]), f.col);
      sc.addEventListener("change", () => { B.filters[idx] = newFilter(sc.value); renderFilters(); changed(); });
      const so = el("select"); so.setAttribute("aria-label", "Condición");
      fillSelect(so, OPS_BY_KIND[c.kind], f.op);
      so.addEventListener("change", () => { f.op = so.value; renderFilters(); changed(); });
      const top = el("div", "frow"); top.append(sc, so);
      row.appendChild(top);
      if (c.kind === "cat" || c.kind === "ord") row.appendChild(multiSelect(c, f));
      else {
        const type = c.kind === "date" ? "date" : "number";
        const mk = (prop, ph) => {
          const i = el("input"); i.type = type; i.value = f[prop] || ""; i.placeholder = ph;
          if (type === "number") { i.step = "any"; if (c.min !== undefined) i.min = c.min; if (c.max !== undefined) i.max = c.max; }
          else { if (c.min) i.min = c.min; if (c.max) i.max = c.max; }
          i.addEventListener("input", () => { f[prop] = i.value; changed(); });
          return i;
        };
        const vr = el("div", f.op === "between" ? "frow" : "");
        vr.appendChild(mk("value", c.kind === "num" ? `ej. ${c.min ?? ""}–${c.max ?? ""}` : ""));
        if (f.op === "between") vr.appendChild(mk("value2", "hasta"));
        row.appendChild(vr);
      }
      const del = el("button", "fdel", "×"); del.type = "button"; del.title = "Quitar filtro"; del.setAttribute("aria-label", "Quitar filtro");
      del.addEventListener("click", () => { B.filters.splice(idx, 1); renderFilters(); changed(); });
      row.appendChild(del);
      box.appendChild(row);
    });
  }
  function multiSelect(c, f) {
    const d = el("details", "multi");
    const sum = el("summary"); const st = el("span"); sum.appendChild(st); d.appendChild(sum);
    const upd = () => { st.textContent = !f.values.length ? "Elegir valores…" : f.values.length <= 3 ? f.values.join(", ") : `${f.values.length} seleccionados`; };
    upd();
    const pop = el("div", "multi-pop");
    const q = el("input"); q.type = "search"; q.placeholder = "Buscar…"; q.maxLength = 40;
    const tools = el("div", "multi-tools");
    const all = el("button", null, "Seleccionar todo"); all.type = "button";
    const none = el("button", null, "Limpiar"); none.type = "button";
    tools.append(all, none);
    const list = el("div", "multi-list");
    const values = c.values || [];
    const boxes = values.map((v) => {
      const lab = el("label"); const cb = el("input"); cb.type = "checkbox"; cb.checked = f.values.includes(v);
      cb.addEventListener("change", () => {
        f.values = values.filter((x, i) => boxes[i].cb.checked); upd(); changed();
      });
      lab.append(cb, el("span", null, v)); list.appendChild(lab);
      return { lab, cb, v };
    });
    q.addEventListener("input", () => { const t = q.value.toLowerCase(); boxes.forEach((b) => { b.lab.hidden = !b.v.toLowerCase().includes(t); }); });
    all.addEventListener("click", () => { boxes.forEach((b) => { if (!b.lab.hidden) b.cb.checked = true; }); f.values = values.filter((x, i) => boxes[i].cb.checked); upd(); changed(); });
    none.addEventListener("click", () => { boxes.forEach((b) => { b.cb.checked = false; }); f.values = []; upd(); changed(); });
    pop.append(q, tools, list); d.appendChild(pop);
    d.addEventListener("toggle", () => { if (d.open) q.focus(); });
    return d;
  }
  document.addEventListener("click", (e) => { $$("details.multi[open]").forEach((d) => { if (!d.contains(e.target)) d.open = false; }); });

  /* ---------- Eventos del constructor ---------- */
  // Si el título vino de una idea y el usuario cambia algo, vuelve a generarse solo
  function touch() { if (B.ideaTitle) { B.ideaTitle = false; B.titleEdited = false; } }
  function changed() { touch(); updateTitle(); runBuilder(); }
  $("#bSheet").addEventListener("change", (e) => { touch(); B.sheet = Number(e.target.value); B.filters = []; const c = sheetCols(B.sheet); B.x = c[0] ? c[0].key : ""; B.series = ""; B.y = "count"; syncBuilderUI(); runBuilder(); });
  $("#bX").addEventListener("change", (e) => { touch(); B.x = e.target.value; if (B.series === B.x) B.series = ""; syncBuilderUI(); runBuilder(); });
  $("#bY").addEventListener("change", (e) => { touch(); B.y = e.target.value; syncBuilderUI(); runBuilder(); });
  $("#bAgg").addEventListener("change", (e) => { touch(); B.agg = e.target.value; syncBuilderUI(); runBuilder(); });
  $("#bPct").addEventListener("change", (e) => { B.pct = e.target.checked; changed(); });
  $("#bSeries").addEventListener("change", (e) => { B.series = e.target.value; changed(); });
  $("#bTop").addEventListener("change", (e) => { B.top = Number(e.target.value) || 0; changed(); });
  $("#bOrder").addEventListener("change", (e) => { B.order = e.target.value; changed(); });
  $("#bTitle").addEventListener("input", (e) => { B.ideaTitle = false; B.title = e.target.value.slice(0, 90); B.titleEdited = !!B.title.trim(); if (!B.titleEdited) B.title = autoTitle(); $("#pTitle").textContent = B.title; });
  $("#bAddFilter").addEventListener("click", () => {
    const cols = sheetCols(B.sheet); if (!cols.length) return;
    if (B.filters.length >= 10) return toast("Máximo 10 filtros.", true);
    const used = new Set(B.filters.map((f) => f.col));
    const c = cols.find((k) => !used.has(k.key) && k.key !== B.x) || cols[0];
    B.filters.push(newFilter(c.key)); renderFilters();
    const last = $$("#bFilters .filter").pop(); const m = last && last.querySelector("details"); if (m) m.open = true;
  });

  function builderQuery() {
    return {
      sheet: B.sheet, chart: B.chart, x: B.x, y: B.y, agg: B.agg, pct: B.pct, series: B.series || null,
      top: B.top, order: B.order || null,
      filters: B.filters.map((f) => ({ col: f.col, op: f.op, values: f.values, value: f.value, value2: f.value2 })),
    };
  }
  const builderTarget = () => ({ svgEl: $("#pChart"), legendEl: $("#pLegend"), tableEl: $("#pTableBox"), emptyEl: $("#pEmpty") });

  let bT;
  function runBuilder() {
    clearTimeout(bT);
    bT = setTimeout(async () => {
      if (!B.x) return;
      if (B.chart === "heatmap" && !B.series) {
        B.result = null;
        renderChart(builderTarget(), { empty: true, labels: [], message: "El mapa de calor cruza dos columnas: elige una en «Dividir por»." });
        $("#pNotes").textContent = "";
        return;
      }
      const id = ++B.req;
      $("#pLoading").hidden = false;
      try {
        const r = await api("/api/query", builderQuery());
        if (id !== B.req) return;
        B.result = r;
        drawBuilder();
      } catch (err) {
        if (id !== B.req) return;
        B.result = null;
        renderChart(builderTarget(), { empty: true, labels: [], message: String(err.message || err) });
        $("#pNotes").textContent = "";
      } finally {
        if (id === B.req) $("#pLoading").hidden = true;
      }
    }, 220);
  }
  function notesFor(r) {
    if (!r || r.empty) return "";
    const parts = [`${fmt(r.total)} registros analizados`];
    if (r.filtered_out) parts.push(`${fmt(r.filtered_out)} excluidos por los filtros`);
    if (r.hidden_x) parts.push(`${r.hidden_x} grupos fuera del Top`);
    if (r.suppressed) parts.push(`${r.suppressed} celdas con menos de ${state.data.policy.min_group} personas ocultas por privacidad`);
    return parts.join(" · ");
  }
  function drawBuilder() {
    const r = B.result;
    renderChart(builderTarget(), r, { chart: B.table ? "table" : B.chart });
    $("#pNotes").textContent = notesFor(r);
    $("#pTable").textContent = B.table ? "Ver gráfico" : "Ver tabla";
  }
  $("#pTable").addEventListener("click", () => { B.table = !B.table; if (B.chart === "table") B.table = false; drawBuilder(); });
  $("#pExport").addEventListener("click", () => {
    if (!B.result || B.result.empty) return toast("No hay gráfico para exportar.", true);
    if (B.chart === "table" || B.table) return toast("Cambia a vista de gráfico para exportar la imagen.", true);
    exportSvg($("#pChart"), B.title, $("#pSub").textContent);
  });
  $("#pPin").addEventListener("click", () => {
    if (!B.result || B.result.empty) return toast("No hay gráfico para guardar.", true);
    state.board.push({ id: Date.now(), cfg: JSON.parse(JSON.stringify({ ...B, result: null, req: 0 })), result: B.result,
      title: B.title, sub: $("#pSub").textContent });
    $("#boardCount").textContent = state.board.length;
    toast("Gráfico agregado a tu tablero.");
  });

  function loadConfig(cfg) {
    Object.assign(B, { chart: "bar", y: "count", agg: "mean", pct: false, series: "", filters: [], top: 0, order: "",
      title: "", titleEdited: false, ideaTitle: false, table: false }, JSON.parse(JSON.stringify(cfg)));
    B.filters = (B.filters || []).map((f) => ({ values: [], value: "", value2: "", ...f }));
    showPane("builder");
  }

  /* =====================================================================
     Ideas de análisis (propuestas automáticas según las columnas)
     ===================================================================== */
  const RX = {
    age: /\bedad\b|\bage\b|años/i,
    loc: /provincia|ciudad|cant[oó]n|parroquia|regi[oó]n|zona|sector|localidad|comunidad|procedencia|residencia|pa[ií]s|lugar|instituci|centro|unidad/i,
    diag: /diagn|enfermedad|patolog|antecedente|nivel|riesgo|resultado|clasif|estado|condici|tipo|categor/i,
    sex: /sexo|g[eé]nero/i,
  };
  function ideasFor(si) {
    const cols = sheetCols(si);
    const cats = cols.filter((c) => c.kind === "cat" || c.kind === "ord");
    const nums = cols.filter((c) => c.kind === "num");
    const dates = cols.filter((c) => c.kind === "date");
    const age = nums.find((c) => RX.age.test(c.name));
    const sex = cats.find((c) => RX.sex.test(c.name));
    const locs = cats.filter((c) => RX.loc.test(c.name));
    const loc = locs.sort((a, b) => (b.card || 0) - (a.card || 0))[0];
    const diag = cats.find((c) => RX.diag.test(c.name) && c !== sex && !locs.includes(c)) || cats.find((c) => c !== sex && !locs.includes(c));
    const measure = nums.find((c) => c !== age);
    const out = [];
    const add = (tag, title, desc, cfg) => {
      const key = JSON.stringify(cfg);
      if (out.some((o) => o.key === key)) return;
      out.push({ tag, title, desc, key, cfg: { sheet: si, ...cfg } });
    };
    const n = (c) => lower1(c.name);
    if (age && loc && age.max >= 60) {
      const male = sex && (sex.values || []).find((v) => /^(mascul|hombre|var[oó]n)/i.test(v));
      const filters = [{ col: age.key, op: "gte", value: "60" }];
      if (male) filters.push({ col: sex.key, op: "in", values: [male] });
      add("Top 10", `Top 10 por ${n(loc)}: ${male ? "hombres" : "personas"} de 60 años o más`,
        "¿Dónde se concentran los adultos mayores? Ejemplo de filtro por edad y sexo.",
        { chart: "barh", x: loc.key, y: "count", filters, top: 10, order: "desc" });
    }
    if (loc && diag) add("Cruce", `${diag.name} en cada ${n(loc)} (Top 10)`, "Compara cómo se reparte cada categoría en cada lugar.",
      { chart: "stacked", x: loc.key, series: diag.key, top: 10, order: "desc" });
    if (age && sex) add("Población", `Grupos de ${n(age)} por ${n(sex)}`, "Perfil de la población: cuántas personas hay en cada rango y sexo.",
      { chart: "bar", x: age.key, series: sex.key });
    if (measure && (diag || sex)) add("Comparación", `Promedio de ${n(measure)} por ${n(diag || sex)}`, "Compara un valor clínico entre grupos.",
      { chart: "bar", x: (diag || sex).key, y: measure.key, agg: "mean", order: "desc" });
    if (dates[0]) {
      const ser = sex && (sex.values || []).length <= 4 ? sex : null;
      add("Tendencia", `Registros por mes${ser ? ` según ${n(ser)}` : ""}`, "Evolución en el tiempo: ¿cuándo hubo más atenciones?",
        { chart: "line", x: dates[0].key, ...(ser ? { series: ser.key } : {}) });
    }
    if (diag && (age || cats.find((c) => c !== diag))) {
      const other = age || cats.find((c) => c !== diag && c !== loc) || cats.find((c) => c !== diag);
      add("Relación", `Relación entre ${n(diag)} y ${n(other)}`, "Mapa de calor: los tonos más oscuros muestran dónde hay más casos.",
        { chart: "heatmap", x: diag.key, series: other.key });
    }
    const pieCol = [diag, sex, ...cats].find((c) => c && (c.values || []).length >= 2 && (c.values || []).length <= 8);
    if (pieCol) add("Composición", `Composición de ${n(pieCol)}`, "Qué parte del total representa cada grupo.", { chart: "donut", x: pieCol.key });
    if (loc && age) add("Comparación", `Edad promedio por ${n(loc)} (Top 10)`, "¿En qué lugares la población atendida es mayor?",
      { chart: "barh", x: loc.key, y: age.key, agg: "mean", top: 10, order: "desc" });
    if (loc && measure) add("Comparación", `Promedio de ${n(measure)} por ${n(loc)} (Top 10)`, "Lugares con valores más altos.",
      { chart: "barh", x: loc.key, y: measure.key, agg: "mean", top: 10, order: "desc" });
    // Relleno genérico si hay pocas columnas reconocibles
    for (let i = 0; i < cats.length && out.length < 9; i++) {
      for (let j = 0; j < cats.length && out.length < 9; j++) {
        if (i !== j && (cats[j].values || []).length <= 6) add("Cruce", `${cats[i].name} según ${n(cats[j])}`, "Barras apiladas para comparar dos columnas.",
          { chart: "stacked", x: cats[i].key, series: cats[j].key, top: 10 });
      }
    }
    nums.forEach((c) => { if (out.length < 9) add("Distribución", `Distribución de ${n(c)}`, "Cuántos registros caen en cada rango.", { chart: "bar", x: c.key }); });
    return out;
  }
  function allIdeas() {
    const sheets = builderSheets().sort((a, b) => sheetCols(b).length - sheetCols(a).length);
    return sheets.flatMap((si) => ideasFor(si)).slice(0, 12);
  }

  let ideasDrawn = "";
  function renderIdeas() {
    const ideas = allIdeas();
    const sig = JSON.stringify(ideas.map((i) => i.key)) + state.file;
    const grid = $("#ideasGrid");
    if (sig === ideasDrawn && grid.childElementCount) return;
    ideasDrawn = sig;
    clear(grid);
    if (!ideas.length) { grid.appendChild(el("p", "muted-sm", "Selecciona más columnas en el paso 2 para recibir ideas.")); return; }
    const multiSheet = builderSheets().length > 1;
    ideas.forEach((idea, i) => {
      const card = el("button", "idea"); card.type = "button";
      card.style.animationDelay = `${i * 40}ms`;
      const top = el("div", "idea-top");
      const tag = el("span", "idea-tag", idea.tag + (multiSheet ? ` · ${state.data.sheets[idea.cfg.sheet].name}` : ""));
      const ic = el("span", "idea-ic"); ic.appendChild(chartIcon(idea.cfg.chart));
      top.append(tag, ic);
      const mini = svg("svg", { class: "chart-svg idea-svg", role: "img", "aria-hidden": "true" });
      mini.style.height = "120px";
      card.append(top, el("h3", null, idea.title), el("p", null, idea.desc), mini, el("span", "idea-go", "Abrir en el constructor →"));
      card.addEventListener("click", () => loadConfig({ ...idea.cfg, title: idea.title, titleEdited: true, ideaTitle: true }));
      grid.appendChild(card);
      const q = { sheet: idea.cfg.sheet, chart: idea.cfg.chart, x: idea.cfg.x, y: idea.cfg.y || "count", agg: idea.cfg.agg || "count",
        series: idea.cfg.series || null, top: idea.cfg.top || 0, order: idea.cfg.order || null, pct: false, filters: idea.cfg.filters || [] };
      api("/api/query", q).then((r) => renderChart({ svgEl: mini }, r, { compact: true })).catch(() => { mini.remove(); });
    });
  }
  function example() {
    const ideas = allIdeas();
    const ex = ideas.find((i) => i.tag === "Top 10") || ideas[0];
    if (!ex) return toast("No hay columnas suficientes para el ejemplo.", true);
    loadConfig({ ...ex.cfg, title: ex.title, titleEdited: true, ideaTitle: true });
    toast("Ejemplo cargado: revisa los filtros a la izquierda.");
  }
  $("#exampleBtn").addEventListener("click", example);
  $("#helpExample").addEventListener("click", () => { $("#helpCard").hidden = true; example(); });
  $$("[data-help]").forEach((b) => b.addEventListener("click", () => {
    if (state.pane !== "builder") showPane("builder");
    $("#helpCard").hidden = false;
    $("#helpCard").scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  $("#helpClose").addEventListener("click", () => { $("#helpCard").hidden = true; });

  /* =====================================================================
     Mi tablero
     ===================================================================== */
  function renderBoard() {
    const grid = $("#boardGrid"); clear(grid);
    $("#boardEmpty").hidden = state.board.length > 0;
    $("#boardCount").textContent = state.board.length;
    state.board.forEach((item, idx) => {
      const card = el("article", "card board-card");
      const head = el("header");
      const tx = el("div"); tx.append(el("h3", null, item.title), el("p", "chart-sub", item.sub));
      const act = el("div", "bc-actions");
      const bEdit = el("button", null, "Editar"), bExp = el("button", null, "PNG"), bDel = el("button", "del", "Quitar");
      [bEdit, bExp, bDel].forEach((b) => { b.type = "button"; });
      act.append(bEdit, bExp, bDel); head.append(tx, act);
      const legend = el("ul", "legend-row");
      const s = svg("svg", { class: "chart-svg", role: "img" });
      const tbl = el("div", "chart-table"); tbl.hidden = true;
      const empty = el("div", "chart-empty"); empty.hidden = true;
      card.append(head, legend, s, tbl, empty, el("p", "chart-notes", notesFor(item.result)));
      grid.appendChild(card);
      renderChart({ svgEl: s, legendEl: legend, tableEl: tbl, emptyEl: empty }, item.result, { chart: item.cfg.chart });
      bEdit.addEventListener("click", () => loadConfig(item.cfg));
      bExp.addEventListener("click", () => (item.cfg.chart === "table" ? toast("Las tablas no se exportan como imagen.", true) : exportSvg(s, item.title, item.sub)));
      bDel.addEventListener("click", () => { state.board.splice(idx, 1); renderBoard(); });
    });
  }

  /* ---------------- menú móvil / resize ---------------- */
  const sidebar = $("#sidebar"), menuBtn = $("#menuBtn");
  menuBtn.addEventListener("click", () => {
    const open = sidebar.classList.toggle("open");
    menuBtn.setAttribute("aria-expanded", String(open));
  });
  let rT;
  window.addEventListener("resize", () => {
    clearTimeout(rT);
    rT = setTimeout(() => {
      if (state.step !== 4) return;
      if (state.pane === "view") renderView();
      else if (state.pane === "builder" && B.result) drawBuilder();
      else if (state.pane === "board") renderBoard();
    }, 150);
  });

  go(1);
})();
