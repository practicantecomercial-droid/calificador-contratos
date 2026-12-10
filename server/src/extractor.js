import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { extraerDocumento as extraerJs } from './extract.js'
import { normalizarTextoExtraido, requiereVision } from './texto.js'

const execFileAsync = promisify(execFile)
const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(__dirname, '..', '..')
const SCRIPT = join(REPO_ROOT, 'evaluador-python', 'scripts', 'extraer.py')

function resolverPython() {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN
  const venvWin = join(REPO_ROOT, 'evaluador-python', '.venv', 'Scripts', 'python.exe')
  const venvNix = join(REPO_ROOT, 'evaluador-python', '.venv', 'bin', 'python')
  if (existsSync(venvWin)) return venvWin
  if (existsSync(venvNix)) return venvNix
  return process.platform === 'win32' ? 'python' : 'python3'
}

function pythonDisponible() {
  const python = resolverPython()
  const esRuta = python.includes('/') || python.includes('\\')
  return existsSync(SCRIPT) && (esRuta ? existsSync(python) : true)
}

function esSoportado(nombre) {
  const ext = extname((nombre || '').toLowerCase())
  return ['.pdf', '.docx', '.doc', '.png', '.jpg', '.jpeg', '.tif', '.tiff', '.bmp', '.webp'].includes(ext)
}

export async function extraerConPython(buffer, nombreArchivo) {
  if (!pythonDisponible() || !esSoportado(nombreArchivo)) return null
  const python = resolverPython()
  const dir = mkdtempSync(join(tmpdir(), 'calificador-extract-'))
  const ext = extname(nombreArchivo || '') || '.bin'
  const archivo = join(dir, `documento${ext}`)
  const entrada = join(dir, 'input.json')
  try {
    writeFileSync(archivo, buffer)
    writeFileSync(entrada, JSON.stringify({ ruta: archivo }), 'utf8')
    const { stdout } = await execFileAsync(python, [SCRIPT, entrada], {
      maxBuffer: 100 * 1024 * 1024,
      timeout: 120000,
      windowsHide: true,
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }
    })
    const data = JSON.parse(stdout)
    if (data?.error) return null
    const paginas = Array.isArray(data.paginas) ? data.paginas : []
    return {
      texto: normalizarTextoExtraido(data.texto || ''),
      paginas: paginas.map((p, i) => {
        const textoPagina = normalizarTextoExtraido(p.texto || '')
        return {
          numero: p.pagina || i + 1,
          texto: textoPagina,
          caracteres: textoPagina.length,
          requiereVision: requiereVision(textoPagina),
          ocr: Boolean(p.ocr)
        }
      }),
      tipo: data.formato || ext.replace('.', ''),
      mime: undefined,
      campos: data.campos && typeof data.campos === 'object' ? data.campos : {},
      camposVacios: Array.isArray(data.campos_vacios) ? data.campos_vacios : [],
      fuenteExtraccion: 'python',
      ocrUsado: paginas.some((p) => p.ocr)
    }
  } catch {
    return null
  } finally {
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* noop */ }
  }
}

export async function extraerDocumento(buffer, nombreArchivo) {
  const py = await extraerConPython(buffer, nombreArchivo)
  if (py) return py
  const js = await extraerJs(buffer, nombreArchivo)
  return { ...js, campos: {}, camposVacios: [], fuenteExtraccion: 'js', ocrUsado: false }
}
