'use strict';
/**
 * Short requests (cards, tasks, the toolbar) run with the model's private reasoning off. The built-in engine takes that with the
 * request: `enable_thinking` for models that can switch it off (Qwen3.5), `reasoning_effort: low` for those that cannot
 * (gpt-oss reads the second and ignores the first). Qwen4's template refuses the pair (HTTP 500, "Conflicting thinking
 * settings"), so a model that says so is asked with the first alone from then on.
 */
const refused = new Set();

/** @returns {Response} the model's answer to `body` (an object), with the thinking switches added when the engine is the built-in one */
async function post(url, { headers, signal, body, model, think = false, builtIn = false }) {
  const send = () => fetch(url, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({ ...body, ...(builtIn ? { chat_template_kwargs: refused.has(model) ? { enable_thinking: !!think } : { enable_thinking: !!think, reasoning_effort: 'low' } } : {}) }),
  });
  const res = await send();
  if (res.status === 500 && builtIn && !refused.has(model) && /conflicting thinking settings/i.test(await res.clone().text())) {
    refused.add(model);
    return send();
  }
  return res;
}

module.exports = { post, refused };
