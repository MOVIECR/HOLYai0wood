import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Minimal .env loader (no external dependencies). Existing env vars win. */
export function loadDotEnv(file = path.join(ROOT, '.env')) {
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadDotEnv();

export function resolvePath(value, base = ROOT) {
  return path.isAbsolute(value) ? value : path.resolve(base, value);
}

export function getConfig(overrides = {}) {
  const env = { ...process.env, ...overrides };
  return {
    host: env.HOST || '0.0.0.0',
    port: Number(env.PORT || 3000),
    sdServerUrl: (env.SD_SERVER_URL || 'http://127.0.0.1:8368').replace(/\/+$/, ''),
    sdApiKey: env.SD_API_KEY || '',
    modelDir: resolvePath(env.MODEL_DIR || './models'),
    dataDir: resolvePath(env.DATA_DIR || './data'),
    allowedOrigins: (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
    groqApiKey: env.GROQ_API_KEY || '',
    groqModel: env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    timeoutMs: Number(env.SD_TIMEOUT_MS || 120000),
  };
}
