"""PURA VIDA, MALDITA MUERTE: el contrato y la biblia de personajes deben validar.

La guion_pura_vida.json usa el mismo esquema que guion_produccion.json y cada
personaje humano tiene un prompt_tag que aparece literal en la continuidad
de al menos un plano (consistencia de sujeto entre planos en H3).
"""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pipeline as pl  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


class TestPuraVidaContract(unittest.TestCase):
    def test_contract_valida_y_alinea_frames(self):
        data = json.loads((ROOT / "guion_pura_vida.json").read_text(encoding="utf-8"))
        guion, audit = pl.validate_guion(data)
        self.assertIsNotNone(guion, audit)
        self.assertEqual(guion.proyecto_id, "pura_vida_maldita_muerte")
        self.assertEqual(len(guion.escenas), 9)
        for escena in guion.escenas:
            self.assertEqual(pl.align_h3_frames(escena.duracion_segundos), 226)

    def test_personajes_tags_en_los_planos(self):
        biblia = json.loads((ROOT / "data" / "personajes_pura_vida.json").read_text(encoding="utf-8"))
        contrato = json.loads((ROOT / "guion_pura_vida.json").read_text(encoding="utf-8"))
        continuidad = " ".join(e["estado_markov"]["continuidad_sujeto"] for e in contrato["escenas"])
        prompts = " ".join(e["prompt_visual"] for e in contrato["escenas"])
        self.assertEqual(len(biblia["humanos"]), 5)
        for humano in biblia["humanos"]:
            tag = humano["prompt_tag"]
            self.assertIn(tag, continuidad)
            self.assertIn(tag, prompts)
            self.assertTrue(humano["prompt_h3"])
            self.assertTrue(humano["lineas_firma"])
        self.assertGreaterEqual(len(biblia["zombie_tipos"]), 5)
        dialogos = " ".join(e["dialogo_audio"]["texto"] for e in contrato["escenas"])
        self.assertIn("plaga", dialogos)
        self.assertIn("cinco mil colones", dialogos)

    def test_femeninas_hermosas_y_goticas(self):
        biblia = json.loads((ROOT / "data" / "personajes_pura_vida.json").read_text(encoding="utf-8"))
        maria = next(h for h in biblia["humanos"] if h["id"] == "dona_maria")
        texto_maria = (maria["casting"] + " " + maria["prompt_h3"]).lower()
        self.assertTrue("hermosa" in texto_maria or "hermosísima" in texto_maria)  # hasta la señora
        self.assertIn("sexy", texto_maria)
        goticas = [t for t in biblia["zombie_tipos"] if "gotica" in t["id"]]
        self.assertGreaterEqual(len(goticas), 4)
        for t in goticas:
            self.assertIn("goth", t["prompt_h3"].lower())
        self.assertIn("goth", biblia["zombies"]["prompt_h3_horda"].lower())

    def test_hiperrealista_y_costarricense(self):
        biblia = json.loads((ROOT / "data" / "personajes_pura_vida.json").read_text(encoding="utf-8"))
        prompts = [h["prompt_h3"] for h in biblia["humanos"]]
        prompts += [t["prompt_h3"] for t in biblia["zombie_tipos"]]
        prompts.append(biblia["zombies"]["prompt_h3_horda"])
        for pr in prompts:
            self.assertIn("hyperreal", pr.lower())
            self.assertIn("costa rica", pr.lower())
        contrato = json.loads((ROOT / "guion_pura_vida.json").read_text(encoding="utf-8"))
        for e in contrato["escenas"]:
            pv = e["prompt_visual"].lower()
            self.assertIn("hiperrealista", pv)
            self.assertTrue("zurquí" in pv or "costa rica" in pv)


if __name__ == "__main__":
    unittest.main(verbosity=2)
