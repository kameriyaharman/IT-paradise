// One small wrapper for the AI provider chosen in Settings › AI (Claude, OpenAI or Gemini — the client's own API key).
const { getSettings } = require('./db');
const DEFAULT_MODEL = { anthropic: 'claude-haiku-5-5', openai: 'gpt-4o-mini', gemini: 'gemini-2.0-flash' };

async function config() {
  const s = await getSettings();
  const provider = s.ai_provider || 'anthropic';
  return { provider, key: s.ai_api_key || '', model: s.ai_model || DEFAULT_MODEL[provider] || '', s };
}
async function ready() { const c = await config(); return !!c.key; }

// messages: [{ role: 'user'|'assistant', content }]
async function chat({ system, messages, maxTokens = 900, temperature = 0.4 }) {
  const c = await config();
  if (!c.key) { const e = new Error('AI is not set up — add an API key in Settings › AI'); e.code = 'NO_AI'; throw e; }
  const msgs = messages.filter(m => m && m.content).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content).slice(0, 6000) }));
  let r, j;
  if (c.provider === 'openai') {
    r = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: c.model, max_tokens: maxTokens, temperature, messages: [{ role: 'system', content: system }, ...msgs] }) });
    j = await r.json(); if (!r.ok) throw new Error((j.error && j.error.message) || 'OpenAI error ' + r.status);
    return j.choices[0].message.content || '';
  }
  if (c.provider === 'gemini') {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(c.model)}:generateContent?key=${encodeURIComponent(c.key)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, generationConfig: { maxOutputTokens: maxTokens, temperature },
        contents: msgs.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })) }) });
    j = await r.json(); if (!r.ok) throw new Error((j.error && j.error.message) || 'Gemini error ' + r.status);
    return ((j.candidates || [])[0]?.content?.parts || []).map(p => p.text || '').join('');
  }
  r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': c.key, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: c.model, max_tokens: maxTokens, temperature, system, messages: msgs[0] && msgs[0].role === 'assistant' ? [{ role: 'user', content: 'Hello' }, ...msgs] : msgs }) });
  j = await r.json(); if (!r.ok) throw new Error((j.error && j.error.message) || 'Claude API error ' + r.status);
  return (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
}
module.exports = { chat, ready, config, DEFAULT_MODEL };
