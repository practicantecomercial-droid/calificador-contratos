import json
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from engine import evaluar_documento


def _payload():
    if len(sys.argv) > 1:
        return json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    data = sys.stdin.buffer.read()
    if not data:
        return {}
    return json.loads(data.decode("utf-8"))


def main():
    payload = _payload()
    documento = payload.get("documento") or {}
    criterios = payload.get("criterios")
    usar_semantica = bool(payload.get("usar_semantica", True))
    reporte = evaluar_documento(
        documento,
        criterios=criterios,
        usar_semantica=usar_semantica,
        usar_llm=False,
        metadatos=True,
    )
    json.dump(reporte, sys.stdout, ensure_ascii=False, default=str)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        json.dump({"error": str(exc)}, sys.stdout, ensure_ascii=False)
        sys.exit(1)
