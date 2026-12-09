const API_BASE_URL = import.meta.env.VITE_API_URL?.replace(/\/$/, '') || '';

async function parseErrorResponse(response) {
  try {
    const data = await response.json();
    if (typeof data?.detail === 'string') {
      return data.detail;
    }
    if (Array.isArray(data?.detail)) {
      return data.detail.map((d) => d.msg || JSON.stringify(d)).join(', ');
    }
  } catch {
    // Ignore JSON parse errors
  }
  return `Error del servidor (${response.status})`;
}

// v6 · Varios análisis: cada uno tiene su sesión en el servidor. Si una deja de
// existir (expiró), se avisa a quien escuche para que solo ese análisis pida
// volver a cargar su archivo.
const expiredListeners = new Set();

export function onSessionExpired(listener) {
  expiredListeners.add(listener);
  return () => expiredListeners.delete(listener);
}

export async function fetchSessionStatus(fileId) {
  const response = await fetch(`${API_BASE_URL}/api/excel/session/${encodeURIComponent(fileId)}`);
  if (!response.ok) {
    throw new Error(await parseErrorResponse(response));
  }
  return response.json();
}

/** Resumen de un archivo cuya sesión sigue viva (el mismo de la carga), o null si ya expiró. */
export async function fetchSessionSummary(fileId) {
  const response = await fetch(`${API_BASE_URL}/api/excel/session/${encodeURIComponent(fileId)}/summary`);
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(await parseErrorResponse(response));
  }
  return response.json();
}

/** Libera la sesión de un archivo al cerrar su análisis. Si falla, expira sola. */
export function closeSession(fileId) {
  if (!fileId) return Promise.resolve();
  return fetch(`${API_BASE_URL}/api/excel/session/${encodeURIComponent(fileId)}`, { method: 'DELETE', keepalive: true })
    .then(() => undefined)
    .catch(() => undefined);
}

// Un 404 puede ser «sesión expirada» o «esa columna no existe»: se confirma con el servidor
function checkMissingSession(response, fileId) {
  if (response.status !== 404 || !fileId || expiredListeners.size === 0) return;
  fetchSessionStatus(fileId)
    .then((status) => {
      if (status.active === false) expiredListeners.forEach((listener) => listener(fileId));
    })
    .catch(() => undefined);
}

export async function uploadExcel(file) {
  const formData = new FormData();
  formData.append('file', file);

  // No establecer Content-Type manualmente para que el navegador agregue el boundary correcto
  const response = await fetch(`${API_BASE_URL}/api/excel/inspect`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    throw new Error(await parseErrorResponse(response));
  }

  return response.json();
}

export async function fetchPreview(fileId, selections, limit = 50, offset = 0) {
  const response = await fetch(`${API_BASE_URL}/api/excel/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      file_id: fileId,
      selections,
      limit,
      offset,
    }),
  });

  if (!response.ok) {
    checkMissingSession(response, fileId);
    throw new Error(await parseErrorResponse(response));
  }

  return response.json();
}

export async function fetchChartData(payload) {
  const response = await fetch(`${API_BASE_URL}/api/excel/chart`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    checkMissingSession(response, payload?.file_id);
    throw new Error(await parseErrorResponse(response));
  }

  return response.json();
}

// v6 · Columnas ocultas por defecto: sin cambios devuelve su estado; con cambios
// habilita o vuelve a ocultar ([{ column_id, visible }]). Mostrar columnas que
// identifican a personas exige confirmIdentity (confirmación reforzada del usuario).
export async function fetchHiddenColumns(fileId, changes = [], confirmIdentity = false) {
  const response = await fetch(`${API_BASE_URL}/api/excel/hidden-columns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file_id: fileId, changes, confirm_identity: confirmIdentity }),
  });

  if (!response.ok) {
    checkMissingSession(response, fileId);
    throw new Error(await parseErrorResponse(response));
  }

  return response.json();
}

// v3 · Constructor de gráficos tipo Power BI (X, Y, dividir por, filtros, Top N)
export async function fetchQuery(payload, signal) {
  const response = await fetch(`${API_BASE_URL}/api/excel/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    checkMissingSession(response, payload?.file_id);
    throw new Error(await parseErrorResponse(response));
  }

  return response.json();
}
