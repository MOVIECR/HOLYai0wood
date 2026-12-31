#!/usr/bin/env python3
"""Blackboard: fuente única de verdad de la orquesta (SQLite WAL).

Patrón Pizarra: los 12 cerebros no se llaman entre sí; leen/escriben aquí.
- SQLite en modo WAL: lectores concurrentes mientras un agente escribe,
  sin servidor Postgres/Redis (zero-cost, stdlib).
- Escritura atómica de JSON: tmp + fsync + os.replace (un corte a mitad de
  escritura jamás corrompe el archivo previo).
- FSM de tareas: PENDING -> DRAFTED -> RENDERING -> QA_VERIFY -> APPROVED/REJECTED.
- Circuit breaker por cerebro: 3 fallos seguidos -> OPEN 30 min.
- Idempotencia criptográfica: SHA-256(url + archivo) de modelos probados.
- Brazos Thompson Sampling Beta(α, β) del Director.
- Historial QC para CUSUM de Meta-QA.

La DB es binaria y efímera (data/produccion/blackboard.db, en .gitignore);
el estado que viaja en el repo son los espejos JSON que exporta el bot.
Solo stdlib: corre en CPU en cualquier tick.
"""
import hashlib
import json
import os
import statistics
import sqlite3
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB_DEFAULT = ROOT / 'data' / 'produccion' / 'blackboard.db'

TRANSICIONES = {
    'PENDING': {'DRAFTED'},
    'DRAFTED': {'RENDERING', 'REJECTED'},
    'RENDERING': {'QA_VERIFY'},
    'QA_VERIFY': {'APPROVED', 'REJECTED'},
    'APPROVED': set(),
    'REJECTED': {'DRAFTED'},  # reintento con spec corregida
}

SCHEMA = """
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY, escena_id TEXT, estado TEXT NOT NULL DEFAULT 'PENDING',
  spec_hash TEXT, payload_json TEXT,
  creado_en TEXT, actualizado_en TEXT);
CREATE TABLE IF NOT EXISTS tested_models (
  hash TEXT PRIMARY KEY, modelo_id TEXT, archivo TEXT, url TEXT,
  probado_en TEXT, resultado TEXT, guion TEXT);
CREATE TABLE IF NOT EXISTS brain_health (
  cerebro TEXT PRIMARY KEY, fallos_consecutivos INTEGER NOT NULL DEFAULT 0,
  circuito_hasta REAL NOT NULL DEFAULT 0, ultimo_error TEXT,
  actualizado_en TEXT);
CREATE TABLE IF NOT EXISTS thompson_brazos (
  brazo TEXT PRIMARY KEY, alpha REAL NOT NULL DEFAULT 1.0,
  beta REAL NOT NULL DEFAULT 1.0, actualizado_en TEXT);
CREATE TABLE IF NOT EXISTS qc_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, generado_en TEXT, video TEXT,
  ruido REAL, sim REAL, problemas_json TEXT, cusum REAL);
CREATE TABLE IF NOT EXISTS eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, cerebro TEXT,
  tipo TEXT, detalle TEXT);
CREATE INDEX IF NOT EXISTS idx_tasks_estado ON tasks(estado);
CREATE INDEX IF NOT EXISTS idx_qc_video ON qc_history(video);
"""


def ahora_iso():
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())


def atomic_write_json(path, data) -> bool:
    """Escribe JSON atómicamente: tmp en el mismo dir + fsync + replace."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f'{path.name}.tmp.{os.getpid()}')
    try:
        with open(tmp, 'w', encoding='utf-8') as f:
            f.write(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
        try:  # fsync del directorio para durabilidad tras el rename
            dirfd = os.open(str(path.parent), os.O_RDONLY)
            try:
                os.fsync(dirfd)
            finally:
                os.close(dirfd)
        except OSError:
            pass
        return True
    except OSError:
        try:
            tmp.unlink()
        except OSError:
            pass
        return False


def read_json(path, fallback):
    try:
        return json.loads(Path(path).read_text(encoding='utf-8'))
    except Exception:  # noqa: BLE001
        return fallback


def hash_modelo(url: str, archivo: str) -> str:
    """Idempotencia: SHA-256 de la URL de descarga + nombre de archivo .gguf."""
    return hashlib.sha256(f'{url}\0{archivo}'.encode('utf-8')).hexdigest()


def cusum_series(valores, mu0=None, k=0.5, h=5.0):
    """CUSUM unilateral superior: S_t = max(0, S_{t-1} + (x_t − μ0 − k)).
    Devuelve (serie S_t normalizada, alerta si algún S_t > h)."""
    vals = [float(v) for v in valores if v is not None]
    if not vals:
        return [], False
    if mu0 is None:
        mitad = max(1, len(vals) // 2)
        mu0 = statistics.median(vals[:mitad])
    escala = statistics.pstdev(vals) if len(vals) > 1 else 1.0
    escala = escala or 1.0
    s, serie, alerta = 0.0, [], False
    for v in vals:
        s = max(0.0, s + ((v - mu0) / escala - k))
        serie.append(round(s, 3))
        alerta = alerta or s > h
    return serie, alerta


class Blackboard:
    def __init__(self, db_path=None):
        self.db_path = Path(db_path or DB_DEFAULT)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(self.db_path), timeout=30)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute('PRAGMA journal_mode=WAL')
        self.conn.execute('PRAGMA synchronous=NORMAL')
        self.conn.execute('PRAGMA foreign_keys=ON')
        self.conn.execute('PRAGMA busy_timeout=5000')
        self.conn.executescript(SCHEMA)
        self.conn.commit()

    def close(self):
        self.conn.close()

    def __enter__(self):
        return self

    def __exit__(self, *a):
        self.close()

    # ---------- eventos ----------
    def evento(self, cerebro, tipo, detalle=''):
        self.conn.execute(
            'INSERT INTO eventos(ts, cerebro, tipo, detalle) VALUES (?,?,?,?)',
            (ahora_iso(), cerebro, tipo, str(detalle)[:300]))
        self.conn.commit()

    # ---------- FSM de tareas ----------
    def upsert_task(self, task_id, escena_id='', estado='PENDING', spec_hash='', payload=None):
        self.conn.execute(
            """INSERT INTO tasks(id, escena_id, estado, spec_hash, payload_json, creado_en, actualizado_en)
               VALUES (?,?,?,?,?,?,?)
               ON CONFLICT(id) DO UPDATE SET escena_id=excluded.escena_id,
                 spec_hash=excluded.spec_hash, payload_json=excluded.payload_json,
                 actualizado_en=excluded.actualizado_en""",
            (task_id, escena_id, estado, spec_hash,
             json.dumps(payload or {}, ensure_ascii=False), ahora_iso(), ahora_iso()))
        self.conn.commit()

    def estado_task(self, task_id):
        r = self.conn.execute('SELECT estado FROM tasks WHERE id=?', (task_id,)).fetchone()
        return r['estado'] if r else None

    def transicionar(self, task_id, destino):
        actual = self.estado_task(task_id)
        if actual is None:
            raise ValueError(f'task inexistente: {task_id}')
        if destino not in TRANSICIONES.get(actual, set()):
            raise ValueError(f'transición inválida {actual} -> {destino} en {task_id}')
        self.conn.execute('UPDATE tasks SET estado=?, actualizado_en=? WHERE id=?',
                          (destino, ahora_iso(), task_id))
        self.conn.commit()
        return destino

    def avanzar_a(self, task_id, destino):
        """Avanza por el camino feliz FSM hasta destino si es alcanzable."""
        camino = {'PENDING': ['PENDING'], 'DRAFTED': ['PENDING', 'DRAFTED'],
                  'RENDERING': ['PENDING', 'DRAFTED', 'RENDERING'],
                  'QA_VERIFY': ['PENDING', 'DRAFTED', 'RENDERING', 'QA_VERIFY'],
                  'APPROVED': ['PENDING', 'DRAFTED', 'RENDERING', 'QA_VERIFY', 'APPROVED'],
                  'REJECTED': ['PENDING', 'DRAFTED', 'RENDERING', 'QA_VERIFY', 'REJECTED']}
        actual = self.estado_task(task_id)
        if actual is None or actual == destino:
            return actual
        if actual == 'REJECTED' and destino == 'DRAFTED':
            return self.transicionar(task_id, destino)
        ruta = camino.get(destino, [])
        if actual not in ruta:
            return actual  # ya más adelante o en callejón: no retroceder
        for paso in ruta[ruta.index(actual) + 1:]:
            self.transicionar(task_id, paso)
        return self.estado_task(task_id)

    # ---------- circuit breaker por cerebro ----------
    def salud_cerebro(self, cerebro):
        r = self.conn.execute('SELECT * FROM brain_health WHERE cerebro=?', (cerebro,)).fetchone()
        if not r:
            return {'cerebro': cerebro, 'fallos_consecutivos': 0, 'circuito_hasta': 0, 'abierto': False}
        return {'cerebro': cerebro, 'fallos_consecutivos': r['fallos_consecutivos'],
                'circuito_hasta': r['circuito_hasta'], 'ultimo_error': r['ultimo_error'],
                'abierto': time.time() < r['circuito_hasta']}

    def circuito_abierto(self, cerebro):
        return self.salud_cerebro(cerebro)['abierto']

    def registrar_resultado_cerebro(self, cerebro, ok, error='', umbral=3, enfriamiento_s=1800):
        salud = self.salud_cerebro(cerebro)
        if ok:
            fallos, hasta = 0, 0.0
        else:
            fallos = salud['fallos_consecutivos'] + 1
            hasta = time.time() + enfriamiento_s if fallos >= umbral else salud.get('circuito_hasta', 0)
        self.conn.execute(
            """INSERT INTO brain_health(cerebro, fallos_consecutivos, circuito_hasta, ultimo_error, actualizado_en)
               VALUES (?,?,?,?,?)
               ON CONFLICT(cerebro) DO UPDATE SET fallos_consecutivos=excluded.fallos_consecutivos,
                 circuito_hasta=excluded.circuito_hasta, ultimo_error=excluded.ultimo_error,
                 actualizado_en=excluded.actualizado_en""",
            (cerebro, fallos, hasta, str(error)[:300], ahora_iso()))
        self.conn.commit()
        self.evento(cerebro, 'circuito_abierto' if hasta and time.time() < hasta else ('ok' if ok else 'fallo'),
                    error or f'fallos={fallos}')
        return self.salud_cerebro(cerebro)

    # ---------- idempotencia de modelos ----------
    def ya_probado(self, hash_):
        return self.conn.execute('SELECT 1 FROM tested_models WHERE hash=?', (hash_,)).fetchone() is not None

    def registrar_probado(self, hash_, modelo_id, archivo, url, resultado='', guion=''):
        self.conn.execute(
            """INSERT INTO tested_models(hash, modelo_id, archivo, url, probado_en, resultado, guion)
               VALUES (?,?,?,?,?,?,?)
               ON CONFLICT(hash) DO UPDATE SET resultado=excluded.resultado, guion=excluded.guion""",
            (hash_, modelo_id, archivo, url, ahora_iso(), resultado, guion))
        self.conn.commit()

    # ---------- Thompson Sampling ----------
    def brazo(self, nombre):
        r = self.conn.execute('SELECT alpha, beta FROM thompson_brazos WHERE brazo=?', (nombre,)).fetchone()
        return (r['alpha'], r['beta']) if r else (1.0, 1.0)

    def set_brazo(self, nombre, alpha, beta):
        self.conn.execute(
            """INSERT INTO thompson_brazos(brazo, alpha, beta, actualizado_en) VALUES (?,?,?,?)
               ON CONFLICT(brazo) DO UPDATE SET alpha=excluded.alpha, beta=excluded.beta,
                 actualizado_en=excluded.actualizado_en""",
            (nombre, float(alpha), float(beta), ahora_iso()))
        self.conn.commit()

    def brazos(self):
        return {r['brazo']: {'alpha': r['alpha'], 'beta': r['beta'],
                             'esperado': round(r['alpha'] / (r['alpha'] + r['beta']), 3)}
                for r in self.conn.execute('SELECT * FROM thompson_brazos')}

    # ---------- historial QC / CUSUM ----------
    def registrar_qc(self, video, ruido, sim, problemas, cusum=None, ts=None):
        self.conn.execute(
            'INSERT INTO qc_history(generado_en, video, ruido, sim, problemas_json, cusum) VALUES (?,?,?,?,?,?)',
            (ts or ahora_iso(), video, ruido, sim, json.dumps(problemas or []), cusum))
        self.conn.commit()

    def medias_por_tick(self, limite=200):
        """Serie temporal para CUSUM: ruido medio por lote (tick del bot)."""
        return [r['m'] for r in self.conn.execute(
            'SELECT AVG(ruido) m FROM qc_history GROUP BY generado_en ORDER BY generado_en LIMIT ?',
            (limite,))]

    def historial_ruido(self, video=None, limite=200):
        q = 'SELECT ruido FROM qc_history' + (' WHERE video=?' if video else '') + ' ORDER BY id LIMIT ?'
        params = (video, limite) if video else (limite,)
        return [r['ruido'] for r in self.conn.execute(q, params)]

    # ---------- resumen ----------
    def resumen(self):
        tareas = {r['estado']: r['n'] for r in self.conn.execute(
            'SELECT estado, COUNT(*) n FROM tasks GROUP BY estado')}
        probados = self.conn.execute('SELECT COUNT(*) n FROM tested_models').fetchone()['n']
        circuitos = [c for c in (r['cerebro'] for r in self.conn.execute('SELECT cerebro FROM brain_health'))
                     if self.circuito_abierto(c)]
        serie_ticks = self.medias_por_tick()
        serie, alerta = cusum_series(serie_ticks if len(serie_ticks) >= 3 else self.historial_ruido())
        return {
            'generado': ahora_iso(), 'modo': 'SQLite WAL',
            'tareas_por_estado': tareas,
            'modelos_probados': probados,
            'circuitos_abiertos': circuitos,
            'thompson_brazos': self.brazos(),
            'cusum_ruido': {'puntos': len(serie), 's_final': serie[-1] if serie else 0, 'alerta': alerta},
        }


def main():
    import argparse
    p = argparse.ArgumentParser(description='Blackboard SQLite WAL de la orquesta')
    p.add_argument('--db', default=None)
    p.add_argument('--resumen', action='store_true')
    args = p.parse_args()
    with Blackboard(args.db) as bb:
        print(json.dumps(bb.resumen(), ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
