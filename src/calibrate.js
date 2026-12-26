// P5 · Calibración con telemetría real (espejo exacto de python/calibrate.py)
// Rechaza concept previews y mediciones sintéticas (ms<10 sin VRAM).

function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function mean(values) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export function parseTelemetryJsonl(text) {
  const records = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    const candidate = ('estimado' in rec || 'medido' in rec) ? rec
      : (rec && typeof rec.telemetry === 'object' ? rec.telemetry : null);
    if (!candidate || candidate.preview === true) continue;
    records.push(candidate);
  }
  return records;
}

export function calibrateRecords(records) {
  const vramRatios = [], msRatios = [], vramDeltas = [], msDeltas = [], porPlano = [];
  for (const r of records) {
    const est = r.estimado || {}, med = r.medido || {};
    const isSynthetic = med.vram_peak_mb == null && (med.ms_per_frame || 0) < 10;
    const conceptCpu = r.inferencia_real === false;
    porPlano.push({
      plano_id: r.plano_id ?? null,
      status: r.status ?? null,
      estimado: {
        vram_peak_mb: est.vram_peak_mb ?? null,
        ram_peak_mb: est.ram_peak_mb ?? null,
        ms_per_frame: est.ms_per_frame ?? null,
      },
      medido: {
        vram_peak_mb: med.vram_peak_mb ?? null,
        ram_peak_mb: med.ram_peak_mb ?? null,
        ms_per_frame: med.ms_per_frame ?? null,
      },
      sintetico: isSynthetic,
      concept_cpu: conceptCpu,
    });
    if (isSynthetic || conceptCpu) continue;
    if (est.vram_peak_mb && med.vram_peak_mb) {
      vramRatios.push(med.vram_peak_mb / est.vram_peak_mb);
      vramDeltas.push(med.vram_peak_mb - est.vram_peak_mb);
    }
    if (est.ms_per_frame && med.ms_per_frame) {
      msRatios.push(med.ms_per_frame / est.ms_per_frame);
      msDeltas.push(med.ms_per_frame - est.ms_per_frame);
    }
  }
  const n = Math.max(vramRatios.length, msRatios.length);
  const result = {
    calibrado: n > 0,
    muestras: n,
    muestras_vram: vramRatios.length,
    muestras_ms: msRatios.length,
    vram_scale: median(vramRatios) == null ? null : Number(median(vramRatios).toFixed(4)),
    ms_scale: median(msRatios) == null ? null : Number(median(msRatios).toFixed(4)),
    delta_medio_vram_mb: mean(vramDeltas) == null ? null : Number(mean(vramDeltas).toFixed(1)),
    delta_medio_ms_per_frame: mean(msDeltas) == null ? null : Number(mean(msDeltas).toFixed(1)),
    presupuesto_usado_usd: 0.0,
  };
  return { result, por_plano: porPlano };
}
