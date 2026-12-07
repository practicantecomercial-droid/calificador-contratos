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

function obtenerApiKey() {
  const config = leerConfig()
  return config.openaiApiKey || process.env.OPENAI_API_KEY || ''
}

function obtenerModelo() {
  const config = leerConfig()
  return config.openaiModel || process.env.OPENAI_MODEL || 'gpt-4o-mini'
}

function enmascararClave(clave) {
  if (!clave) return ''
  if (clave.length <= 8) return '••••••••'
  return `${clave.slice(0, 4)}••••${clave.slice(-4)}`
}

export function apiKeyDisponible() {
  return Boolean(obtenerApiKey())
}

export function obtenerConfigIA() {
  const apiKey = obtenerApiKey()
  const config = leerConfig()
  return {
    disponible: Boolean(apiKey),
    modelo: obtenerModelo(),
    keyMasked: enmascararClave(apiKey),
    origen: config.openaiApiKey ? 'guardada' : (process.env.OPENAI_API_KEY ? 'env' : 'sin_configurar')
  }
}

function limpiarEnvFile() {
  if (!existsSync(envFile)) return
  const raw = readFileSync(envFile, 'utf8').replace(/^\uFEFF/, '')
  const lineas = raw.split(/\r?\n/)
  const filtradas = lineas.filter((linea) => !/^\s*OPENAI_API_KEY\s*=/.test(linea))
  if (filtradas.length === lineas.length) return
  const contenido = filtradas.join('\n').replace(/\n{3,}/g, '\n\n')
  writeFileSync(envFile, contenido, 'utf8')
}

export function guardarConfigIA({ apiKey, modelo } = {}) {
  const actual = leerConfig()
  const siguiente = { ...actual }

  if (typeof modelo === 'string') {
    const modeloLimpio = modelo.trim()
    if (modeloLimpio) siguiente.openaiModel = modeloLimpio
    else delete siguiente.openaiModel
  }

  if (typeof apiKey === 'string') {
    const claveLimpia = apiKey.trim()
    if (claveLimpia) {
      siguiente.openaiApiKey = claveLimpia
      process.env.OPENAI_API_KEY = claveLimpia
    } else if (apiKey === '') {
      delete siguiente.openaiApiKey
      delete process.env.OPENAI_API_KEY
    }
  }

  escribirConfig(siguiente)
  if (siguiente.openaiModel) process.env.OPENAI_MODEL = siguiente.openaiModel
  return obtenerConfigIA()
}

export function eliminarApiKey() {
  const actual = leerConfig()
  delete actual.openaiApiKey
  escribirConfig(actual)
  delete process.env.OPENAI_API_KEY
  limpiarEnvFile()
  return obtenerConfigIA()
}

export async function probarConexionIA(apiKeyPrueba) {
  const apiKey = (typeof apiKeyPrueba === 'string' && apiKeyPrueba.trim())
    ? apiKeyPrueba.trim()
    : obtenerApiKey()
  if (!apiKey) {
    return { ok: false, mensaje: 'No hay API key configurada.' }
  }

  try {
    const resp = await fetch('https://api.openai.com/v1/models?limit=1', {
      headers: { Authorization: `Bearer ${apiKey}` }
    })
    if (!resp.ok) {
      const detalle = await resp.text().catch(() => '')
      let mensaje = `OpenAI respondió ${resp.status}.`
      try {
        const data = JSON.parse(detalle)
        if (data?.error?.message) mensaje = data.error.message
      } catch {
        if (detalle) mensaje = detalle.slice(0, 200)
      }
      return { ok: false, mensaje }
    }
    const data = await resp.json().catch(() => ({}))
    const modelo = obtenerModelo()
    const modelos = Array.isArray(data?.data) ? data.data.length : 0
    return { ok: true, mensaje: `Conexión exitosa. Modelos visibles: ${modelos}.`, modelo }
  } catch (error) {
    return { ok: false, mensaje: `No se pudo conectar: ${error.message}` }
  }
}

export async function analizarConIA(texto, criterios) {
  const apiKey = obtenerApiKey()
  if (!apiKey) {
    throw new Error('Falta la API key de OpenAI. Configúrala en la sección de IA.')
  }

  const modelo = obtenerModelo()

  const listaCriterios = criterios.map((c) => `${c.id}. ${c.texto}`).join('\n')

  const maxChars = 120000
  const textoRecortado =
    texto.length > maxChars ? texto.slice(0, maxChars) + '\n…[documento recortado]' : texto

  const sistema = `Eres un analista experto en contratos de obra y carpintería. Evalúa un documento de contrato contra una lista de criterios de gestión de contratos. Para cada criterio indica si se CUMPLE (true) o NO (false) según lo que esté expresamente escrito en el documento, y da una justificación breve y concreta (máx 20 palabras). Si el criterio no se puede verificar en el documento, responde false y justifica "No se evidencia en el documento". Responde SOLO con un JSON válido con la forma: {"resultados":[{"criterio_id":1,"cumple":true,"justificacion":"texto"}]}.`

  const usuario = `Criterios a evaluar:\n${listaCriterios}\n\nDocumento del contrato:\n${textoRecortado}`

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

  const parsed = JSON.parse(contenido)
  return parsed.resultados || parsed
}
