import { Router } from 'express'
import multer from 'multer'
import { readData, writeData, nextId } from './store.js'
import { extraerDocumento } from './extractor.js'
import { guardarDocumento, obtenerDocumento } from './documentos.js'
import { visionDisponible } from './render.js'
import { analizarConIA, apiKeyDisponible, eliminarApiKey, guardarConfigIA, obtenerConfigIA, probarConexionIA } from './ai.js'
import { analizarLocal } from './local.js'
import { analizarConMotor, motorDisponible } from './motor.js'

const router = Router()
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } })

const ESTADOS = ['cumple', 'parcial', 'no_cumple', 'sin_evaluar']

function normalizarEstado(it) {
  const estado = ESTADOS.includes(it.estado) ? it.estado : (it.cumple ? 'cumple' : 'no_cumple')
  return {
    criterio_id: it.criterio_id ?? null,
    criterio_texto: it.criterio_texto ?? '',
    cumple: estado === 'cumple',
    estado,
    confianza: typeof it.confianza === 'number' ? it.confianza : null,
    observacion: it.observacion ?? ''
  }
}

function conteoEstados(items) {
  const conteo = { cumple: 0, parcial: 0, no_cumple: 0, sin_evaluar: 0 }
  for (const it of items) {
    const est = ESTADOS.includes(it.estado) ? it.estado : (it.cumple ? 'cumple' : 'no_cumple')
    conteo[est] += 1
  }
  const total = items.length
  const puntaje = total === 0 ? 0 : Math.round(((conteo.cumple + 0.5 * conteo.parcial) / total) * 100)
  return { ...conteo, total, puntaje }
}

// ── Documento ───────────────────────────────────────────────
router.post('/extraer', upload.single('documento'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No se recibió archivo' })
    const extraido = await extraerDocumento(req.file.buffer, req.file.originalname)
    const documentoId = guardarDocumento({
      buffer: req.file.buffer,
      nombre: req.file.originalname,
      texto: extraido.texto,
      paginas: extraido.paginas,
      tipo: extraido.tipo,
      mime: extraido.mime,
      campos: extraido.campos,
      camposVacios: extraido.camposVacios
    })
    const paginasVision = extraido.paginas.filter((p) => p.requiereVision).length
    res.json({
      nombre: req.file.originalname,
      texto: extraido.texto,
      documentoId,
      tipo: extraido.tipo,
      paginas: extraido.paginas.map((p) => ({
        numero: p.numero,
        caracteres: p.caracteres,
        requiereVision: p.requiereVision,
        ocr: Boolean(p.ocr)
      })),
      paginasVision,
      requiereVision: paginasVision > 0,
      visionDisponible: visionDisponible(),
      fuenteExtraccion: extraido.fuenteExtraccion || 'js',
      ocrUsado: Boolean(extraido.ocrUsado)
    })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

router.get('/ia/disponible', (req, res) => {
  res.json({ disponible: apiKeyDisponible() })
})

router.get('/ia/config', (req, res) => {
  res.json({ ...obtenerConfigIA(), visionDisponible: visionDisponible(), motorDisponible: motorDisponible() })
})

router.put('/ia/config', async (req, res) => {
  try {
    const { apiKey, modelo, proveedor, probar } = req.body || {}
    const estado = guardarConfigIA({ apiKey, modelo, proveedor })
    let prueba = null
    if (probar) {
      const clavePrueba = typeof apiKey === 'string' && apiKey.trim() ? apiKey : undefined
      prueba = await probarConexionIA(clavePrueba, proveedor)
    }
    res.json({ ...estado, prueba })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

router.post('/ia/probar', async (req, res) => {
  try {
    const { apiKey, proveedor } = req.body || {}
    const clave = typeof apiKey === 'string' ? apiKey : undefined
    const resultado = await probarConexionIA(clave, proveedor)
    res.json(resultado)
  } catch (error) {
    res.status(500).json({ ok: false, mensaje: error.message })
  }
})

router.delete('/ia/config/key', (req, res) => {
  try {
    const proveedor = req.query?.proveedor
    const estado = eliminarApiKey(proveedor)
    res.json({ ...estado, eliminada: true })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

router.post('/analizar', async (req, res) => {
  try {
    const { documentoId, texto, criterios, modo } = req.body || {}
    if (!criterios || !Array.isArray(criterios)) {
      return res.status(400).json({ error: 'criterios requeridos' })
    }

    let documento
    if (documentoId) {
      const guardado = obtenerDocumento(documentoId)
      if (!guardado) {
        return res.status(404).json({ error: 'El documento expiró. Vuelve a subirlo.' })
      }
      documento = {
        texto: guardado.texto,
        buffer: guardado.buffer,
        nombre: guardado.nombre,
        paginas: guardado.paginas,
        tipo: guardado.tipo,
        mime: guardado.mime,
        campos: guardado.campos || {},
        camposVacios: guardado.camposVacios || []
      }
    } else if (typeof texto === 'string' && texto.trim()) {
      documento = { texto, paginas: [] }
    } else {
      return res.status(400).json({ error: 'documentoId o texto requeridos' })
    }

    const { resultados, advertencias } = await analizarConIA(documento, criterios, { modo })
    res.json({ resultados, advertencias })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

router.post('/analizar-local', async (req, res) => {
  try {
    const { documentoId, texto, criterios } = req.body || {}
    if (!criterios || !Array.isArray(criterios)) {
      return res.status(400).json({ error: 'criterios requeridos' })
    }

    let documento = { texto: '', paginas: [], nombre: 'documento', formato: 'txt', campos: {}, camposVacios: [] }
    if (documentoId) {
      const guardado = obtenerDocumento(documentoId)
      if (!guardado) {
        return res.status(404).json({ error: 'El documento expiró. Vuelve a subirlo.' })
      }
      documento = {
        texto: guardado.texto || '',
        paginas: guardado.paginas || [],
        nombre: guardado.nombre || 'documento',
        formato: guardado.tipo || 'txt',
        campos: guardado.campos || {},
        camposVacios: guardado.camposVacios || []
      }
    } else if (typeof texto === 'string' && texto.trim()) {
      documento = { texto, paginas: [], nombre: 'documento', formato: 'txt', campos: {}, camposVacios: [] }
    } else {
      return res.status(400).json({ error: 'documentoId o texto requeridos' })
    }

    if (motorDisponible()) {
      const salida = await analizarConMotor({
        texto: documento.texto,
        paginas: documento.paginas,
        nombre: documento.nombre,
        formato: documento.formato,
        campos: documento.campos,
        camposVacios: documento.camposVacios,
        criterios
      })
      return res.json({ ...salida, fuente: 'motor-python' })
    }

    const resultados = analizarLocal(documento.texto, criterios)
    res.json({ resultados, fuente: 'local-js', advertencias: ['Motor Python no disponible; se usó el análisis local básico.'] })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ── Criterios ───────────────────────────────────────────────
router.get('/criterios', (req, res) => {
  const data = readData()
  res.json(data.criterios)
})

router.post('/criterios', (req, res) => {
  const { texto } = req.body || {}
  if (!texto || !texto.trim()) {
    return res.status(400).json({ error: 'texto requerido' })
  }
  const data = readData()
  const criterio = { id: nextId(data.criterios), texto: texto.trim() }
  data.criterios.push(criterio)
  writeData(data)
  res.status(201).json(criterio)
})

router.put('/criterios/:id', (req, res) => {
  const { texto } = req.body || {}
  const data = readData()
  const criterio = data.criterios.find((c) => c.id === Number(req.params.id))
  if (!criterio) return res.status(404).json({ error: 'no encontrado' })
  if (!texto || !texto.trim()) return res.status(400).json({ error: 'texto requerido' })
  criterio.texto = texto.trim()
  writeData(data)
  res.json(criterio)
})

router.delete('/criterios/:id', (req, res) => {
  const data = readData()
  data.criterios = data.criterios.filter((c) => c.id !== Number(req.params.id))
  for (const ev of data.evaluaciones) {
    ev.items = ev.items.filter((it) => it.criterio_id !== Number(req.params.id))
  }
  writeData(data)
  res.json({ ok: true })
})

router.put('/criterios/:id/mover', (req, res) => {
  const { direccion } = req.body || {}
  const data = readData()
  const idx = data.criterios.findIndex((c) => c.id === Number(req.params.id))
  if (idx === -1) return res.status(404).json({ error: 'no encontrado' })
  const destino = direccion === 'arriba' ? idx - 1 : direccion === 'abajo' ? idx + 1 : -1
  if (destino < 0 || destino >= data.criterios.length) return res.json({ ok: false })
  const [item] = data.criterios.splice(idx, 1)
  data.criterios.splice(destino, 0, item)
  writeData(data)
  res.json({ ok: true })
})

// ── Evaluaciones ────────────────────────────────────────────
router.get('/evaluaciones', (req, res) => {
  const data = readData()
  const evaluaciones = data.evaluaciones
    .map((e) => {
      const c = conteoEstados(e.items)
      return {
        id: e.id,
        nombre_contrato: e.nombre_contrato,
        fecha: e.fecha,
        ...c
      }
    })
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.id - a.id))
  res.json(evaluaciones)
})

router.get('/evaluaciones/:id', (req, res) => {
  const data = readData()
  const ev = data.evaluaciones.find((e) => e.id === Number(req.params.id))
  if (!ev) return res.status(404).json({ error: 'no encontrada' })
  res.json(ev)
})

router.post('/evaluaciones', (req, res) => {
  const { nombre_contrato, fecha, observacion_general = '', items = [] } = req.body || {}
  if (!nombre_contrato || !nombre_contrato.trim()) {
    return res.status(400).json({ error: 'nombre_contrato requerido' })
  }
  if (!Array.isArray(items)) return res.status(400).json({ error: 'items inválido' })

  const data = readData()
  const fechaFinal = fecha || new Date().toISOString().slice(0, 10)
  const evaluacion = {
    id: nextId(data.evaluaciones),
    nombre_contrato: nombre_contrato.trim(),
    fecha: fechaFinal,
    observacion_general,
    items: items.map(normalizarEstado)
  }
  data.evaluaciones.push(evaluacion)
  writeData(data)
  res.status(201).json({ id: evaluacion.id })
})

router.put('/evaluaciones/:id', (req, res) => {
  const { nombre_contrato, fecha, observacion_general = '', items = [] } = req.body || {}
  const data = readData()
  const ev = data.evaluaciones.find((e) => e.id === Number(req.params.id))
  if (!ev) return res.status(404).json({ error: 'no encontrada' })
  if (!nombre_contrato || !nombre_contrato.trim()) {
    return res.status(400).json({ error: 'nombre_contrato requerido' })
  }
  ev.nombre_contrato = nombre_contrato.trim()
  ev.fecha = fecha || ev.fecha
  ev.observacion_general = observacion_general
  ev.items = items.map(normalizarEstado)
  writeData(data)
  res.json({ ok: true })
})

router.delete('/evaluaciones/:id', (req, res) => {
  const data = readData()
  data.evaluaciones = data.evaluaciones.filter((e) => e.id !== Number(req.params.id))
  writeData(data)
  res.json({ ok: true })
})

export default router
