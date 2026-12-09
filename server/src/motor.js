import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(__dirname, '..', '..')
const SCRIPT = join(REPO_ROOT, 'evaluador-python', 'scripts', 'evaluar.py')

function resolverPython() {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN
  const venvWin = join(REPO_ROOT, 'evaluador-python', '.venv', 'Scripts', 'python.exe')
  const venvNix = join(REPO_ROOT, 'evaluador-python', '.venv', 'bin', 'python')
  if (existsSync(venvWin)) return venvWin
  if (existsSync(venvNix)) return venvNix
  return process.platform === 'win32' ? 'python' : 'python3'
}

export function motorDisponible() {
  const python = resolverPython()
  const esRuta = python.includes('/') || python.includes('\\')
  return existsSync(SCRIPT) && (esRuta ? existsSync(python) : true)
}

function numeroDesdeGc(id) {
  const m = /^GC-(\d{1,2})$/i.exec(String(id || '').trim())
  return m ? Number(m[1]) : null
}

export function mapEstado(estado) {
  switch (estado) {
    case 'CUMPLE': return 'cumple'
    case 'PARCIAL': return 'parcial'
    case 'NO CUMPLE': return 'no_cumple'
    case 'NO IDENTIFICADO': return 'no_identificado'
    case 'REVISIÓN HUMANA': return 'revision_humana'
    case 'NO APLICA': return 'no_aplica'
    default: return 'no_identificado'
  }
}

export function estadoWeb(estadoMotor) {
  const m = mapEstado(estadoMotor)
  if (m === 'cumple') return 'cumple'
  if (m === 'parcial' || m === 'revision_humana') return 'parcial'
  return 'no_cumple'
}

function resumenSubrequisitos(resultado) {
  const subs = Array.isArray(resultado.subrequisitos) ? resultado.subrequisitos : []
  const evidencia = []
  const faltantes = []
  for (const sub of subs) {
    const texto = sub.texto || sub.subrequisito_id
    if (sub.estado === 'CUMPLE') evidencia.push(texto)
    else if (sub.estado === 'NO CUMPLE' || sub.estado === 'NO IDENTIFICADO') faltantes.push(texto)
    else if (sub.estado === 'REVISIÓN HUMANA') faltantes.push(`${texto} (revisar)`)
  }
  if (evidencia.length === 0 && Array.isArray(resultado.evidencia)) {
    for (const ev of resultado.evidencia.slice(0, 3)) {
      if (ev?.texto) evidencia.push(String(ev.texto).slice(0, 140))
    }
  }
  return { evidencia, faltantes }
}

function normalizarResultado(resultado) {
  const criterioId = numeroDesdeGc(resultado.criterio_id)
  const estadoMotor = resultado.estado || 'NO IDENTIFICADO'
  const { evidencia, faltantes } = resumenSubrequisitos(resultado)
  return {
    criterio_id: criterioId,
    criterio_gc: resultado.criterio_id,
    estado: estadoWeb(estadoMotor),
    estado_motor: mapEstado(estadoMotor),
    cumple: estadoMotor === 'CUMPLE',
    confianza: typeof resultado.confianza === 'number' ? resultado.confianza : null,
    evidencia,
    faltantes,
    justificacion: resultado.observacion || '',
    requiere_revision_humana: Boolean(resultado.requiere_revision_humana) || estadoMotor === 'REVISIÓN HUMANA',
    alcance: resultado.alcance || 'DOCUMENTAL'
  }
}

export async function analizarConMotor({ texto, paginas, nombre, formato, campos, camposVacios, tablas, criterios }) {
  if (!motorDisponible()) {
    throw new Error('Motor Python no disponible en este equipo.')
  }

  const ids = Array.isArray(criterios) && criterios.length
    ? criterios.map((c) => `GC-${String(c.id).padStart(2, '0')}`)
    : null

  const payload = {
    documento: {
      ruta: nombre || 'documento',
      formato: formato || 'txt',
      texto: texto || '',
      paginas: Array.isArray(paginas) && paginas.length
        ? paginas.map((p, i) => ({
            pagina: p.numero || i + 1,
            texto: p.texto || '',
            caracteres: typeof p.caracteres === 'number' ? p.caracteres : (p.texto || '').length,
            ocr: false
          }))
        : [{ pagina: 1, texto: texto || '', caracteres: (texto || '').length, ocr: false }],
      campos: campos && typeof campos === 'object' ? campos : {},
      campos_vacios: Array.isArray(camposVacios) ? camposVacios : [],
      tablas: Array.isArray(tablas) ? tablas : []
    },
    criterios: ids,
    usar_semantica: true
  }

  const python = resolverPython()
  const dir = mkdtempSync(join(tmpdir(), 'calificador-motor-'))
  const entrada = join(dir, 'input.json')
  let stdout
  try {
    writeFileSync(entrada, JSON.stringify(payload), 'utf8')
    const res = await execFileAsync(python, [SCRIPT, entrada], {
      maxBuffer: 50 * 1024 * 1024,
      timeout: 120000,
      windowsHide: true,
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }
    })
    stdout = res.stdout
  } catch (error) {
    const salida = (error.stdout || '').trim()
    let mensaje = error.message
    if (salida) {
      try {
        const data = JSON.parse(salida)
        if (data?.error) mensaje = data.error
      } catch {
        mensaje = salida.slice(0, 300)
      }
    }
    throw new Error(`No se pudo ejecutar el motor: ${mensaje}`)
  } finally {
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* noop */ }
  }

  let reporte
  try {
    reporte = JSON.parse(stdout)
  } catch {
    throw new Error('Respuesta inválida del motor de evaluación.')
  }
  if (reporte?.error) throw new Error(reporte.error)

  const resultados = Array.isArray(reporte.criterios)
    ? reporte.criterios.map(normalizarResultado).filter((r) => Number.isFinite(r.criterio_id))
    : []

  return {
    resultados,
    resumen: reporte.resumen || null,
    advertencias: Array.isArray(reporte.advertencias) ? reporte.advertencias : [],
    motor: {
      disponible: true,
      version_kb: reporte.version_kb || null,
      criterios_evaluados: resultados.length
    }
  }
}
