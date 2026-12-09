export async function request(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  })
  if (!res.ok) {
    let msg = 'Error en la solicitud'
    try {
      const data = await res.json()
      msg = data.error || msg
    } catch { /* noop */ }
    throw new Error(msg)
  }
  if (res.status === 204) return null
  return res.json()
}

function fileNameFromDisposition(disposition, fallback) {
  if (!disposition) return fallback
  const utf8 = disposition.match(/filename\*=UTF-8''([^;]+)/i)
  if (utf8?.[1]) {
    try { return decodeURIComponent(utf8[1]) } catch { return utf8[1] }
  }
  const simple = disposition.match(/filename="?([^";]+)"?/i)
  return simple?.[1] || fallback
}

export async function descargar(path, fallbackName) {
  const res = await fetch(path)
  if (!res.ok) {
    let msg = 'No se pudo descargar el archivo'
    try {
      const data = await res.json()
      msg = data.error || msg
    } catch { /* noop */ }
    throw new Error(msg)
  }
  const blob = await res.blob()
  const nombre = fileNameFromDisposition(res.headers.get('Content-Disposition'), fallbackName)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
  return nombre
}

export const api = {
  listarCriterios: () => request('/api/criterios'),
  crearCriterio: (texto) => request('/api/criterios', { method: 'POST', body: JSON.stringify({ texto }) }),
  actualizarCriterio: (id, texto) => request(`/api/criterios/${id}`, { method: 'PUT', body: JSON.stringify({ texto }) }),
  eliminarCriterio: (id) => request(`/api/criterios/${id}`, { method: 'DELETE' }),
  moverCriterio: (id, direccion) => request(`/api/criterios/${id}/mover`, { method: 'PUT', body: JSON.stringify({ direccion }) }),

  listarEvaluaciones: () => request('/api/evaluaciones'),
  obtenerEvaluacion: (id) => request(`/api/evaluaciones/${id}`),
  crearEvaluacion: (payload) => request('/api/evaluaciones', { method: 'POST', body: JSON.stringify(payload) }),
  actualizarEvaluacion: (id, payload) => request(`/api/evaluaciones/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  eliminarEvaluacion: (id) => request(`/api/evaluaciones/${id}`, { method: 'DELETE' }),

  extraerDocumento: async (file) => {
    const form = new FormData()
    form.append('documento', file)
    const res = await fetch('/api/extraer', { method: 'POST', body: form })
    if (!res.ok) {
      let msg = 'No se pudo extraer el documento'
      try { const data = await res.json(); msg = data.error || msg } catch { /* noop */ }
      throw new Error(msg)
    }
    return res.json()
  },
  iaDisponible: () => request('/api/ia/disponible'),
  obtenerConfigIA: () => request('/api/ia/config'),
  guardarConfigIA: (payload) => request('/api/ia/config', { method: 'PUT', body: JSON.stringify(payload) }),
  eliminarApiKey: (proveedor) => request(`/api/ia/config/key${proveedor ? `?proveedor=${encodeURIComponent(proveedor)}` : ''}`, { method: 'DELETE' }),
  probarConexionIA: (apiKey, proveedor) => request('/api/ia/probar', { method: 'POST', body: JSON.stringify({ apiKey, proveedor }) }),
  analizarConIA: (payload) => request('/api/analizar', { method: 'POST', body: JSON.stringify(payload) }),
  analizarLocal: (payload) => request('/api/analizar-local', { method: 'POST', body: JSON.stringify(payload) })
}
