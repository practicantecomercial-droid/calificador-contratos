import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CONFIG } from './criterios-config.js'
import { rasterizarPdf, visionDisponible } from './render.js'
import { normalizarTextoExtraido } from './texto.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const envFile = join(__dirname, '..', '.env')
const dataDir = join(__dirname, '..', 'data')
const configFile = join(dataDir, 'config.json')

if (existsSync(envFile)) {
  process.loadEnvFile(envFile)
}

export const PROVEEDORES = {
  openai: {
    id: 'openai',
    nombre: 'OpenAI',
    modeloPorDefecto: 'gpt-4o-mini',
    envKey: 'OPENAI_API_KEY',
    envModel: 'OPENAI_MODEL',
    campoKey: 'openaiApiKey',
    campoModel: 'openaiModel',
    prefijoClave: 'sk-...'
  },
  gemini: {
    id: 'gemini',
    nombre: 'Google Gemini',
    modeloPorDefecto: 'gemini-3.5-flash-lite',
    envKey: 'GEMINI_API_KEY',
    envModel: 'GEMINI_MODEL',
    campoKey: 'geminiApiKey',
    campoModel: 'geminiModel',
    prefijoClave: 'AIza...'
  }
}

const MODELOS_RETIRADOS = {
  gemini: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-2.0-flash-lite']
}

const PROVEEDOR_POR_DEFECTO = 'openai'

function proveedorValido(id) {
  return Object.prototype.hasOwnProperty.call(PROVEEDORES, id) ? id : PROVEEDOR_POR_DEFECTO
}

function leerConfig() {
  if (!existsSync(configFile)) return {}
  try {
    const raw = readFileSync(configFile, 'utf8').replace(/^\uFEFF/, '')
    const data = JSON.parse(raw)
    return data && typeof data === 'object' ? data : {}
  } catch {
    return {}
  }
}

function escribirConfig(data) {
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(configFile, JSON.stringify(data, null, 2), 'utf8')
}

function obtenerProveedor() {
  const config = leerConfig()
  return proveedorValido(config.proveedor)
}

function leerClave(proveedor) {
  const config = leerConfig()
  const meta = PROVEEDORES[proveedor]
  return config[meta.campoKey] || process.env[meta.envKey] || ''
}

function leerModelo(proveedor) {
  const config = leerConfig()
  const meta = PROVEEDORES[proveedor]
  const guardado = config[meta.campoModel]
  const retirados = MODELOS_RETIRADOS[proveedor] || []
  if (guardado && retirados.includes(guardado)) return meta.modeloPorDefecto
  const desdeEnv = process.env[meta.envModel]
  if (desdeEnv && retirados.includes(desdeEnv)) return meta.modeloPorDefecto
  return guardado || desdeEnv || meta.modeloPorDefecto
}

function origenClave(proveedor) {
  const config = leerConfig()
  const meta = PROVEEDORES[proveedor]
  if (config[meta.campoKey]) return 'guardada'
  if (process.env[meta.envKey]) return 'env'
  return 'sin_configurar'
}

function enmascararClave(clave) {
  if (!clave) return ''
  if (clave.length <= 8) return '••••••••'
  return `${clave.slice(0, 4)}••••${clave.slice(-4)}`
}

export function apiKeyDisponible() {
  return Boolean(leerClave(obtenerProveedor()))
}

export function obtenerConfigIA() {
  const proveedor = obtenerProveedor()
  const apiKey = leerClave(proveedor)

  const disponibilidad = {}
  const modelos = {}
  const claves = {}
  for (const id of Object.keys(PROVEEDORES)) {
    disponibilidad[id] = Boolean(leerClave(id))
    modelos[id] = leerModelo(id)
    claves[id] = enmascararClave(leerClave(id))
  }

  return {
    disponible: Boolean(apiKey),
    proveedor,
    proveedores: Object.values(PROVEEDORES).map((p) => ({ id: p.id, nombre: p.nombre })),
    modelo: leerModelo(proveedor),
    keyMasked: enmascararClave(apiKey),
    origen: origenClave(proveedor),
    disponibilidad,
    modelos,
    claves
  }
}

function limpiarEnvFile() {
  if (!existsSync(envFile)) return
  const raw = readFileSync(envFile, 'utf8').replace(/^\uFEFF/, '')
  const lineas = raw.split(/\r?\n/)
  const patron = /^\s*(OPENAI_API_KEY|GEMINI_API_KEY)\s*=/
  const filtradas = lineas.filter((linea) => !patron.test(linea))
  if (filtradas.length === lineas.length) return
  const contenido = filtradas.join('\n').replace(/\n{3,}/g, '\n\n')
  writeFileSync(envFile, contenido, 'utf8')
}

export function guardarConfigIA({ apiKey, modelo, proveedor } = {}) {
  const actual = leerConfig()
  const siguiente = { ...actual }

  if (typeof proveedor === 'string' && proveedor.trim()) {
    const id = proveedor.trim()
    if (Object.prototype.hasOwnProperty.call(PROVEEDORES, id)) siguiente.proveedor = id
  }

  const proveedorActivo = proveedorValido(siguiente.proveedor)
  const meta = PROVEEDORES[proveedorActivo]

  if (typeof modelo === 'string') {
    const modeloLimpio = modelo.trim()
    if (modeloLimpio) {
      siguiente[meta.campoModel] = modeloLimpio
      process.env[meta.envModel] = modeloLimpio
    } else {
      delete siguiente[meta.campoModel]
      delete process.env[meta.envModel]
    }
  }

  if (typeof apiKey === 'string') {
    const claveLimpia = apiKey.trim()
    if (claveLimpia) {
      siguiente[meta.campoKey] = claveLimpia
      process.env[meta.envKey] = claveLimpia
    } else if (apiKey === '') {
      delete siguiente[meta.campoKey]
      delete process.env[meta.envKey]
    }
  }

  escribirConfig(siguiente)
  return obtenerConfigIA()
}

export function eliminarApiKey(proveedor) {
  const actual = leerConfig()
  const id = proveedorValido(proveedor || actual.proveedor)
  const meta = PROVEEDORES[id]
  delete actual[meta.campoKey]
  escribirConfig(actual)
  delete process.env[meta.envKey]
  limpiarEnvFile()
  return obtenerConfigIA()
}

function mensajeError(texto, respaldo) {
  try {
    const data = JSON.parse(texto)
    if (data?.error?.message) return data.error.message
    if (data?.error?.status) return data.error.status
  } catch {
    if (texto) return texto.slice(0, 200)
  }
  return respaldo
}

const ESTADOS_REINTENTABLES = new Set([429, 500, 502, 503, 504])

async function fetchConReintentos(url, options, { intentos = 3, esperaMs = 900 } = {}) {
  let ultimoError = null
  for (let i = 0; i < intentos; i += 1) {
    try {
      const resp = await fetch(url, options)
      if (!ESTADOS_REINTENTABLES.has(resp.status) || i === intentos - 1) return resp
      await resp.text().catch(() => '')
    } catch (error) {
      ultimoError = error
      if (i === intentos - 1) throw error
    }
    await new Promise((resolve) => setTimeout(resolve, esperaMs * (i + 1)))
  }
  if (ultimoError) throw ultimoError
  return fetch(url, options)
}

async function probarOpenAI(apiKey) {
  try {
    const resp = await fetchConReintentos('https://api.openai.com/v1/models?limit=1', {
      headers: { Authorization: `Bearer ${apiKey}` }
    })
    if (!resp.ok) {
      const detalle = await resp.text().catch(() => '')
      return { ok: false, mensaje: mensajeError(detalle, `OpenAI respondió ${resp.status}.`) }
    }
    const data = await resp.json().catch(() => ({}))
    const modelos = Array.isArray(data?.data) ? data.data.length : 0
    return { ok: true, mensaje: `Conexión con OpenAI exitosa. Modelos visibles: ${modelos}.` }
  } catch (error) {
    return { ok: false, mensaje: `No se pudo conectar con OpenAI: ${error.message}` }
  }
}

async function probarGemini(apiKey) {
  try {
    const resp = await fetchConReintentos(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`)
    if (!resp.ok) {
      const detalle = await resp.text().catch(() => '')
      return { ok: false, mensaje: mensajeError(detalle, `Google Gemini respondió ${resp.status}.`) }
    }
    const data = await resp.json().catch(() => ({}))
    const modelos = Array.isArray(data?.models) ? data.models.length : 0
    return { ok: true, mensaje: `Conexión con Google Gemini exitosa. Modelos visibles: ${modelos}.` }
  } catch (error) {
    return { ok: false, mensaje: `No se pudo conectar con Google Gemini: ${error.message}` }
  }
}

export async function probarConexionIA(apiKeyPrueba, proveedorPrueba) {
  const proveedor = proveedorValido(proveedorPrueba || obtenerProveedor())
  const apiKey = (typeof apiKeyPrueba === 'string' && apiKeyPrueba.trim())
    ? apiKeyPrueba.trim()
    : leerClave(proveedor)

  if (!apiKey) {
    return { ok: false, mensaje: `No hay API key de ${PROVEEDORES[proveedor].nombre} configurada.` }
  }

  const resultado = proveedor === 'gemini'
    ? await probarGemini(apiKey)
    : await probarOpenAI(apiKey)

  return { ...resultado, proveedor }
}

const LOTE_CRITERIOS = 5
const MAX_PAGINAS_VISION = 10
const MAX_CHARS_TEXTO = 80000

const MIME_IMAGEN = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
}

function extension(nombre) {
  const n = (nombre || '').toLowerCase()
  const punto = n.lastIndexOf('.')
  return punto === -1 ? '' : n.slice(punto)
}

function mimeImagen(nombre) {
  return MIME_IMAGEN[extension(nombre)] || 'image/jpeg'
}

function subrequisitosDe(criterio) {
  const cfg = CONFIG[criterio.id] ?? CONFIG[criterio.criterio_id]
  if (!cfg || !Array.isArray(cfg.subItems)) return []
  return cfg.subItems.map((s) => s.nombre).filter(Boolean)
}

function configDe(criterio) {
  return CONFIG[criterio.id] ?? CONFIG[criterio.criterio_id] ?? null
}

function describirSubItem(sub) {
  const partes = [sub.nombre]
  if (sub.patron?.tipo === 'porcentaje') partes.push(`(requiere ~${sub.patron.valor}%)`)
  else if (sub.patron?.tipo === 'plazo') partes.push(`(requiere ~${sub.patron.valor} ${sub.patron.unidad})`)
  return partes.join(' ')
}

const CAMPOS_CONTEXTO = [
  'tipo contrato',
  'valor contrato',
  'estado',
  'fecha inicio',
  'fecha terminacion',
  'proyecto',
  'contratista',
  'nit/cc',
  'forma de pago',
  'descripcion',
  'observaciones'
]

function valorCampo(campo) {
  if (campo === null || campo === undefined) return ''
  if (typeof campo === 'string') return campo.trim()
  if (typeof campo === 'object' && typeof campo.valor === 'string') return campo.valor.trim()
  return ''
}

export function contextoDocumento(documento) {
  const lineas = []
  const vistos = new Set()
  const campos = documento?.campos
  if (campos && typeof campos === 'object') {
    for (const clave of CAMPOS_CONTEXTO) {
      const valor = valorCampo(campos[clave])
      if (valor) {
        lineas.push(`${clave}: ${valor.slice(0, 300)}`)
        vistos.add(clave)
      }
    }
  }
  const texto = documento?.texto || ''
  if (!vistos.has('valor contrato')) {
    const valor = texto.match(/Valor\s*(?:del\s*)?Contrato\s*:?\s*\$?\s*([\d.,]+)/i)
    if (valor) lineas.push(`valor contrato: ${valor[1]}`)
  }
  const numero = texto.match(/CONTRATO\s+NO\.?\s*([0-9A-Za-z-]+)/i)
  if (numero) lineas.push(`número de contrato: ${numero[1]}`)
  return lineas.join('\n')
}

function construirPromptLote(criterios, texto, contexto) {
  const bloques = criterios
    .map((c) => {
      const cfg = configDe(c)
      const subs = cfg?.subItems ?? []
      const lista = subs.length
        ? subs.map((s) => `  - ${describirSubItem(s)}`).join('\n')
        : '  - (sin desglose definido; evalúa el criterio completo)'
      const minimo = cfg?.minimo ? `\nMínimo para CUMPLE: ${cfg.minimo} de ${subs.length} sub-requisitos.` : ''
      return `Criterio ${c.id}: ${cfg?.nombre || c.texto}\nSub-requisitos:\n${lista}${minimo}`
    })
    .join('\n\n')

  const sistema = `Eres un auditor experto en contratos de obra y carpintería (Interdoors). Evalúas un contrato contra criterios de gestión documental con rigor y evidencia literal.

Estados posibles (elige exactamente uno):
- "cumple": el documento evidencia de forma explícita lo esencial del criterio (hay cita textual que lo respalde).
- "parcial": hay evidencia incompleta, ambigua o falta algún sub-requisito relevante.
- "no_cumple": el documento contradice el requisito, o el requisito aplica y no hay ninguna evidencia.
- "no_identificado": el documento no aporta información sobre el requisito y este podría constar en otro documento o evidencia externa.
- "no_aplica": el requisito no aplica a este contrato (por ejemplo, cláusulas de instalación en un contrato de solo suministro).

Reglas obligatorias:
1. Usa SOLO la información del documento y del contexto entregados. No inventes ni supongas.
2. "evidencia" debe contener fragmentos literales cortos (máx. 30 palabras cada uno). Si no hay, deja [].
3. "faltantes" lista los sub-requisitos que no se evidenciaron.
4. "confianza" es un número entre 0 y 1.
5. Marca "requiere_revision_humana": true si hay ambigüedad, contradicción o evidencia insuficiente.
6. No confundas etiquetas contables (por ejemplo "% Ret Garantías", "Ret Anticipo") con cláusulas de póliza, garantía o forma de pago.
7. Prefiere "no_identificado" cuando el tema simplemente no aparece; usa "no_cumple" solo si el requisito aplica y el documento contradice o falta lo exigido.
8. Usa "no_aplica" cuando el contexto indique que el criterio no corresponde al tipo de contrato.
9. Si se evidencian al menos el mínimo de sub-requisitos indicado, tiende a "cumple"; si falta algún sub-requisito relevante, usa "parcial".
10. Responde SOLO con el JSON del esquema indicado, sin texto adicional.

Ejemplos (formato de decisión):
- Cumple: cita "Anticipo del 40% y saldo del 60% contra entrega" para forma de pago.
- Parcial: aparece solo "Anticipo 40%" sin el saldo 60%.
- No cumple: el contrato exige "pago contra entrega" e indica "no se otorga anticipo" cuando el criterio exige anticipo.
- No identificado: el documento no menciona pólizas.
- No aplica: criterio de instalación en un contrato que solo es de suministro.`

  const bloqueContexto = contexto && contexto.trim() ? contexto.trim() : '(no disponible)'
  const usuario = `CONTEXTO DEL CONTRATO:\n${bloqueContexto}\n\nCRITERIOS A EVALUAR:\n${bloques}\n\nDOCUMENTO DEL CONTRATO:\n${texto}`
  return { sistema, usuario }
}

const ESQUEMA_EVALUACION = {
  type: 'object',
  additionalProperties: false,
  required: ['resultados'],
  properties: {
    resultados: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['criterio_id', 'estado', 'confianza', 'evidencia', 'faltantes', 'justificacion', 'requiere_revision_humana'],
        properties: {
          criterio_id: { type: 'integer' },
          estado: { type: 'string', enum: ['cumple', 'parcial', 'no_cumple', 'no_identificado', 'no_aplica'] },
          confianza: { type: 'number' },
          evidencia: { type: 'array', items: { type: 'string' } },
          faltantes: { type: 'array', items: { type: 'string' } },
          justificacion: { type: 'string' },
          requiere_revision_humana: { type: 'boolean' }
        }
      }
    }
  }
}

const ESQUEMA_VISION = {
  type: 'object',
  additionalProperties: false,
  required: ['paginas'],
  properties: {
    paginas: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['numero', 'texto', 'elementos_visuales'],
        properties: {
          numero: { type: 'integer' },
          texto: { type: 'string' },
          elementos_visuales: { type: 'array', items: { type: 'string' } }
        }
      }
    }
  }
}

function aEsquemaGemini(schema) {
  if (Array.isArray(schema)) return schema.map(aEsquemaGemini)
  if (!schema || typeof schema !== 'object') return schema
  const salida = {}
  for (const [clave, valor] of Object.entries(schema)) {
    if (clave === 'additionalProperties') continue
    if (clave === 'type' && typeof valor === 'string') {
      salida.type = valor.toUpperCase()
      continue
    }
    if (clave === 'properties') {
      salida.properties = {}
      for (const [k, v] of Object.entries(valor)) salida.properties[k] = aEsquemaGemini(v)
      continue
    }
    if (clave === 'items') {
      salida.items = aEsquemaGemini(valor)
      continue
    }
    salida[clave] = aEsquemaGemini(valor)
  }
  return salida
}

function parsearJSON(contenido) {
  if (!contenido) throw new Error('Respuesta vacía del modelo')
  let texto = String(contenido).trim()
  if (texto.startsWith('```')) {
    texto = texto.replace(/^```[a-zA-Z]*\s*/, '').replace(/```\s*$/, '').trim()
  }
  try {
    return JSON.parse(texto)
  } catch {
    const inicio = texto.indexOf('{')
    const fin = texto.lastIndexOf('}')
    if (inicio !== -1 && fin > inicio) {
      return JSON.parse(texto.slice(inicio, fin + 1))
    }
    throw new Error('El modelo no devolvió JSON válido')
  }
}

async function llamarOpenAI(apiKey, modelo, { sistema, usuario, imagenes = [], schema }) {
  const contenidoUsuario = imagenes.length
    ? [
        { type: 'text', text: usuario },
        ...imagenes.map((img) => ({
          type: 'image_url',
          image_url: { url: `data:${img.mime};base64,${img.data}` }
        }))
      ]
    : usuario

  function cuerpo(conEsquema) {
    const body = {
      model: modelo,
      temperature: 0,
      messages: [
        { role: 'system', content: sistema },
        { role: 'user', content: contenidoUsuario }
      ]
    }
    if (conEsquema && schema) {
      body.response_format = {
        type: 'json_schema',
        json_schema: { name: 'respuesta', strict: true, schema }
      }
    } else {
      body.response_format = { type: 'json_object' }
    }
    return body
  }

  async function enviar(body) {
    return fetchConReintentos('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body)
    })
  }

  let resp = await enviar(cuerpo(true))
  if (!resp.ok && schema) {
    resp = await enviar(cuerpo(false))
  }
  if (!resp.ok) {
    const err = await resp.text().catch(() => '')
    throw new Error(`Error de OpenAI (${resp.status}): ${err.slice(0, 300)}`)
  }
  const data = await resp.json()
  const contenido = data.choices?.[0]?.message?.content
  if (!contenido) throw new Error('Respuesta vacía de OpenAI')
  return contenido
}

async function llamarGemini(apiKey, modelo, { sistema, usuario, imagenes = [], schema }) {
  const parts = [{ text: usuario }]
  for (const img of imagenes) {
    parts.push({ inline_data: { mime_type: img.mime, data: img.data } })
  }

  function cuerpo(conEsquema) {
    const generationConfig = { temperature: 0, responseMimeType: 'application/json' }
    if (conEsquema && schema) generationConfig.responseSchema = aEsquemaGemini(schema)
    return {
      systemInstruction: { parts: [{ text: sistema }] },
      contents: [{ role: 'user', parts }],
      generationConfig
    }
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent?key=${encodeURIComponent(apiKey)}`
  async function enviar(body) {
    return fetchConReintentos(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
  }

  let resp = await enviar(cuerpo(true))
  if (!resp.ok && schema) {
    resp = await enviar(cuerpo(false))
  }
  if (!resp.ok) {
    const err = await resp.text().catch(() => '')
    throw new Error(`Error de Google Gemini (${resp.status}): ${err.slice(0, 300)}`)
  }
  const data = await resp.json()
  const partes = data.candidates?.[0]?.content?.parts
  const contenido = Array.isArray(partes) ? partes.map((p) => p.text || '').join('') : ''
  if (!contenido) throw new Error('Respuesta vacía de Google Gemini')
  return contenido
}

async function solicitarJSON(proveedor, apiKey, modelo, payload) {
  const contenido = proveedor === 'gemini'
    ? await llamarGemini(apiKey, modelo, payload)
    : await llamarOpenAI(apiKey, modelo, payload)
  return parsearJSON(contenido)
}


function textoDocumentoRecortado(documento) {
  const texto = normalizarTextoExtraido(documento.texto || '')
  if (texto.length <= MAX_CHARS_TEXTO) return texto
  return texto.slice(0, MAX_CHARS_TEXTO) + '\n…[documento recortado]'
}

async function transcribirConVision(proveedor, apiKey, modelo, documento) {
  const nombre = documento.nombre || ''
  const esImagen = Boolean(MIME_IMAGEN[extension(nombre)])
  const esPdf = extension(nombre) === '.pdf' || documento.tipo === 'pdf'

  if (!documento.buffer) return []
  if (!esImagen && !esPdf) return []

  let numeros = []
  if (esImagen) {
    numeros = [1]
  } else {
    const conVision = (documento.paginas || []).filter((p) => p.requiereVision).map((p) => p.numero)
    numeros = conVision.length ? conVision : (documento.paginas || []).map((p) => p.numero)
  }
  numeros = numeros.slice(0, MAX_PAGINAS_VISION)
  if (numeros.length === 0) return []

  let imagenes = []
  if (esImagen) {
    imagenes = [{ numero: 1, mime: mimeImagen(nombre), data: documento.buffer.toString('base64') }]
  } else {
    const { paginas } = await rasterizarPdf(documento.buffer, { paginas: numeros, maxPaginas: MAX_PAGINAS_VISION })
    imagenes = paginas.map((p) => ({ numero: p.numero, mime: p.mime, data: p.data }))
  }
  if (imagenes.length === 0) return []

  const sistema = `Eres un experto en digitalización de contratos. Recibirás imágenes de páginas de un documento. Para cada imagen:
1. Transcribe fielmente TODO el texto visible (incluye tablas, encabezados, sellos y notas manuscritas legibles).
2. Describe brevemente los elementos visuales relevantes (firmas, sellos, huellas, fechas manuscritas).
No inventes contenido que no aparezca en la imagen. Responde SOLO con el JSON del esquema indicado.`

  const usuario = `Transcribe estas páginas. Usa el número de página real indicado: ${numeros.join(', ')}.`
  const data = await solicitarJSON(proveedor, apiKey, modelo, { sistema, usuario, imagenes, schema: ESQUEMA_VISION })
  return Array.isArray(data?.paginas) ? data.paginas : []
}

function combinarTexto(documento, transcripciones) {
  let texto = textoDocumentoRecortado(documento)
  for (const t of transcripciones) {
    const partes = []
    if (t.texto) partes.push(t.texto)
    if (Array.isArray(t.elementos_visuales) && t.elementos_visuales.length) {
      partes.push(`Elementos visuales: ${t.elementos_visuales.join(', ')}`)
    }
    if (!partes.length) continue
    texto += `\n\n[Página ${t.numero} - transcripción visual]\n${partes.join('\n')}`
  }
  return texto
}

const ESTADOS_IA = ['cumple', 'parcial', 'no_cumple', 'no_identificado', 'no_aplica']

function estadoWeb(estado) {
  if (estado === 'cumple') return 'cumple'
  if (estado === 'no_cumple') return 'no_cumple'
  return 'parcial'
}

function normalizarResultado(it) {
  let estado = it?.estado
  if (!ESTADOS_IA.includes(estado)) {
    estado = it?.cumple === true ? 'cumple' : it?.cumple === false ? 'no_cumple' : 'parcial'
  }
  let confianza = typeof it?.confianza === 'number' ? it.confianza : null
  if (confianza !== null) confianza = Math.max(0, Math.min(1, confianza))
  return {
    criterio_id: Number(it?.criterio_id),
    estado: estadoWeb(estado),
    estado_detalle: estado,
    cumple: estado === 'cumple',
    confianza,
    evidencia: Array.isArray(it?.evidencia) ? it.evidencia.filter(Boolean) : [],
    faltantes: Array.isArray(it?.faltantes) ? it.faltantes.filter(Boolean) : [],
    justificacion: typeof it?.justificacion === 'string' ? it.justificacion : '',
    requiere_revision_humana: Boolean(it?.requiere_revision_humana) || estado === 'no_identificado' || estado === 'no_aplica'
  }
}

function resultadoFaltante(criterio) {
  return {
    criterio_id: Number(criterio.id),
    estado: 'parcial',
    estado_detalle: 'no_identificado',
    cumple: false,
    confianza: 0,
    evidencia: [],
    faltantes: subrequisitosDe(criterio),
    justificacion: 'La IA no devolvió evaluación para este criterio.',
    requiere_revision_humana: true
  }
}

export async function analizarConIA(documento, criterios, { modo } = {}) {
  const proveedor = obtenerProveedor()
  const meta = PROVEEDORES[proveedor]
  const apiKey = leerClave(proveedor)
  if (!apiKey) {
    throw new Error(`Falta la API key de ${meta.nombre}. Configúrala en la sección de IA.`)
  }

  const modelo = leerModelo(proveedor)
  const advertencias = []

  const paginasVision = (documento.paginas || []).filter((p) => p.requiereVision).length
  let texto = textoDocumentoRecortado(documento)

  const usarVision = modo !== 'texto' && (paginasVision > 0 || !texto)
  if (usarVision) {
    if (!visionDisponible()) {
      advertencias.push('No se pudo usar visión (falta el entorno Python). Se analizó solo el texto disponible.')
    } else {
      try {
        const transcripciones = await transcribirConVision(proveedor, apiKey, modelo, documento)
        if (transcripciones.length) texto = combinarTexto(documento, transcripciones)
        else advertencias.push('No se pudo extraer texto de las páginas escaneadas.')
      } catch (error) {
        advertencias.push(`Visión no disponible: ${error.message}`)
      }
    }
  }

  if (!texto.trim()) {
    advertencias.push('El documento no contiene texto legible para evaluar.')
  }

  const resultados = []
  const contexto = contextoDocumento(documento)
  for (let i = 0; i < criterios.length; i += LOTE_CRITERIOS) {
    const lote = criterios.slice(i, i + LOTE_CRITERIOS)
    const { sistema, usuario } = construirPromptLote(lote, texto, contexto)
    const data = await solicitarJSON(proveedor, apiKey, modelo, { sistema, usuario, schema: ESQUEMA_EVALUACION })
    const devueltos = Array.isArray(data?.resultados) ? data.resultados : []
    const porId = new Map()
    for (const it of devueltos) {
      const r = normalizarResultado(it)
      if (Number.isFinite(r.criterio_id)) porId.set(r.criterio_id, r)
    }
    for (const c of lote) {
      resultados.push(porId.get(Number(c.id)) || resultadoFaltante(c))
    }
    if (devueltos.length === 0) {
      advertencias.push(`La IA no devolvió resultados para el lote ${Math.floor(i / LOTE_CRITERIOS) + 1}.`)
    }
  }

  return { resultados, advertencias }
}
