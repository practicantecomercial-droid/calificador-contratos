import test from 'node:test'
import assert from 'node:assert'
import { mapEstado, estadoWeb, motorDisponible, analizarConMotor } from '../src/motor.js'

test('mapEstado traduce los 6 estados del motor', () => {
  assert.equal(mapEstado('CUMPLE'), 'cumple')
  assert.equal(mapEstado('PARCIAL'), 'parcial')
  assert.equal(mapEstado('NO CUMPLE'), 'no_cumple')
  assert.equal(mapEstado('NO IDENTIFICADO'), 'no_identificado')
  assert.equal(mapEstado('REVISIÓN HUMANA'), 'revision_humana')
  assert.equal(mapEstado('NO APLICA'), 'no_aplica')
  assert.equal(mapEstado('desconocido'), 'no_identificado')
})

test('estadoWeb colapsa a los 3 estados de la UI', () => {
  assert.equal(estadoWeb('CUMPLE'), 'cumple')
  assert.equal(estadoWeb('PARCIAL'), 'parcial')
  assert.equal(estadoWeb('REVISIÓN HUMANA'), 'parcial')
  assert.equal(estadoWeb('NO CUMPLE'), 'no_cumple')
  assert.equal(estadoWeb('NO IDENTIFICADO'), 'no_cumple')
  assert.equal(estadoWeb('NO APLICA'), 'no_cumple')
})

test('motorDisponible devuelve un booleano', () => {
  assert.equal(typeof motorDisponible(), 'boolean')
})

test('analizarConMotor evalúa criterios con el motor Python', { skip: !motorDisponible() && 'motor Python no disponible' }, async () => {
  const salida = await analizarConMotor({
    texto: 'Forma de pago: anticipo del 40% y saldo del 60% contra entrega.',
    nombre: 'contrato.txt',
    formato: 'txt',
    criterios: [{ id: 2, texto: 'Forma de pago' }]
  })
  assert.ok(Array.isArray(salida.resultados))
  const r = salida.resultados.find((x) => x.criterio_id === 2)
  assert.ok(r, 'debe devolver GC-02 mapeado a 2')
  assert.ok(['cumple', 'parcial', 'no_cumple'].includes(r.estado))
  assert.equal(typeof r.estado_motor, 'string')
  assert.equal(salida.motor.disponible, true)
})
