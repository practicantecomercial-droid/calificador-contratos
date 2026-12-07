import test from 'node:test'
import assert from 'node:assert/strict'

import { extraerDocumento, esImagen, UMBRAL_VISION } from '../src/extract.js'
import { guardarDocumento, obtenerDocumento, eliminarDocumento } from '../src/documentos.js'
import { visionDisponible, rasterizarPdf } from '../src/render.js'

test('esImagen reconoce extensiones de imagen válidas', () => {
  assert.equal(esImagen('foto.png'), true)
  assert.equal(esImagen('foto.JPG'), true)
  assert.equal(esImagen('foto.webp'), true)
  assert.equal(esImagen('contrato.pdf'), false)
  assert.equal(esImagen('carta.docx'), false)
})

test('extraerDocumento marca imágenes como que requieren visión', async () => {
  const res = await extraerDocumento(Buffer.from('contenido-falso'), 'pagina.png')
  assert.equal(res.tipo, 'imagen')
  assert.equal(res.mime, 'image/png')
  assert.equal(res.texto, '')
  assert.equal(res.paginas.length, 1)
  assert.equal(res.paginas[0].requiereVision, true)
})

test('extraerDocumento rechaza formatos no soportados', async () => {
  await assert.rejects(
    () => extraerDocumento(Buffer.from('x'), 'notas.txt'),
    /Formato no soportado/
  )
})

test('umbral de visión es positivo', () => {
  assert.ok(UMBRAL_VISION > 0)
})

test('caché de documentos guarda, recupera y elimina', () => {
  const buffer = Buffer.from('pdf-falso')
  const id = guardarDocumento({
    buffer,
    nombre: 'contrato.pdf',
    texto: 'hola',
    paginas: [{ numero: 1, texto: 'hola', caracteres: 4, requiereVision: false }],
    tipo: 'pdf',
    mime: 'application/pdf'
  })

  const doc = obtenerDocumento(id)
  assert.ok(doc)
  assert.equal(doc.nombre, 'contrato.pdf')
  assert.equal(doc.tipo, 'pdf')
  assert.equal(doc.buffer.toString(), 'pdf-falso')

  eliminarDocumento(id)
  assert.equal(obtenerDocumento(id), null)
})

test('obtenerDocumento tolera ids inválidos', () => {
  assert.equal(obtenerDocumento(null), null)
  assert.equal(obtenerDocumento('no-existe'), null)
})

test('visionDisponible devuelve un booleano', () => {
  assert.equal(typeof visionDisponible(), 'boolean')
})

test('rasterizarPdf falla con un PDF inválido', async () => {
  if (!visionDisponible()) return
  await assert.rejects(
    () => rasterizarPdf(Buffer.from('esto no es un pdf'), { maxPaginas: 1 }),
    /rasterizar/
  )
})
