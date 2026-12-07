import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import mammoth from 'mammoth'

export const UMBRAL_VISION = 40

const MIME_IMAGEN = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
}

export const EXTENSIONES_IMAGEN = Object.keys(MIME_IMAGEN)

function extension(nombre) {
  const n = (nombre || '').toLowerCase()
  const punto = n.lastIndexOf('.')
  return punto === -1 ? '' : n.slice(punto)
}

export function esImagen(nombre) {
  return Boolean(MIME_IMAGEN[extension(nombre)])
}

async function extraerPdf(buffer) {
  const doc = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise
  const paginas = []
  let textoTotal = ''
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const content = await page.getTextContent()
    const texto = content.items
      .map((it) => (typeof it.str === 'string' ? it.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    paginas.push({
      numero: i,
      texto,
      caracteres: texto.length,
      requiereVision: texto.length < UMBRAL_VISION
    })
    if (texto) textoTotal += texto + '\n'
  }
  return { texto: textoTotal.trim(), paginas, tipo: 'pdf', mime: 'application/pdf' }
}

async function extraerWord(buffer) {
  const result = await mammoth.extractRawText({ buffer })
  const texto = (result.value || '').replace(/\s+/g, ' ').trim()
  return {
    texto,
    paginas: [{ numero: 1, texto, caracteres: texto.length, requiereVision: false }],
    tipo: 'docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  }
}

function extraerImagen(buffer, nombre) {
  const mime = MIME_IMAGEN[extension(nombre)]
  return {
    texto: '',
    paginas: [{ numero: 1, texto: '', caracteres: 0, requiereVision: true }],
    tipo: 'imagen',
    mime
  }
}

export async function extraerDocumento(buffer, nombreArchivo) {
  const nombre = (nombreArchivo || '').toLowerCase()
  if (nombre.endsWith('.pdf')) return extraerPdf(buffer)
  if (nombre.endsWith('.docx') || nombre.endsWith('.doc')) return extraerWord(buffer)
  if (esImagen(nombre)) return extraerImagen(buffer, nombre)
  throw new Error('Formato no soportado. Usa PDF, Word (.docx/.doc) o imagen (.png/.jpg/.jpeg/.webp).')
}

export async function extraerTexto(buffer, nombreArchivo) {
  const { texto } = await extraerDocumento(buffer, nombreArchivo)
  return texto
}
