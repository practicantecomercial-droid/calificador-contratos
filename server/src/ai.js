import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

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

async function probarOpenAI(apiKey) {
  try {
    const resp = await fetch('https://api.openai.com/v1/models?limit=1', {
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
    const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`)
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

function construccionPrompt(texto, criterios) {
  const listaCriterios = criterios.map((c) => `${c.id}. ${c.texto}`).join('\n')

  const maxChars = 120000
  const textoRecortado =
    texto.length > maxChars ? texto.slice(0, maxChars) + '\n…[documento recortado]' : texto

  const sistema = `Eres un analista experto en contratos de obra y carpintería. Evalúa un documento de contrato contra una lista de criterios de gestión de contratos. Para cada criterio indica si se CUMPLE (true) o NO (false) según lo que esté expresamente escrito en el documento, y da una justificación breve y concreta (máx 20 palabras). Si el criterio no se puede verificar en el documento, responde false y justifica "No se evidencia en el documento". Responde SOLO con un JSON válido con la forma: {"resultados":[{"criterio_id":1,"cumple":true,"justificacion":"texto"}]}.`

  const usuario = `Criterios a evaluar:\n${listaCriterios}\n\nDocumento del contrato:\n${textoRecortado}`

  return { sistema, usuario }
}

async function analizarOpenAI(apiKey, modelo, sistema, usuario) {
  const resp = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: modelo,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: sistema },
        { role: 'user', content: usuario }
      ]
    })
  })

  if (!resp.ok) {
    const err = await resp.text().catch(() => '')
    throw new Error(`Error de OpenAI (${resp.status}): ${err.slice(0, 300)}`)
  }

  const data = await resp.json()
  const contenido = data.choices?.[0]?.message?.content
  if (!contenido) throw new Error('Respuesta vacía de OpenAI')
  return contenido
}

async function analizarGemini(apiKey, modelo, sistema, usuario) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent?key=${encodeURIComponent(apiKey)}`
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: sistema }] },
      contents: [{ role: 'user', parts: [{ text: usuario }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json'
      }
    })
  })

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

export async function analizarConIA(texto, criterios) {
  const proveedor = obtenerProveedor()
  const meta = PROVEEDORES[proveedor]
  const apiKey = leerClave(proveedor)
  if (!apiKey) {
    throw new Error(`Falta la API key de ${meta.nombre}. Configúrala en la sección de IA.`)
  }

  const modelo = leerModelo(proveedor)
  const { sistema, usuario } = construccionPrompt(texto, criterios)

  const contenido = proveedor === 'gemini'
    ? await analizarGemini(apiKey, modelo, sistema, usuario)
    : await analizarOpenAI(apiKey, modelo, sistema, usuario)

  const parsed = JSON.parse(contenido)
  return parsed.resultados || parsed
}
