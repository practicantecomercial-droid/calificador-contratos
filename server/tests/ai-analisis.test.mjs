import test, { after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

const fetchOriginal = globalThis.fetch
const envOriginal = {
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY
}

process.env.OPENAI_API_KEY = 'fake-openai'
process.env.GEMINI_API_KEY = 'fake-gemini'

const { analizarConIA } = await import('../src/ai.js')

let llamadas = []

async function respuestaMock(url, options) {
  const body = JSON.parse(options.body)
  llamadas.push({ url, body })

  let payload
  if (String(url).includes('generativelanguage')) {
    payload = {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  resultados: [
                    { criterio_id: 1, estado: 'cumple', confianza: 0.9, evidencia: ['texto'], faltantes: [], justificacion: 'ok', requiere_revision_humana: false }
                  ]
                })
              }
            ]
          }
        }
      ]
    }
  } else {
    payload = {
      choices: [
        {
          message: {
            content: JSON.stringify({
              resultados: [
                { criterio_id: 1, estado: 'cumple', confianza: 0.9, evidencia: ['texto'], faltantes: [], justificacion: 'ok', requiere_revision_humana: false }
              ]
            })
          }
        }
      ]
    }
  }

  return {
    ok: true,
    status: 200,
    json: async () => payload,
    text: async () => JSON.stringify(payload)
  }
}

beforeEach(() => {
  llamadas = []
})

after(() => {
  globalThis.fetch = fetchOriginal
  if (envOriginal.OPENAI_API_KEY === undefined) delete process.env.OPENAI_API_KEY
  else process.env.OPENAI_API_KEY = envOriginal.OPENAI_API_KEY
  if (envOriginal.GEMINI_API_KEY === undefined) delete process.env.GEMINI_API_KEY
  else process.env.GEMINI_API_KEY = envOriginal.GEMINI_API_KEY
})

function criteriosDe(n) {
  return Array.from({ length: n }, (_, i) => ({ id: i + 1, texto: `Criterio ${i + 1}` }))
}

test('analizarConIA devuelve resultados normalizados para un lote', async () => {
  globalThis.fetch = respuestaMock
  const { resultados, advertencias } = await analizarConIA(
    { texto: 'contrato de prueba con anticpo y polizas', paginas: [] },
    criteriosDe(2)
  )

  assert.equal(resultados.length, 2)
  assert.equal(resultados[0].criterio_id, 1)
  assert.equal(resultados[0].estado, 'cumple')
  assert.equal(resultados[0].cumple, true)
  assert.equal(resultados[0].confianza, 0.9)
  assert.deepEqual(resultados[0].evidencia, ['texto'])
  assert.equal(resultados[1].criterio_id, 2)
  assert.equal(resultados[1].estado, 'parcial')
  assert.equal(resultados[1].requiere_revision_humana, true)
  assert.ok(Array.isArray(advertencias))
  assert.equal(llamadas.length, 1)
})

test('analizarConIA divide en lotes de 5 criterios', async () => {
  globalThis.fetch = respuestaMock
  await analizarConIA({ texto: 'documento de prueba', paginas: [] }, criteriosDe(12))
  assert.equal(llamadas.length, 3)
})

test('el prompt incluye los sub-requisitos del criterio', async () => {
  globalThis.fetch = respuestaMock
  await analizarConIA({ texto: 'documento de prueba', paginas: [] }, criteriosDe(1))
  const texto = JSON.stringify(llamadas[0].body)
  assert.match(texto, /Copias f[ií]sicas/)
  assert.match(texto, /Carta de no siniestro/)
})

test('usa salida JSON estructurada según el proveedor', async () => {
  globalThis.fetch = respuestaMock
  await analizarConIA({ texto: 'documento de prueba', paginas: [] }, criteriosDe(1))
  const { url, body } = llamadas[0]
  if (String(url).includes('generativelanguage')) {
    assert.equal(body.generationConfig.responseMimeType, 'application/json')
    assert.ok(body.generationConfig.responseSchema)
  } else {
    assert.equal(body.response_format.type, 'json_schema')
    assert.equal(body.temperature, 0)
  }
})

test('reintenta automáticamente ante un 503 transitorio', async () => {
  let intentos = 0
  globalThis.fetch = async (url, options) => {
    intentos += 1
    if (intentos === 1) {
      return {
        ok: false,
        status: 503,
        json: async () => ({}),
        text: async () => '{"error":{"message":"high demand","status":"UNAVAILABLE"}}'
      }
    }
    return respuestaMock(url, options)
  }
  const { resultados } = await analizarConIA({ texto: 'documento de prueba', paginas: [] }, criteriosDe(1))
  assert.equal(intentos, 2)
  assert.equal(resultados.length, 1)
  assert.equal(resultados[0].estado, 'cumple')
})
