import { randomUUID } from 'node:crypto'

const TTL_MS = 30 * 60 * 1000
const MAX_DOCUMENTOS = 20

const cache = new Map()

function limpiarExpirados() {
  const ahora = Date.now()
  for (const [id, doc] of cache) {
    if (ahora - doc.creado > TTL_MS) cache.delete(id)
  }
  while (cache.size > MAX_DOCUMENTOS) {
    const masViejo = cache.keys().next().value
    cache.delete(masViejo)
  }
}

export function guardarDocumento({ buffer, nombre, texto, paginas = [], tipo, mime, campos = {}, camposVacios = [] }) {
  limpiarExpirados()
  const id = randomUUID()
  cache.set(id, {
    id,
    buffer,
    nombre,
    texto,
    paginas,
    tipo,
    mime,
    campos,
    camposVacios,
    creado: Date.now()
  })
  return id
}

export function obtenerDocumento(id) {
  if (!id) return null
  const doc = cache.get(id)
  if (!doc) return null
  if (Date.now() - doc.creado > TTL_MS) {
    cache.delete(id)
    return null
  }
  return doc
}

export function eliminarDocumento(id) {
  if (id) cache.delete(id)
}

const intervalo = setInterval(limpiarExpirados, 5 * 60 * 1000)
if (typeof intervalo.unref === 'function') intervalo.unref()
