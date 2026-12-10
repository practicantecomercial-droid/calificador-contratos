import test, { after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

const fetchOriginal = globalThis.fetch
const envOriginal = {
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY
}

process.env.OPENAI_API_KEY = 'fake-openai'
process.env.GEMINI_API_KEY = 'fake-gemini'

const { analizarConIA, contextoDocumento } = await import('../src/ai.js')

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

test('el prompt describe 5 estados, sub-requisitos y contexto del contrato', async () => {
  globalThis.fetch = respuestaMock
  await analizarConIA(
    {
      texto: 'CONTRATO NO. 2780477\nValor Contrato: 17.746.429',
      paginas: [],
      campos: { 'tipo contrato': 'SUMINISTRO DE MATERIALES', 'valor contrato': '17.746.429' }
    },
    criteriosDe(1)
  )
  const texto = JSON.stringify(llamadas[0].body)
  assert.match(texto, /no_identificado/)
  assert.match(texto, /no_aplica/)
  assert.match(texto, /CONTEXTO DEL CONTRATO/)
  assert.match(texto, /SUMINISTRO DE MATERIALES/)
  assert.match(texto, /m[ií]nimo/i)
})

test('mapea no_identificado a parcial con detalle y revisión humana', async () => {
  globalThis.fetch = async (url, options) => {
    const item = {
      criterio_id: 1,
      estado: 'no_identificado',
      confianza: 0.4,
      evidencia: [],
      faltantes: ['Forma de pago'],
      justificacion: 'No consta en el contrato.',
      requiere_revision_humana: false
    }
    const payload = String(url).includes('generativelanguage')
      ? { candidates: [{ content: { parts: [{ text: JSON.stringify({ resultados: [item] }) }] } }] }
      : { choices: [{ message: { content: JSON.stringify({ resultados: [item] }) } }] }
    llamadas.push({ url, body: JSON.parse(options.body) })
    return { ok: true, status: 200, json: async () => payload, text: async () => JSON.stringify(payload) }
  }
  const { resultados } = await analizarConIA({ texto: 'documento', paginas: [] }, criteriosDe(1))
  assert.equal(resultados[0].estado, 'parcial')
  assert.equal(resultados[0].estado_detalle, 'no_identificado')
  assert.equal(resultados[0].cumple, false)
  assert.equal(resultados[0].requiere_revision_humana, true)
})

test('mapea no_aplica a parcial con detalle y revisión humana', async () => {
  globalThis.fetch = async (url, options) => {
    const item = {
      criterio_id: 1,
      estado: 'no_aplica',
      confianza: 0.9,
      evidencia: [],
      faltantes: [],
      justificacion: 'No aplica a un contrato de solo suministro.',
      requiere_revision_humana: false
    }
    const payload = String(url).includes('generativelanguage')
      ? { candidates: [{ content: { parts: [{ text: JSON.stringify({ resultados: [item] }) }] } }] }
      : { choices: [{ message: { content: JSON.stringify({ resultados: [item] }) } }] }
    llamadas.push({ url, body: JSON.parse(options.body) })
    return { ok: true, status: 200, json: async () => payload, text: async () => JSON.stringify(payload) }
  }
  const { resultados } = await analizarConIA({ texto: 'documento', paginas: [] }, criteriosDe(1))
  assert.equal(resultados[0].estado, 'parcial')
  assert.equal(resultados[0].estado_detalle, 'no_aplica')
  assert.equal(resultados[0].requiere_revision_humana, true)
})

test('infiere el número de contrato desde el texto cuando no hay campos', async () => {
  globalThis.fetch = respuestaMock
  await analizarConIA({ texto: 'CONTRATO NO. 2780477\ncontenido', paginas: [] }, criteriosDe(1))
  const texto = JSON.stringify(llamadas[0].body)
  assert.match(texto, /2780477/)
})

test('contextoDocumento lee el valor de los campos en formato ERP', () => {
  const contexto = contextoDocumento({
    texto: 'CONTRATO NO. 2780477',
    campos: {
      'tipo contrato': { etiqueta: 'Tipo Contrato', valor: 'SUMINISTRO DE MATERIALES', vacio: false },
      'valor contrato': { etiqueta: 'Valor Contrato', valor: '17.746.429', vacio: false },
      'forma de pago': { etiqueta: 'Forma de Pago', valor: '', vacio: true }
    }
  })
  assert.match(contexto, /tipo contrato: SUMINISTRO DE MATERIALES/)
  assert.match(contexto, /valor contrato: 17\.746\.429/)
  assert.match(contexto, /número de contrato: 2780477/)
  assert.doesNotMatch(contexto, /\[object Object\]/)
  assert.doesNotMatch(contexto, /forma de pago:/)
})
