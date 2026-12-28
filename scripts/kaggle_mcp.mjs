#!/usr/bin/env node
// HOLYai0wood · Cliente MCP remoto de Kaggle (https://www.kaggle.com/mcp)
// JSON-RPC 2.0 sobre HTTP con el mismo Bearer KGAT de la Public API.
// Token: ~/.kaggle/access_token o KAGGLE_API_TOKEN (nunca se imprime).
//
// Uso:
//   node scripts/kaggle_mcp.mjs tools
//   node scripts/kaggle_mcp.mjs status <usuario/slug>
//   node scripts/kaggle_mcp.mjs info <usuario/slug>
//   node scripts/kaggle_mcp.mjs create <usuario/slug> [--machine-shape NvidiaTeslaT4]
//   node scripts/kaggle_mcp.mjs cancel <kernel_session_id>
//   node scripts/kaggle_mcp.mjs call <tool> '<json args>'
//   --url URL   Override del endpoint MCP (tests locales)

import { loadKaggleToken, maskToken, KaggleApiError } from '../src/kaggle.js';

const DEFAULT_URL = 'https://www.kaggle.com/mcp';
const PROTOCOL_VERSION = '2024-11-05';

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      opts[key] = next && !next.startsWith('--') ? argv[++i] : true;
    } else opts._.push(a);
  }
  return opts;
}

function splitRef(ref) {
  const clean = String(ref || '').replace(/^\/+/, '').replace(/^code\//, '');
  const [user_name, kernel_slug] = clean.split('/');
  if (!user_name || !kernel_slug) throw new KaggleApiError('Referencia inválida: usar usuario/slug');
  return { user_name, kernel_slug };
}

// El servidor MCP puede responder JSON plano o SSE (data: {...}).
function parsePayload(text, wantId) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  try { return JSON.parse(trimmed); } catch { /* cae a SSE */ }
  const messages = [];
  for (const line of trimmed.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    try { messages.push(JSON.parse(line.slice(5).trim())); } catch { /* línea parcial */ }
  }
  return messages.find(m => m && m.id === wantId) || messages[messages.length - 1] || null;
}

export class KaggleMcpClient {
  constructor({ url = DEFAULT_URL, token, fetchImpl, timeoutMs = 60000 } = {}) {
    this.url = String(url || DEFAULT_URL).replace(/\/+$/, '');
    this.token = token === undefined ? loadKaggleToken() : token;
    this.fetchImpl = fetchImpl || globalThis.fetch;
    this.timeoutMs = timeoutMs;
    this.sessionId = null;
    this.nextId = 1;
  }

  async rpc(method, params, { notification = false } = {}) {
    if (!this.token) {
      throw new KaggleApiError('Falta KAGGLE_API_TOKEN (~/.kaggle/access_token o variable de entorno)', { code: 'AUTH' });
    }
    const id = notification ? undefined : this.nextId++;
    const body = { jsonrpc: '2.0', method };
    if (id !== undefined) body.id = id;
    if (params !== undefined) body.params = params;
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
      'Authorization': `Bearer ${this.token}`,
    };
    if (this.sessionId) headers['mcp-session-id'] = this.sessionId;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res;
    try {
      res = await this.fetchImpl(this.url, { method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal });
    } catch (err) {
      clearTimeout(timer);
      throw new KaggleApiError(`Sin conectividad con Kaggle MCP (${method}): ${err.cause?.code || err.message}`, { code: 'EGRESS' });
    }
    clearTimeout(timer);
    const sid = res.headers?.get?.('mcp-session-id');
    if (sid) this.sessionId = sid;
    const text = await res.text().catch(() => '');
    if (notification) return null;
    if (!res.ok) {
      throw new KaggleApiError(`Kaggle MCP ${method}: HTTP ${res.status} ${text.slice(0, 300)}`, {
        code: res.status === 401 || res.status === 403 ? 'AUTH' : 'API_ERROR', status: res.status,
      });
    }
    const payload = parsePayload(text, id);
    if (!payload) throw new KaggleApiError(`Kaggle MCP ${method}: respuesta vacía`, { code: 'API_ERROR' });
    if (payload.error) throw new KaggleApiError(`Kaggle MCP ${method}: ${payload.error.message || JSON.stringify(payload.error)}`, { code: 'API_ERROR' });
    return payload.result ?? payload;
  }

  async initialize() {
    const result = await this.rpc('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'holyai0wood', version: '1.0.0' },
    });
    // Notificación de ciclo de vida; si el servidor la rechaza, la llamada de tool manda.
    await this.rpc('notifications/initialized', undefined, { notification: true }).catch(() => {});
    return result;
  }

  listTools() { return this.rpc('tools/list', {}); }
  callTool(name, args = {}) { return this.rpc('tools/call', { name, arguments: args }); }
  sessionStatus(ref) { return this.callTool('get_notebook_session_status', splitRef(ref)); }
  notebookInfo(ref) { return this.callTool('get_notebook_info', splitRef(ref)); }
  createSession(ref, { machineShape = 'NvidiaTeslaT4', language = 'python', kernelType = 'notebook', enableInternet = true } = {}) {
    return this.callTool('create_notebook_session', {
      slug: splitRef(ref).user_name + '/' + splitRef(ref).kernel_slug,
      language, kernel_type: kernelType, machine_shape: machineShape, enable_internet: enableInternet,
    });
  }
  cancelSession(kernelSessionId) {
    const id = Number(kernelSessionId);
    if (!Number.isInteger(id) || id <= 0) throw new KaggleApiError('cancel necesita un kernel_session_id entero positivo (la API pública no lo expone por slug)');
    return this.callTool('cancel_notebook_session', { kernel_session_id: id });
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cmd = String(opts._[0] || 'help').toLowerCase();
  const token = loadKaggleToken();
  const url = opts.url || process.env.KAGGLE_MCP_URL || DEFAULT_URL;

  if (cmd === 'help' || cmd === '--help') {
    console.log(`HOLYai0wood Studio · Kaggle MCP Client
  tools                        Lista tools del servidor MCP
  status <usuario/slug>        get_notebook_session_status
  info <usuario/slug>          get_notebook_info
  create <usuario/slug>        create_notebook_session (T4 por defecto)
  cancel <kernel_session_id>   cancel_notebook_session (id numérico, no slug)
  call <tool> '<json args>'    Llama cualquier tool MCP
  --url URL                    Override del endpoint (tests locales)
Endpoint: ${url}
Token: ${maskToken(token) || 'AUSENTE (~/.kaggle/access_token)'}`);
    return 0;
  }

  const client = new KaggleMcpClient({ url, token });
  await client.initialize();
  let result;
  if (cmd === 'tools') result = await client.listTools();
  else if (cmd === 'status') result = await client.sessionStatus(opts._[1]);
  else if (cmd === 'info') result = await client.notebookInfo(opts._[1]);
  else if (cmd === 'create') {
    result = await client.createSession(opts._[1], {
      machineShape: typeof opts['machine-shape'] === 'string' ? opts['machine-shape'] : 'NvidiaTeslaT4',
    });
  } else if (cmd === 'cancel') result = await client.cancelSession(opts._[1]);
  else if (cmd === 'call') result = await client.callTool(opts._[1], JSON.parse(opts._[2] || '{}'));
  else throw new KaggleApiError(`Comando desconocido: ${cmd}`);
  console.log(JSON.stringify(result, null, 2));
  return 0;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  main().catch(err => {
    console.error(JSON.stringify({ error: err.message, code: err.code || 'API_ERROR', status: err.status || null }));
    process.exit(1);
  });
}
