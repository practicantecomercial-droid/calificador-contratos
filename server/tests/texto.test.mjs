import test from 'node:test'
import assert from 'node:assert/strict'

import { normalizarTextoExtraido, evaluarCalidadTexto, requiereVision, UMBRAL_VISION } from '../src/texto.js'

test('normalizarTextoExtraido une palabras cortadas por guion de salto de línea', () => {
  assert.equal(normalizarTextoExtraido('docu-\nmento'), 'documento')
  assert.equal(normalizarTextoExtraido('sumi-\n  nistro'), 'suministro')
})

test('normalizarTextoExtraido expande ligaduras y quita caracteres invisibles', () => {
  assert.equal(normalizarTextoExtraido('ﬁnanciero ﬂexible'), 'financiero flexible')
  assert.equal(normalizarTextoExtraido('con\u00ADtrato\u200B'), 'contrato')
})

test('normalizarTextoExtraido colapsa espacios y saltos excesivos', () => {
  assert.equal(normalizarTextoExtraido('a   b\t\tc'), 'a b c')
  assert.equal(normalizarTextoExtraido('a\n\n\n\nb'), 'a\n\nb')
  assert.equal(normalizarTextoExtraido('  hola  '), 'hola')
})

test('evaluarCalidadTexto mide letras y reemplazos', () => {
  const q = evaluarCalidadTexto('Anticipo 40% saldo 60%')
  assert.equal(q.caracteres, 22)
  assert.equal(q.letras, 13)
  assert.ok(q.ratioLetras > 0.5)
  assert.equal(q.reemplazos, 0)

  const roto = evaluarCalidadTexto('Contrato \uFFFD\uFFFD\uFFFD ilegible')
  assert.equal(roto.reemplazos, 3)
})

test('requiereVision marca páginas con texto insuficiente', () => {
  assert.equal(requiereVision(''), true)
  assert.equal(requiereVision('Firma'), true)
  assert.equal(requiereVision('x'.repeat(UMBRAL_VISION + 10)), false)
})

test('requiereVision marca páginas con muchos caracteres de reemplazo', () => {
  const roto = 'Contrato \uFFFD'.repeat(20)
  assert.equal(requiereVision(roto), true)
})

test('requiereVision marca páginas casi sin letras (tablas/escaneos)', () => {
  const soloNumeros = '123 456 789 987 654 321 111 222 333 444 555 666 777 888'
  assert.equal(requiereVision(soloNumeros), true)
})

test('requiereVision no marca texto normal', () => {
  const texto = 'Este contrato regula el suministro de puertas de madera para zonas comunes.'
  assert.equal(requiereVision(texto), false)
})

test('UMBRAL_VISION es positivo', () => {
  assert.ok(UMBRAL_VISION > 0)
})
