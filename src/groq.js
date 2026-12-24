/**
 * Cliente Groq (capa gratuita) para el Guionista del Cerebro.
 * Contrato de salida: guion_produccion.json validado por src/contract.js.
 * Sin API key o ante rate-limit agotado, degrada al guionista local determinista ($0).
 */

import { buildGroqMessages, localScreenplay, parseGroqJson, validateContract } from './contract.js';

export const GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
];

export class GroqScreenwriter {
  constructor({ apiKey = '', model = 'llama-3.3-70b-versatile',
    baseUrl = 'https://api.groq.com/openai/v1', fetchImpl = fetch, timeoutMs = 45000 } = {}) {
    this.apiKey = apiKey;
    this.model = model;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async generate(brief = {}, { allowFallback = true, maxRetries = 2 } = {}) {
    const started = Date.now();
    if (!this.apiKey) {
      if (!allowFallback) throw new Error('GROQ_API_KEY no configurada');
      return this.#fallback(brief, 'sin GROQ_API_KEY');
    }

    let lastError = null;
    let attempts = 0;
    let rateLimited = false;

    while (attempts <= maxRetries) {
      attempts++;
      try {
        const res = await this.fetch(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
            model: this.model,
            messages: buildGroqMessages(brief),
            temperature: 0.7,
            response_format: { type: 'json_object' },
            max_tokens: 2400,
          }),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        const text = await res.text();
        if (res.status === 429) {
          rateLimited = true;
          const retryAfter = Number(res.headers?.get?.('retry-after')) || Math.min(8, 2 ** attempts);
          lastError = `Groq 429 rate-limit (reintento en ${retryAfter}s)`;
          if (attempts <= maxRetries) {
            await new Promise(r => setTimeout(r, retryAfter * 1000));
            continue;
          }
          break;
        }
        if (!res.ok) {
          lastError = `Groq HTTP ${res.status}: ${text.slice(0, 200)}`;
          break;
        }
        const data = JSON.parse(text);
        const content = data.choices?.[0]?.message?.content;
        const contract = parseGroqJson(content);
        // Audita y completa campos de telemetría sin alterar el contenido del guion.
        contract.telemetria_cerebro = {
          ...contract.telemetria_cerebro,
          presupuesto_usado_usd: 0.0,
          herramientas_descubiertas: [
            ...new Set([...(contract.telemetria_cerebro?.herramientas_descubiertas || []), `groq:${this.model}`]),
          ],
        };
        const audit = validateContract(contract);
        if (!audit.valid) {
          lastError = `Contrato inválido desde Groq: ${audit.errors.join('; ')}`;
          break;
        }
        return {
          contract,
          source: 'groq',
          model: this.model,
          attempts,
          rateLimited,
          usage: data.usage || null,
          latencyMs: Date.now() - started,
          audit,
          error: null,
        };
      } catch (err) {
        lastError = err.message;
        break;
      }
    }

    if (!allowFallback) throw new Error(lastError || 'Groq falló');
    return this.#fallback(brief, lastError, rateLimited);
  }

  #fallback(brief, reason, rateLimited = false) {
    const contract = localScreenplay(brief);
    contract.telemetria_cerebro.herramientas_descubiertas.push('fallback:guionista_local');
    return {
      contract,
      source: 'local',
      model: 'guionista_local:0.0',
      attempts: 0,
      rateLimited,
      usage: null,
      latencyMs: 0,
      audit: validateContract(contract),
      error: reason,
    };
  }
}
