'use strict';
// عميل LLM متوافق مع OpenAI (Ollama, vLLM, LiteLLM, llama.cpp server ...)
const cfg = () => ({
  base: (process.env.LLM_BASE_URL || 'http://127.0.0.1:11434/v1').replace(/\/$/, ''),
  model: process.env.LLM_MODEL || 'qwen2.5:7b-instruct',
  key: process.env.LLM_API_KEY || 'ollama',
  timeout: Number(process.env.LLM_TIMEOUT_MS || 25000),
  enabled: process.env.LLM_ENABLED !== '0'
});

async function chat(messages, { json = false, temperature = 0.3 } = {}) {
  const c = cfg();
  if (!c.enabled) throw new Error('LLM disabled');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), c.timeout);
  try {
    const body = { model: c.model, messages, temperature, stream: false };
    if (json) body.response_format = { type: 'json_object' };
    const r = await fetch(c.base + '/chat/completions', {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + c.key },
      body: JSON.stringify(body)
    });
    if (!r.ok) throw new Error('LLM HTTP ' + r.status);
    const j = await r.json();
    const text = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!text) throw new Error('LLM empty reply');
    return String(text);
  } finally { clearTimeout(t); }
}

function extractJson(text) {
  try { return JSON.parse(text); } catch (_) {}
  const m = String(text).match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (_) {} }
  return null;
}

async function status() {
  const c = cfg();
  if (!c.enabled) return { enabled: false, reachable: false, model: c.model, base: c.base };
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 2500);
    const r = await fetch(c.base + '/models', { signal: ctl.signal, headers: { authorization: 'Bearer ' + c.key } });
    clearTimeout(t);
    return { enabled: true, reachable: r.ok, model: c.model, base: c.base };
  } catch (_) { return { enabled: true, reachable: false, model: c.model, base: c.base }; }
}
module.exports = { chat, extractJson, status, cfg };
