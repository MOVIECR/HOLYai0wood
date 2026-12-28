#!/usr/bin/env python3
"""Regresión kernel Kaggle v2/v3 (log real):
1) NameError: name 'true' is not defined -> ningún literal JSON en el código.
2) La celda de render corría pipeline --render SIN motor (dry_run) -> el
   cuaderno debe ser la celda única v4.0 con sd-server real (ONE_CELL.py).
"""
import ast
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import make_kaggle_notebook as mk  # noqa: E402


def fuentes_codigo(nb):
    for c in nb["cells"]:
        if c.get("cell_type") != "code":
            continue
        src = "".join(c["source"]) if isinstance(c["source"], list) else c["source"]
        lineas = [ln for ln in src.splitlines() if ln.strip() and ln.strip()[0] not in "!%"]
        yield "\n".join(lineas)


class TestNotebookKaggle(unittest.TestCase):
    def test_es_la_celda_unica_v4(self):
        nb = mk.build_notebook()
        todo = "\n".join(fuentes_codigo(nb))
        self.assertIn("UNA SOLA CELDA", todo)
        self.assertIn("sd-server listo", todo)
        self.assertIn("--engine-url", todo)
        self.assertIn("CALIBRACION_JSONL", todo)

    def test_sin_literales_json_en_codigo(self):
        nb = mk.build_notebook()
        for src in fuentes_codigo(nb):
            for nodo in ast.walk(ast.parse(src)):
                if isinstance(nodo, ast.Name):
                    self.assertNotIn(nodo.id, ("true", "false", "null"), src[:200])

    def test_cada_celda_compila(self):
        nb = mk.build_notebook()
        for src in fuentes_codigo(nb):
            compile(src, "<celda-kaggle>", "exec")


if __name__ == "__main__":
    unittest.main()
