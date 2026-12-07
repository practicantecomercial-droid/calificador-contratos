"""Rasteriza páginas de un PDF a imágenes JPEG en base64.

Lo usa el servidor web (Node) para que la IA pueda "ver" contratos escaneados.
Devuelve JSON por stdout:

    {"total_paginas": 3, "paginas": [
        {"numero": 1, "ancho": 1400, "alto": 1980, "mime": "image/jpeg", "data": "<base64>"}
    ]}

Uso:
    python render_pdf.py archivo.pdf [--pages 1,2] [--max-pages 10]
                                    [--width 1400] [--quality 75]
"""
from __future__ import annotations

import argparse
import base64
import json
import sys
from pathlib import Path

try:  # PyMuPDF >= 1.24 usa el nombre "pymupdf"; versiones viejas usan "fitz"
    import pymupdf as fitz
except Exception:  # pragma: no cover
    import fitz  # type: ignore


def _parse_pages(valor: str | None):
    if not valor:
        return None
    paginas = set()
    for parte in valor.split(","):
        parte = parte.strip()
        if not parte:
            continue
        if "-" in parte:
            inicio, fin = parte.split("-", 1)
            for n in range(int(inicio), int(fin) + 1):
                paginas.add(n)
        else:
            paginas.add(int(parte))
    return paginas or None


def rasterizar(
    ruta: Path,
    paginas: set[int] | None = None,
    max_paginas: int = 10,
    ancho_objetivo: int = 1400,
    calidad: int = 75,
):
    resultados = []
    with fitz.open(ruta) as doc:
        total = doc.page_count
        for indice in range(total):
            numero = indice + 1
            if paginas is not None and numero not in paginas:
                continue
            if len(resultados) >= max_paginas:
                break
            page = doc.load_page(indice)
            ancho_pt = page.rect.width or 612
            zoom = max(1.0, min(3.0, ancho_objetivo / ancho_pt))
            matriz = fitz.Matrix(zoom, zoom)
            pix = page.get_pixmap(matrix=matriz, alpha=False)
            try:
                jpeg = pix.tobytes("jpeg", jpg_quality=calidad)
                mime = "image/jpeg"
            except Exception:
                jpeg = pix.tobytes("png")
                mime = "image/png"
            resultados.append(
                {
                    "numero": numero,
                    "ancho": pix.width,
                    "alto": pix.height,
                    "mime": mime,
                    "data": base64.b64encode(jpeg).decode("ascii"),
                }
            )
    return {"total_paginas": total, "paginas": resultados}


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Rasteriza páginas de un PDF a JPEG base64.")
    parser.add_argument("ruta", help="Ruta del PDF")
    parser.add_argument("--pages", default=None, help="Páginas a incluir, ej. 1,2,5-7")
    parser.add_argument("--max-pages", type=int, default=10)
    parser.add_argument("--width", type=int, default=1400)
    parser.add_argument("--quality", type=int, default=75)
    args = parser.parse_args(argv)

    ruta = Path(args.ruta)
    if not ruta.exists():
        print(json.dumps({"error": f"No existe el archivo: {ruta}"}))
        return 2

    try:
        salida = rasterizar(
            ruta,
            paginas=_parse_pages(args.pages),
            max_paginas=args.max_pages,
            ancho_objetivo=args.width,
            calidad=args.quality,
        )
    except Exception as exc:  # pragma: no cover - depende de archivos
        print(json.dumps({"error": str(exc)}))
        return 1

    sys.stdout.write(json.dumps(salida))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
