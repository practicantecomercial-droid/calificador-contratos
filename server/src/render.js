import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(__dirname, '..', '..')
const SCRIPT = join(REPO_ROOT, 'evaluador-python', 'scripts', 'render_pdf.py')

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
  return esRuta ? existsSync(python) : true
}

export function visionDisponible() {
  return existsSync(SCRIPT) && pythonDisponible()
}

export async function rasterizarPdf(buffer, { paginas, maxPaginas = 10, ancho = 1400, calidad = 75 } = {}) {
  if (!existsSync(SCRIPT)) {
    throw new Error('No se encontró el script de rasterizado (evaluador-python/scripts/render_pdf.py).')
  }

  const python = resolverPython()
  const dir = mkdtempSync(join(tmpdir(), 'calificador-render-'))
  const archivo = join(dir, 'documento.pdf')

  try {
    writeFileSync(archivo, buffer)
    const args = [SCRIPT, archivo, '--max-pages', String(maxPaginas), '--width', String(ancho), '--quality', String(calidad)]
    if (Array.isArray(paginas) && paginas.length > 0) args.push('--pages', paginas.join(','))

    let stdout
    try {
      const res = await execFileAsync(python, args, {
        maxBuffer: 200 * 1024 * 1024,
        timeout: 120000,
        windowsHide: true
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
      throw new Error(`No se pudo rasterizar el PDF: ${mensaje}`)
    }

    let data
    try {
      data = JSON.parse(stdout)
    } catch {
      throw new Error('Respuesta inválida del rasterizador de PDF.')
    }
    if (data?.error) throw new Error(data.error)
    return {
      totalPaginas: data?.total_paginas || 0,
      paginas: Array.isArray(data?.paginas) ? data.paginas : []
    }
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // limpieza best-effort
    }
  }
}
