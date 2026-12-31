#!/usr/bin/env python3
"""Tests del Blueprint: Blackboard WAL, escritura atómica, FSM, circuit
breaker, SHA-256, CUSUM y Pre-Flight Contract. Solo stdlib.
Run: python3 test/test_blueprint.py"""
import json
import pathlib
import sqlite3
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
from blackboard import Blackboard, atomic_write_json, cusum_series, hash_modelo  # noqa: E402
from validar_scene_spec import validar_escena  # noqa: E402


class TestBlackboard(unittest.TestCase):
    def setUp(self):
        self.td = tempfile.TemporaryDirectory()
        self.db = str(pathlib.Path(self.td.name) / 'bb.db')
        self.bb = Blackboard(self.db)

    def tearDown(self):
        self.bb.close()
        self.td.cleanup()

    def test_wal_mode(self):
        conn = sqlite3.connect(self.db)
        modo = conn.execute('PRAGMA journal_mode').fetchone()[0]
        conn.close()
        self.assertEqual(modo.lower(), 'wal')

    def test_escritura_atomica_y_fsm(self):
        destino = pathlib.Path(self.td.name) / 'x.json'
        self.assertTrue(atomic_write_json(destino, {'a': 1}))
        self.assertEqual(json.loads(destino.read_text())['a'], 1)
        self.assertFalse(list(destino.parent.glob('*.tmp*')))
        self.bb.upsert_task('t1', escena_id='1', spec_hash='h')
        with self.assertRaises(ValueError):
            self.bb.transicionar('t1', 'APPROVED')  # PENDING no salta a APPROVED
        self.assertEqual(self.bb.avanzar_a('t1', 'DRAFTED'), 'DRAFTED')

    def test_circuito_abre_tras_3_fallos(self):
        for _ in range(3):
            self.bb.registrar_resultado_cerebro('cerebro_gemini', False, 'sin_key')
        self.assertTrue(self.bb.circuito_abierto('cerebro_gemini'))
        self.bb.registrar_resultado_cerebro('cerebro_gemini', True)
        self.assertFalse(self.bb.circuito_abierto('cerebro_gemini'))

    def test_sha256_idempotente(self):
        h1 = hash_modelo('https://huggingface.co/x/resolve/main/m.gguf', 'm.gguf')
        h2 = hash_modelo('https://huggingface.co/x/resolve/main/m.gguf', 'm.gguf')
        h3 = hash_modelo('https://huggingface.co/x/resolve/main/m.gguf', 'otro.gguf')
        self.assertEqual(h1, h2)
        self.assertNotEqual(h1, h3)
        self.assertFalse(self.bb.ya_probado(h1))
        self.bb.registrar_probado(h1, 'x', 'm.gguf', 'https://huggingface.co/x/resolve/main/m.gguf')
        self.assertTrue(self.bb.ya_probado(h1))

    def test_cusum_detecta_deriva(self):
        serie = [2.0] * 10 + [6.0] * 10
        _, alerta = cusum_series(serie)
        self.assertTrue(alerta)
        _, sin_alerta = cusum_series([2.0, 2.1, 1.9, 2.2, 2.0])
        self.assertFalse(sin_alerta)


def escena_base():
    return {
        'id': 'idea_plano1', 'plano': 1, 'beat': 'APERTURA',
        'prompt_en': 'Cinematic film still, photorealistic Costa Rica soda at dawn, detailed scene description here',
        'negativo': 'cartoon, deformed hands, blurry, watermark',
        'foto': {'lente_mm': 85, 'apertura': 'f/1.8', 'temp_k': 3200,
                 'paleta': ['#3a2412', '#b06a2c', '#f2c078']},
        'audio': {'mezcla': {'loudness_integrado': '-16 LUFS (web)'}},
    }


class TestPreFlight(unittest.TestCase):
    def test_escena_valida_pasa(self):
        self.assertEqual(validar_escena(escena_base()), [])

    def test_paleta_fria_con_luz_calida_rechaza(self):
        e = escena_base()
        e['foto']['paleta'] = ['#102030', '#203040', '#405060']  # fría con 3200K
        errores = validar_escena(e)
        self.assertTrue(any('paleta fría' in x for x in errores), errores)


if __name__ == '__main__':
    unittest.main(verbosity=2)
