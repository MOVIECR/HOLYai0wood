// Cerebro Vigía · observa cuándo la GPU T4 de Kaggle se libera y lanza el render
// No inventa disponibilidad: solo considera "libre" si SaveKernel+Acepta sesión funciona.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

export class GpuWatchdog {
  constructor({ kaggle, stateFile = null, existingRef = '', onGpu = null, notebookPath = '' } = {}) {
    this.kaggle = kaggle;
    this.stateFile = stateFile;
    this.existingRef = existingRef;
    this.onGpu = onGpu;
    // El Vigía lanza en Kaggle: por defecto el cuaderno Kaggle (rutas /kaggle/working),
    // nunca el de Colab (/content/...).
    this.notebookPath = notebookPath || path.join(ROOT, 'kaggle', 'holyai0wood_h3_t4.ipynb');
    this.state = {
      ultima_comprobacion: null, intentos: 0, gpu_disponible: false,
      estado: 'inactivo', fuente: 'kaggle_api', error: null,
      lanzado: false, presupuesto_usado_usd: 0,
    };
    if (stateFile && fs.existsSync(stateFile)) {
      try { this.state = { ...this.state, ...JSON.parse(fs.readFileSync(stateFile, 'utf8')) }; }
      catch { /* estado corrupto se reinicia */ }
    }
  }

  save() {
    if (!this.stateFile) return;
    fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
    fs.writeFileSync(this.stateFile, JSON.stringify(this.state, null, 2) + '\n', 'utf8');
  }

  async check({ launch = true } = {}) {
    this.state.intentos += 1;
    this.state.ultima_comprobacion = new Date().toISOString();
    this.state.estado = 'comprobando';
    this.save();
    try {
      if (!launch) {
        const quota = await this.kaggle.request('/v1/kernels.KernelsApiService/GetAcceleratorQuotaStatistics', {});
        this.state.gpu_disponible = false;
        this.state.estado = 'sin_sesion_gpu';
        this.state.cuota = quota;
        this.state.error = null;
        this.save();
        return this.state;
      }
      const res = await this.kaggle.runAndCollect({
        existingRef: this.existingRef || undefined,
        notebookPath: this.notebookPath,
        outDir: this.stateFile ? path.join(path.dirname(this.stateFile), 'kaggle_real') : undefined,
        pollIntervalMs: 30000, maxWaitMs: 90 * 60 * 1000, slotWaitMs: 0,
      });
      this.state.gpu_disponible = true;
      this.state.estado = 'gpu_ejecutada';
      this.state.lanzado = true;
      this.state.error = null;
      this.state.resultado = { ref: res.ref, status: res.status, telemetryFound: res.telemetryFound };
      if (this.onGpu) await this.onGpu(res);
      this.save();
      return this.state;
    } catch (err) {
      const ocupado = /Maximum batch GPU session count/i.test(err.message || '');
      this.state.gpu_disponible = false;
      this.state.estado = ocupado ? 'sesiones_gpu_ocupadas' : (err.code === 'EGRESS' ? 'sin_conectividad' : 'error_api');
      this.state.error = err.message;
      this.save();
      return this.state;
    }
  }

  async watchLoop({ intervalMs = 300000, maxHours = 12 } = {}) {
    const deadline = Date.now() + maxHours * 3600 * 1000;
    while (Date.now() < deadline) {
      const s = await this.check({ launch: true });
      if (s.gpu_disponible) return s;
      await sleep(intervalMs);
    }
    this.state.estado = 'timeout_esperando_gpu';
    this.save();
    return this.state;
  }
}
