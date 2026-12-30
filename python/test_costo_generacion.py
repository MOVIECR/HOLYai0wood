"""La calculadora de costos debe dar las tarifas de lista exactas (dic 2026)."""
import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("costo", ROOT / "scripts" / "costo_generacion.py")
costo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(costo)


class TestCostoGeneracion(unittest.TestCase):
    def test_t4_1200s_un_plano(self):
        r = costo.costo_modal(1200, 1, "T4")
        self.assertAlmostEqual(r["gpu_usd"], 0.18, places=4)       # 1200 s × $0,000150/s
        self.assertGreater(r["total_usd"], r["gpu_usd"])            # + CPU prep + RAM
        self.assertEqual(r["efectivo_usd_tras_creditos"], 0.0)      # dentro de los $30 incluidos

    def test_l4_cara_por_segundo_que_t4(self):
        self.assertGreater(costo.costo_modal(1200, 1, "L4")["gpu_usd"],
                           costo.costo_modal(1200, 1, "T4")["gpu_usd"])

    def test_kaggle_cero_dinero_pero_cuota(self):
        k = costo.costo_kaggle(1200, 9)
        self.assertEqual(k["dinero_usd"], 0.0)
        self.assertEqual(k["cuota_gpu_segundos"], 9 * 1200 + 900)

    def test_proyecto_grande_supera_creditos(self):
        r = costo.costo_modal(1200, 200, "L4")
        self.assertGreater(r["total_usd"], 30.0)
        self.assertGreater(r["efectivo_usd_tras_creditos"], 0.0)

    def test_tabla_monotona(self):
        totales = [costo.costo_modal(s, 6, "L4")["total_usd"] for s in costo.TABLA_SEGUNDOS]
        self.assertEqual(totales, sorted(totales))


if __name__ == "__main__":
    unittest.main(verbosity=2)
