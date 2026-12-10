export const UMBRAL_VISION = 40

const LIGADURAS = {
  'ﬁ': 'fi',
  'ﬂ': 'fl',
  'ﬀ': 'ff',
  'ﬃ': 'ffi',
  'ﬄ': 'ffl',
  'ﬅ': 'ft',
  'ﬆ': 'st'
}

const INVISIBLES = /[\u00AD\u200B-\u200D\uFEFF]/g

export function normalizarTextoExtraido(texto) {
  if (texto === null || texto === undefined) return ''
  let t = String(texto)
  t = t.normalize('NFKC')
  t = t.replace(INVISIBLES, '')
  t = t.replace(/[ﬁﬂﬀﬃﬄﬅﬆ]/g, (m) => LIGADURAS[m] || m)
  t = t.replace(/\r\n?/g, '\n')
  t = t.replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, '$1$2')
  t = t.replace(/[ \t\f\v]+/g, ' ')
  t = t.replace(/ *\n */g, '\n')
  t = t.replace(/\n{3,}/g, '\n\n')
  return t.trim()
}

export function evaluarCalidadTexto(texto) {
  const t = texto === null || texto === undefined ? '' : String(texto)
  const caracteres = t.length
  const letras = (t.match(/\p{L}/gu) || []).length
  const reemplazos = (t.match(/\uFFFD/g) || []).length
  const ratioLetras = caracteres ? letras / caracteres : 0
  return { caracteres, letras, reemplazos, ratioLetras }
}

export function requiereVision(texto, { umbral = UMBRAL_VISION } = {}) {
  const { caracteres, reemplazos, ratioLetras } = evaluarCalidadTexto(texto)
  if (caracteres < umbral) return true
  if (reemplazos >= 5 && reemplazos / caracteres > 0.02) return true
  if (ratioLetras < 0.35) return true
  return false
}
