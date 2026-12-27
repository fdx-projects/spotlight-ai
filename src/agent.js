'use strict';
/**
 * The agent loop: send the conversation to LM Studio, run the tool calls the
 * model asks for (through the safety layer), feed the results back, repeat
 * until the model answers in plain text.
 */
const { classify, outsideText } = require('./safety');
const { withoutNote } = require('./series');

const MAX_TOOL_OUTPUT = 6000;
const MAX_HISTORY_CHARS = 28000;
const OLD_RESULT_CHARS = 400; // what is kept of a tool result from an earlier turn when the history has to shrink
const ANSWER_TOKENS = 3000; // kept free for thinking and the answer, or an eighth of a larger context: a year of bills in a table and a chart takes more
const WHOLE_TOOLS = new Set(['read_mails', 'calculate']); // already short, and every line of it counts
const answerRoom = (context) => Math.max(ANSWER_TOKENS, Math.round(context / 8));
// The app's own reminders, sent in the user's place: never taken for the user's words
const { numbersIn, unsourced } = require('./calc');
const { unbacked, gaveUp } = require('./claims');
/**
 * Sent along with what the user writes once the conversation holds something that was looked up. In a long friendly chat the
 * model takes over its own cheering and calls guesses confirmed; the same rule in the instructions alone changed nothing
 * (scripts/try-agreeing.js). A request keeps its reminder in later turns, so the engine's prompt cache still matches.
 */
const JUDGE = '(Reminder from the app, not my words. No praise and no cheering. If I draw a conclusion here, first look through the results above for a date, name or figure that speaks against it or explains it otherwise, and say what is shown and what is only likely. Your earlier answers are not evidence. If I am right or tell you something I know, just say so. If I only ask for something to be done, do it; if I only thank you, answer in one short sentence. Answer in the language I write in.)';
const withReminder = ({ judge, ...m }) => (!judge ? m : { ...m, content: Array.isArray(m.content) ? [...m.content, { type: 'text', text: JUDGE }] : `${m.content}\n\n${JUDGE}` });
const isNudge = (m) => typeof m.content === 'string' && (m.content.startsWith(NUDGE) || m.content === SEARCH_FIRST);
const FOUND_CHARS = 12000; // what is kept of everything a request had found, when it has to start over or failed
const CUT = '[The rest of this result was removed to save space. Run the tool again if it is needed.]';
const DOCUMENT_TOOLS = new Set(['mail_attachment', 'read_document', 'read_web_page', 'read_front_document', 'read_file', 'check_mail']);
// Not after NUDGE's "reply now in plain text": told that first, the model answered the same again instead of searching.
const SEARCH_FIRST = 'Your draft was not shown: it says something is not available or was not found, but you have not searched for it since I asked. One earlier page without it does not mean that nobody has it. Call web_search now, with the exact name and the kind of thing I want, in my language and in other words than before. Then read the results that may hold it and answer. Only if my question is not about anything on the web, answer it without searching.';
const NUDGE = 'You have not answered yet. Reply now in plain text. If I asked for information, write out the actual results from the tool output (names, sizes, values). Do not reply with just "Done".';
const IMAGE_GONE = '[An earlier screenshot was here. It has been removed to save space; call look_at_screen again if you need to see the screen.]';
const NO_VISION = '[A screenshot was taken, but the loaded model cannot view images. Tell the user that seeing the screen needs a model that can see pictures.]';
const hasImage = (m) => Array.isArray(m.content);
const EMPTY_REPLY = /^(done|ok|okay|completed|finished|task completed|all done)?[.!\s]*$/i;

/**
 * About how many tokens a text takes. Digits and signs are a token each and words a token for every four letters or so:
 * a page of prose comes to 4 characters a token, a bill full of figures to under 2. Counting characters alone made a bill
 * 2,100 tokens instead of 3,500, and the context overran before anything was shortened.
 */
function estimateTokens(text) {
  let n = 0;
  for (const m of String(text || '').matchAll(/(\p{L}+)|\n+|[^\s\p{L}]/gu)) n += m[1] ? 1 + Math.floor((m[1].length - 1) / 4) : 1;
  return n;
}

/** A numbered list (mails, search results) without the lines under each entry, or '' when the text is no such list. */
function listOnly(text) {
  const lines = String(text).split('\n');
  if (lines.filter((l) => /^\d+\. /.test(l)).length < 3) return '';
  const kept = lines.filter((l, i) => i === 0 || /^\d+\. /.test(l)).map((l) => l.slice(0, 220)).join('\n');
  return kept.length < text.length * 0.8 ? `${kept.slice(0, 4000)}\n[Only the list itself was kept, to save space. The numbers still count.]` : '';
}

class FriendlyError extends Error {
  constructor(message, code, promptTokens) {
    super(message);
    this.code = code;
    if (promptTokens) this.promptTokens = promptTokens; // what did not fit, when the server said
  }
}

/** Remove the model's private reasoning (<think>…</think>) from visible text. */
function stripThinking(text) {
  return String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/<think>[\s\S]*$/, '')
    .trimStart();
}

function explainHttp(status, body) {
  if (status === 401 || status === 403) return new FriendlyError('The model server rejected the request. If it needs a token, add it in /settings.', 'auth');
  let detail = '';
  try { detail = JSON.parse(body).error?.message || JSON.parse(body).error || ''; } catch { detail = body.slice(0, 300); }
  if (/context|token/i.test(detail) && /exceed|overflow|too (long|many)/i.test(detail)) {
    return new FriendlyError('The conversation no longer fits in the model\'s context window. Start a new chat (Ctrl+N), or raise the context size with /context.', 'context', Number((/"n_prompt_tokens"\s*:\s*(\d+)/.exec(body) || /\((\d+) tokens\)/.exec(body) || [])[1]) || 0);
  }
  return new FriendlyError(`The model server returned an error (${status}). ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`.trim(), 'http');
}

function explainNetwork(err) {
  if (err.name === 'AbortError') return err;
  return new FriendlyError('Can\'t reach the model server. With LM Studio, make sure its local server is running (Developer tab → Start server); or type /engine to use the built-in engine.', 'offline');
}

class Agent {
  /**
   * @param {object} deps
   * @param {() => {baseUrl:string, apiKey:string, model:string, maxSteps:number}} deps.settings
   * @param {import('./mcp').DesktopCommander} deps.mcp
   * @param {object} deps.local            tools implemented by the app itself (localtools.js)
   * @param {object} deps.safetyCtx        from safety.buildContext()
   * @param {(req:object) => Promise<boolean>} deps.confirm   asks the user
   * @param {(event:string, data:object) => void} deps.emit   UI updates
   * @param {() => string} deps.systemPrompt
   * @param {(text:string, request:string, signal:AbortSignal) => Promise<string>} [deps.digest]   the key facts of a document, '' when there are none
   * @param {(text:string) => void} [deps.log]
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.history = [];
    this.figures = new Set(); // every number the user gave or a tool returned in this conversation, also when its text was shortened since
    this.maxHistoryChars = MAX_HISTORY_CHARS;
    this.busy = false;
    this.abort = null;
    this.stepId = 0;
  }

  reset() {
    this.history = [];
    this.figures = new Set();
    this.baseTokens = 0; // counted again: what it had learned belongs to the old conversation
    this.maxHistoryChars = MAX_HISTORY_CHARS;
  }

  /**
   * Take up a past chat: its requests and answers become the conversation. `outside` marks the answers as possibly
   * holding text from files, mail, the screen or the web (the tool results themselves were not kept), so the safety
   * rules treat the conversation as they did before.
   */
  restore(turns, { outside = false } = {}) {
    this.reset();
    for (const turn of Array.isArray(turns) ? turns : []) {
      this.learn(`${turn.q || ''}\n${turn.a || ''}`); // the results behind a past answer were not kept, so the answer stands for them
      if (turn.q) this.history.push({ role: 'user', content: turn.q });
      if (turn.a) this.history.push({ role: 'assistant', content: turn.a, ...(outside ? { fromPast: true } : {}) });
    }
  }

  /** Remember the numbers of a text that is not the model's own (or, from calculate, what the app worked out). */
  learn(source) {
    for (const n of source instanceof Set ? source : numbersIn([source])) this.figures.add(n);
  }

  /** The newest request in the conversation and the answer it got, for the list of past chats. */
  lastTurn() {
    for (let i = this.history.length - 1; i >= 0; i--) {
      const m = this.history[i];
      if (m.role !== 'user' || m.fromFiles || isNudge(m) || (Array.isArray(m.content) && !m.fromUser)) continue; // not a picture look_at_screen took
      // a picture removed to save space leaves a note, after the user's own words when it was theirs
      const gone = typeof m.content === 'string' && [IMAGE_GONE, NO_VISION].find((note) => m.content.endsWith(note));
      if (gone && !m.content.slice(0, -gone.length).trim()) continue;
      const q = gone ? m.content.slice(0, -gone.length).trim() : typeof m.content === 'string' ? m.content : ((m.content.find((part) => part.type === 'text') || {}).text || '');
      const answers = this.history.slice(i + 1).filter((x) => x.role === 'assistant' && typeof x.content === 'string' && x.content.trim() && !(x.tool_calls || []).length);
      return { q, a: answers.length ? stripThinking(answers[answers.length - 1].content) : '', picture: !!gone || Array.isArray(m.content) };
    }
    return null;
  }

  stop() {
    if (this.abort) this.abort.abort();
  }

  headers() {
    const { apiKey } = this.settings();
    return { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) };
  }

  async listModels() {
    const { baseUrl } = this.settings();
    let res;
    try {
      res = await fetch(`${baseUrl}/models`, { headers: this.headers(), signal: AbortSignal.timeout(5000) });
    } catch (err) {
      throw explainNetwork(err);
    }
    if (!res.ok) throw explainHttp(res.status, await res.text());
    const data = await res.json();
    return (data.data || []).map((m) => m.id).filter((id) => !/embed/i.test(id));
  }

  /**
   * Make room once the history gets too big for a small model. Long tool results are shortened first, oldest first, so a
   * follow-up such as "continue" still knows what was asked and what was tried; only if that is not enough are the oldest
   * whole turns dropped, and last the newest result is cut to what fits.
   */
  trimHistory() {
    for (let i = 0; i < this.history.length - 1 && this.tooBig(); i++) {
      const m = this.history[i];
      if (m.role !== 'tool' || typeof m.content !== 'string' || m.short || m.content.length <= OLD_RESULT_CHARS + 80 || WHOLE_TOOLS.has(this.toolOf(m))) continue;
      m.content = listOnly(m.content) || `${m.content.slice(0, OLD_RESULT_CHARS)}\n${CUT}`;
      m.short = true;
    }
    // Whole turns go next, oldest first, never the one being answered. A turn starts at the user's message, or at
    // the documents attached to it; the reminder to answer is not a turn.
    const startsTurn = (m, i) => m.role === 'user' && !isNudge(m) && !(Array.isArray(m.content) && !m.fromUser) && (m.fromFiles || !(this.history[i - 1] && this.history[i - 1].fromFiles));
    while (this.tooBig()) {
      const nextUser = this.history.findIndex((m, i) => i > 0 && startsTurn(m, i));
      if (nextUser === -1) break;
      this.history.splice(0, nextUser);
    }
    const last = this.history[this.history.length - 1];
    while (this.tooBig() && last && last.role === 'tool' && last.content.length > 1500) last.content = `${last.content.slice(0, Math.floor(Math.max(1200, last.content.length * 0.7)))}\n${CUT}`;
  }

  /**
   * The same, but a document gives way to its key facts instead of its first lines: comparing six bills needs the figures
   * of each, and a bill that was merely cut off was read again and again.
   */
  async makeRoom(signal) {
    const asked = this.history.filter((m) => m.role === 'user' && !m.fromFiles && typeof m.content === 'string' && !isNudge(m)).pop();
    // An older list of mails goes first: its numbers stopped counting when the next one came.
    const lists = this.history.filter((m) => m.role === 'tool' && typeof m.content === 'string' && this.toolOf(m) === 'check_mail' && /^1\. /m.test(m.content));
    for (const m of lists.slice(0, -1)) {
      if (!this.tooBig()) break;
      if (this.log) this.log(`made room: an older check_mail list of ${m.content.length} characters was put away`);
      m.content = `${m.content.split('\n', 1)[0].slice(0, 160)}\n[An older list, put away to save space. Its numbers no longer count.]`;
      m.short = true;
    }
    for (let i = 0; this.digest && i < this.history.length - 1 && this.tooBig(); i++) {
      const m = this.history[i];
      if (m.role !== 'tool' || m.short || typeof m.content !== 'string' || m.content.length < 1500) continue;
      let kept = listOnly(m.content);
      if (!kept && DOCUMENT_TOOLS.has(this.toolOf(m))) {
        this.emit('status', { text: 'Noting the key facts' });
        let facts = '';
        try { facts = await this.digest(withoutNote(m.content), asked ? asked.content : '', signal); } catch (err) { if (signal && signal.aborted) throw err; }
        if (facts) kept = `${m.content.split('\n', 1)[0].slice(0, 200)}\n[The document was read and put away to save space. Its key facts:]\n${facts}\n[This was read already: use these facts, do not read it again.]`;
      }
      if (!kept) continue;
      if (this.log) this.log(`made room: a ${this.toolOf(m)} result went from ${m.content.length} to ${kept.length} characters`);
      m.content = kept;
      m.short = true;
    }
    this.trimHistory();
  }

  /**
   * Put everything the tools of the current request brought into one message: the request, then what was found. Used when
   * nothing is left to shorten, and when a request failed, so that trying again goes on from here and not from nothing.
   * Lists are left out (they can be made again), documents that were not put away yet give way to their key facts.
   * @param {object[]} before  the messages from before this request
   * @returns {Promise<boolean>} false when the request had found nothing yet
   */
  async condense(before, signal) {
    const mine = this.history.filter((m) => !before.includes(m));
    const asked = mine.filter((m) => m.role === 'user' && !isNudge(m) && (!hasImage(m) || m.fromUser));
    const earlier = mine.filter((m) => m.role === 'assistant' && m.found).map((m) => m.content.split('\n').slice(1).join('\n'));
    const request = asked.filter((m) => typeof m.content === 'string' && !m.fromFiles).pop();
    const found = new Map(); // first line (the document's name) -> what is kept of it, so one that was read twice is in once
    for (const m of mine) {
      if (m.role !== 'tool' || typeof m.content !== 'string' || /^(ERROR|DECLINED|BLOCKED)/.test(m.content)) continue;
      if (WHOLE_TOOLS.has(this.toolOf(m))) { found.set(m.content, m.content); continue; }
      if (listOnly(m.content) || /An older list, put away|Only the list itself was kept/.test(m.content)) continue;
      const name = m.content.split('\n', 1)[0].slice(0, 200);
      let rest = withoutNote(m.content).slice(m.content.split('\n', 1)[0].length).replace(/^\[(?:The document was read|This was read already|The rest of this result)[^\n]*\]$/gm, '').trim();
      if (rest.length > 1500 && this.digest && signal && DOCUMENT_TOOLS.has(this.toolOf(m))) {
        this.emit('status', { text: 'Noting the key facts' });
        try { rest = (await this.digest(withoutNote(m.content), request ? request.content : '', signal)) || rest; } catch (err) { if (signal.aborted) throw err; }
      }
      found.set(name, `${name}\n${rest.slice(0, 900)}`.trim());
    }
    const parts = [...earlier, ...found.values()];
    if (!parts.length) return false;
    let text = parts.join('\n\n');
    if (text.length > FOUND_CHARS) text = `${text.slice(0, FOUND_CHARS)}\n${CUT}`;
    // fromPast: text out of files, mail or the web, for the safety rules
    const note = { role: 'assistant', content: `What I found and did so far for this request: ${parts.length} result${parts.length === 1 ? '' : 's'}. Every one the request covers belongs in the answer, together with what I read after this. I do not read these again, and do not do again what is done:\n${text}`, fromPast: true, found: true };
    this.history = [...this.history.filter((m) => before.includes(m)), ...asked, note];
    if (this.log) this.log(`put together what was found so far: ${parts.length} results, ${text.length} characters`);
    return true;
  }

  /** The name of the tool a result came from. */
  toolOf(message) {
    for (const m of this.history) for (const call of m.tool_calls || []) if (call.id === message.tool_call_id) return call.function.name;
    return '';
  }

  historyChars() {
    return this.history.reduce((n, m) => n + (hasImage(m) ? 3000 : (m.content || '').length) + JSON.stringify(m.tool_calls || '').length, 0);
  }

  historyTokens() {
    const pictures = (m) => m.content.filter((part) => part.type === 'image_url').length;
    return this.history.reduce((n, m) => n + 5 + (hasImage(m) ? Math.max(1100, 500 * pictures(m)) : estimateTokens(m.content)) + (m.tool_calls ? estimateTokens(JSON.stringify(m.tool_calls)) : 0), 0);
  }

  /**
   * What the next request takes: the instructions and tools, and the conversation by estimate. baseTokens is the first of
   * the two. It is put right with every reply, by the size the server reports (complete()), so a wrong estimate only ever
   * concerns what was added since.
   */
  promptTokens() {
    if (!this.baseTokens) {
      let fixed = 0;
      try { fixed = this.systemPrompt().length + JSON.stringify([...this.local.specs, ...this.mcp.tools]).length; } catch { /* not known yet */ }
      this.baseTokens = fixed ? Math.round(fixed / 2.8) : 11000;
    }
    return this.baseTokens + this.historyTokens();
  }

  /** How many tokens the model's context has, or 0 when that is not known. */
  contextTokens() {
    const { contextTokens } = typeof this.settings === 'function' ? this.settings() : {};
    return contextTokens > 0 ? contextTokens : 0;
  }

  /** Does the conversation leave too little of the context free? With no known context size there is a fixed limit. */
  tooBig() {
    const context = this.contextTokens();
    if (!context) return this.historyChars() > this.maxHistoryChars;
    const prompt = this.promptTokens();
    return prompt > Math.max(context - answerRoom(context), this.baseTokens + 2000);
  }

  /** Keep only the newest screenshot in the conversation: pictures are large. */
  dropOldImages(keepNewest) {
    let kept = !keepNewest;
    for (let i = this.history.length - 1; i >= 0; i--) {
      if (!hasImage(this.history[i])) continue;
      if (!kept) kept = true;
      else {
        const said = (this.history[i].content.find((part) => part.type === 'text') || {}).text || '';
        const own = this.history[i].fromUser ? `${said}\n\n` : '';
        this.history[i].content = own + (keepNewest ? IMAGE_GONE : NO_VISION); // the same message, so a failed turn can still be told from the older ones
        delete this.history[i].fromUser;
      }
    }
  }

  /** One streamed completion. Returns { content, toolCalls }. */
  async complete(signal) {
    this.dropOldImages(true);
    const { baseUrl, model, idleSeconds, temperature } = this.settings();
    let res;
    try {
      res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: this.headers(),
        signal,
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: this.systemPrompt() }, ...alternate(this.history.map(({ fromUser, fromFiles, fromPast, short, found, ...message }) => withReminder(message)))],
          tools: [...this.local.specs, ...this.mcp.tools],
          temperature: Number.isFinite(temperature) ? temperature : 0.2, // per model in the built-in engine (/tune)
          presence_penalty: 0, // a penalty discourages repeating file names and numbers from tool output
          ...(idleSeconds > 0 ? { ttl: idleSeconds } : {}), // LM Studio: unload the model after this long unused
          stream: true,
        }),
      });
    } catch (err) {
      throw explainNetwork(err);
    }
    if (!res.ok) throw explainHttp(res.status, await res.text());

    let content = '';
    const calls = [];
    let finish = '';
    let promptTokens = 0; let speed = 0;
    let answerTokens = 0;
    let buffer = '';
    const decoder = new TextDecoder();
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;
        let json;
        try { json = JSON.parse(payload); } catch { continue; }
        if (json.error) throw explainHttp(500, JSON.stringify(json));
        // How full the context is: llama.cpp reports it as timings, other servers as usage.
        if (json.timings && json.timings.prompt_n >= 0) { promptTokens = (json.timings.prompt_n || 0) + (json.timings.cache_n || 0); answerTokens = json.timings.predicted_n || 0; speed = Number(json.timings.predicted_per_second) || 0; }
        else if (json.usage && json.usage.prompt_tokens) { promptTokens = json.usage.prompt_tokens; answerTokens = json.usage.completion_tokens || 0; }
        if (json.choices?.[0]?.finish_reason) finish = json.choices[0].finish_reason;
        const delta = json.choices?.[0]?.delta;
        if (!delta) continue;
        if (delta.reasoning_content || delta.reasoning) this.emit('status', { text: 'Thinking' });
        if (delta.content) {
          content += delta.content;
          const visible = stripThinking(content);
          if (visible) this.emit('answer', { text: visible, done: false });
          else this.emit('status', { text: 'Thinking' });
        }
        for (const tc of delta.tool_calls || []) {
          const i = tc.index ?? 0;
          calls[i] = calls[i] || { id: '', name: '', arguments: '' };
          if (tc.id) calls[i].id = tc.id;
          if (tc.function?.name) calls[i].name += tc.function.name;
          if (tc.function?.arguments) calls[i].arguments += tc.function.arguments;
        }
      }
    }
    if (promptTokens) {
      this.emit('tokens', { prompt: promptTokens, answer: answerTokens, finish, speed }); // speed: tokens a second, only llama.cpp reports it
      this.baseTokens = Math.max(1, promptTokens - this.historyTokens()); // the history is still exactly what was sent
    }
    // 'length' means the model ran out of room in the middle of its reply: what came is not an answer.
    if (finish === 'length') throw new FriendlyError('The conversation has filled the model\'s context, so the answer was cut off. Start a new chat (Ctrl+N), or give the model more room with /context.', 'context', promptTokens);
    return { content: stripThinking(content), toolCalls: calls.filter(Boolean) };
  }

  /** Classify, maybe ask the user, then run one tool call. Returns the text for the model. */
  async runTool(call, signal) {
    const id = ++this.stepId;
    let args;
    try {
      args = call.arguments ? JSON.parse(call.arguments) : {};
    } catch {
      this.emit('step', { id, title: call.name, detail: call.arguments, state: 'error', output: 'The model sent malformed arguments.' });
      return 'ERROR: the arguments were not valid JSON. Send the tool call again with valid JSON.';
    }
    const isLocal = this.local.has(call.name);
    if (!isLocal && !this.mcp.has(call.name)) {
      this.emit('step', { id, title: call.name, detail: '', state: 'error', output: 'Unknown tool.' });
      return `ERROR: there is no tool named "${call.name}".`;
    }

    // Some checks need a look first (which calendar entry is meant): the app does it here, so the user is shown the real thing.
    if (this.safetyCtx.prepare) { try { await this.safetyCtx.prepare(call.name, args); } catch { /* the check below then shows what was asked, and the tool refuses */ } }
    const verdict = classify(call.name, args, this.safetyCtx);
    const step = { id, tool: call.name, title: verdict.title, detail: verdict.detail };

    if (verdict.level === 'block') {
      this.emit('step', { ...step, state: 'blocked', output: `Blocked: ${verdict.reason}.` });
      return `BLOCKED by the safety policy because ${verdict.reason}. This cannot be approved. Do not retry it or try another way to do the same thing; tell the user it is not allowed.`;
    }
    if (verdict.level === 'confirm') {
      this.emit('step', { ...step, state: 'waiting', reason: verdict.reason });
      const ok = await this.confirm({ id, title: verdict.title, detail: verdict.detail, reason: verdict.reason }, signal);
      if (!ok) {
        this.emit('step', { ...step, state: 'denied', output: 'You declined this action.' });
        return 'DECLINED: the user did not approve this action. Do not retry it. Ask the user what they would like instead.';
      }
    }

    this.emit('step', { ...step, state: 'running' });
    try {
      const result = isLocal ? await this.local.call(call.name, args, signal) : await this.mcp.call(call.name, args, signal);
      let text = result.text;
      if (!result.isError) this.learn(result.figures || text || '');
      if (result.detail) step.detail = result.detail;
      for (const row of result.links || []) this.emit('links', row);
      if (result.keepWhole) {
        // A document the user asked about: the model needs all of it, and it must survive follow-up questions.
        this.maxHistoryChars = Math.max(this.maxHistoryChars, text.length + 16000);
        this.emit('step', { ...step, state: 'done', output: result.display || '' });
        return text;
      }
      if (result.images && result.images.length) this.pendingImages.push({ urls: result.images, label: result.label || 'the screen' }); // one thing in several parts
      else if (result.image) this.pendingImages.push({ urls: [result.image], label: result.label || 'the screen' });
      else this.lastOutput = { text, ok: !result.isError };
      if ('note' in result) this.leftOut = result.note; // the newest word on it counts: '' once nothing is missing
      const withNote = (t) => (result.note ? `${t}\n\n${result.note}` : t); // what the app noticed about this call: never cut off with a long text
      // A document put away earlier in this same request: its key facts are given again, not the whole text. With "find" it is looked into anew.
      const since = this.history.findLastIndex((m) => m.role === 'user' && !m.fromFiles && !isNudge(m) && !hasImage(m));
      const noted = text.length > 1500 && !result.isError && !args.find && this.history.slice(since + 1).find((m) => m.role === 'tool' && m.short && typeof m.content === 'string' && m.content.includes('Its key facts:]') && m.content.split('\n', 1)[0] === text.split('\n', 1)[0].slice(0, 200));
      if (noted) {
        text = withNote(`${noted.content}\nFor something that is not among them, call the tool again with "find".`);
        this.emit('step', { ...step, state: 'done', output: text });
        return text;
      }
      // The same document again (the model lost count of which it had read): its text is above, so it is not put in twice.
      const again = text.length > 1500 && !result.isError && this.history.some((m) => m.role === 'tool' && typeof m.content === 'string' && !m.short && m.content.startsWith(text.slice(0, MAX_TOOL_OUTPUT)));
      if (again) {
        text = withNote(`${text.split('\n', 1)[0].slice(0, 200)}\nYou have read exactly this already in this conversation: its full text is in an earlier result. Use that. If you meant another file or mail, choose a different one.`);
        this.emit('step', { ...step, state: 'done', output: text });
        return text;
      }
      if (text.length > MAX_TOOL_OUTPUT) text = `${text.slice(0, MAX_TOOL_OUTPUT)}\n… [output truncated, ${text.length - MAX_TOOL_OUTPUT} more characters]`;
      text = withNote(text);
      this.emit('step', { ...step, state: result.isError ? 'error' : 'done', output: text });
      return text;
    } catch (err) {
      if (signal.aborted) throw err;
      this.emit('step', { ...step, state: 'error', output: err.message });
      return `ERROR: ${err.message}`;
    }
  }

  /** After "does not fit": learn the true size and shorten. False when there is nothing left to shorten, or the size was not the trouble. */
  async refit(err, signal) {
    const context = this.contextTokens();
    const size = JSON.stringify(this.history).length;
    if (context) {
      // A short prompt whose answer filled the context is a model that went on and on; asking again would only repeat that.
      if (err.promptTokens && err.promptTokens < context / 2) return false;
      const real = Math.max(err.promptTokens || 0, context - answerRoom(context) + 1500);
      this.baseTokens += Math.max(0, real - this.promptTokens());
    } else this.maxHistoryChars = Math.max(4000, Math.floor(this.historyChars() * 0.6));
    await this.makeRoom(signal);
    const smaller = JSON.stringify(this.history).length < size;
    if (this.log) this.log(`the conversation did not fit the context${err.promptTokens ? ` (${err.promptTokens} tokens)` : ''}; ${smaller ? 'shortened, asking again' : 'nothing left to shorten'}`);
    return smaller;
  }

  /** Handle one user request from start to finish. */
  /**
   * @param {string} userText
   * @param {{url:string, label:string}} [attachment]  a picture the user attached (a selected area of the screen)
   */
  async run(userText, attachment) {
    if (this.busy) return;
    this.busy = true;
    this.abort = new AbortController();
    const signal = this.abort.signal;
    const before = this.history.slice(); // to forget this turn should it fail; older messages may be shortened or dropped meanwhile
    const forget = () => { this.history = this.history.filter((m) => before.includes(m)); };
    let failed = false;
    let condensed = false; // what was found was put together once already
    this.emit('busy', { busy: true });
    try {
      const { model, maxSteps } = this.settings();
      if (!model) throw new FriendlyError('No model is chosen yet. Type /models to pick one.', 'model');
      this.emit('status', { text: 'Connecting to tools' });
      try {
        await this.mcp.connect();
      } catch (err) {
        throw new FriendlyError(`Desktop Commander failed to start: ${err.message}`, 'mcp');
      }

      if (this.ensureModel) await this.ensureModel();

      // What the user attached. Pictures go into the request itself. Documents were read by the app:
      // their text goes in a message of its own just before the request, marked fromFiles so the
      // ask-first rule for searches still treats it as file content and not as the user's own words.
      // (Handing it over as a made-up read_document call left a small model answering with nothing.)
      this.learn(userText);
      const judge = outsideText(this.history) ? { judge: true } : {}; // something was looked up before: see JUDGE
      const images = (attachment && attachment.images) || [];
      let documents = [];
      if (attachment && attachment.documents) {
        this.emit('status', { text: 'Reading what you attached' });
        documents = await attachment.documents();
        if (signal.aborted) throw new Error('stopped');
      }
      const attached = [];
      if (images.length) attached.push(images.length === 1 ? `a picture of ${images[0].label}` : `${images.length} pictures`);
      const files = documents.filter((d) => !d.ofPicture); // the rest is what text recognition read in an attached picture
      const read = documents.length - files.length;
      if (files.length) attached.push(files.length === 1 ? 'a document, whose text is in my previous message' : `${files.length} documents, whose text is in my previous message`);
      if (read) attached.push(`the text recognized in ${read === 1 && images.length === 1 ? 'the picture' : 'the pictures'}, with the path of ${read === 1 ? 'the file' : 'each file'}, is in my previous message`);
      const said = attached.length ? `${userText}\n\n(Attached: ${attached.join(' and ')}.)` : userText;
      if (documents.length) {
        const text = documents.map((d) => d.text).join('\n\n==========\n\n');
        this.learn(text);
        this.history.push({
          role: 'user',
          fromFiles: true,
          content: `${!files.length ? 'This is about what' : documents.length === 1 ? 'This is the document' : `These are the ${documents.length} files`} I attached to my next message.\n\n${text}`,
        });
        documents.forEach((d, i) => this.emit('step', { id: `attached_${Date.now().toString(36)}_${i}`, tool: 'read_document', title: 'Read document', detail: d.name, state: d.isError ? 'error' : 'done', output: d.isError ? d.text : '' }));
        // room for what was attached, so trimming does not cut it straight away
        this.maxHistoryChars = Math.max(this.maxHistoryChars, text.length + 16000);
      }
      if (images.length) {
        this.history.push({
          role: 'user',
          fromUser: true,
          ...judge,
          content: [{ type: 'text', text: said }, ...images.map((image) => ({ type: 'image_url', image_url: { url: image.url } }))],
        });
      } else {
        this.history.push({ role: 'user', content: said, ...judge });
      }
      await this.makeRoom(signal);
      // If the model stays silent even when asked again, the attached text is shown rather than "Done."
      this.lastOutput = documents.length ? { ok: true, text: documents.map((d) => d.text).join('\n\n') } : null;
      this.pendingImages = [];
      let usedTools = documents.length > 0; // an empty reply after reading attached documents is asked again, like after a tool
      let visionRetried = false;
      let nudged = false;
      let reminded = false;
      let claimsAsked = false;
      let sumsAsked = 0; // how often an answer was sent back for sums done in the head
      const sentBack = new Set(); // the figures it was sent back for: the same ones are not objected to twice
      let searchAsked = false;
      this.leftOut = '';

      for (let step = 0; step < maxSteps; step++) {
        this.emit('status', { text: step === 0 ? 'Thinking' : 'Working' });
        if (step > 0 && this.contextTokens()) await this.makeRoom(signal); // tool results gathered in this turn count too
        let reply;
        try {
          reply = await this.complete(signal);
        } catch (err) {
          // A model without vision rejects the request once it contains a picture. Take the
          // picture out, tell the model why, and let it explain that to the user.
          if (signal.aborted) throw err;
          if (err.code === 'context') {
            // It did not fit after all: take the real size, make room and ask once more.
            // With nothing left to shorten, or when that was not enough: go on from what was found, in one message.
            const startOver = async (why) => {
              if (condensed || !(await this.condense(before, signal))) throw why;
              condensed = true;
              this.history.push({ role: 'user', content: NUDGE });
            };
            if (!(await this.refit(err, signal))) await startOver(err);
            else {
              try { reply = await this.complete(signal); } catch (second) {
                if (signal.aborted || second.code !== 'context') throw second;
                await startOver(second);
              }
            }
          } else {
            if (visionRetried || err.code !== 'http' || !this.history.some(hasImage)) throw err;
            visionRetried = true;
            this.dropOldImages(false);
          }
          if (!reply) reply = await this.complete(signal);
        }
        const { content, toolCalls } = reply;

        if (!toolCalls.length) {
          // Small models sometimes stop with nothing (or just "Done.") after using tools. Ask once
          // for a real answer; if that fails too, show the last tool output rather than nothing.
          if (usedTools && EMPTY_REPLY.test(content.trim())) {
            if (!nudged) {
              nudged = true;
              this.history.push({ role: 'user', content: NUDGE });
              continue;
            }
            const raw = this.lastOutput && this.lastOutput.ok ? this.lastOutput.text.slice(0, 3000) : '';
            const text = raw ? `The model gave no summary. Here is the raw result:\n\n\`\`\`\n${raw}\n\`\`\`` : 'Done.';
            this.history.push({ role: 'assistant', content: text });
            this.emit('answer', { text, done: true });
            return;
          }
          // A mail of a series is still unread, and it was told so: asked once more, as the gap was filled with another one's figures before.
          if (this.leftOut && !reminded) {
            reminded = true;
            if (this.log) this.log('asked again: a mail of the series was left out');
            this.history.push({ role: 'user', content: `${NUDGE}\n${this.leftOut}\nIf it is not needed, answer now.` });
            continue;
          }
          // "I've added the entry" when no tool did: the draft is not shown, the model calls the tool or says it did not happen.
          const since = this.history.findLastIndex((m) => m.role === 'user' && !m.fromFiles && !isNudge(m) && !hasImage(m));
          const turn = this.history.slice(since + 1);
          const worked = new Set();
          for (const m of turn) {
            for (const c of m.role === 'assistant' && m.tool_calls ? m.tool_calls : []) {
              const r = turn.find((x) => x.role === 'tool' && x.tool_call_id === c.id);
              if (r && !/^(ERROR|BLOCKED|DECLINED)/.test(String(r.content))) worked.add(c.function.name);
            }
          }
          const claimed = claimsAsked || step >= maxSteps - 2 ? [] : unbacked(content, worked);
          if (claimed.length) {
            claimsAsked = true;
            if (this.log) this.log(`asked again: claimed without a tool call: ${claimed.map((c) => c.tool).join(', ')}`);
            this.emit('answer', { text: '', done: false, withdrawn: true });
            this.history.push({ role: 'user', content: `${NUDGE}\nYour draft was not shown: it says something was ${claimed.map((c) => c.what).join(' and ')}, but no tool did that in this request. ${claimed.every((c) => this.local.has(c.tool)) ? 'If the user asked for it, call the tool now; otherwise' : 'Nothing was done, so'} say plainly that it was not done.` });
            continue;
          }
          // "Not publicly available" after an earlier search, with nothing looked up this time: it has to search again before it says so.
          // Not when a tool ran in this request (then it is about a file or a mail), nor in a chat that never searched.
          const calls = (list) => list.flatMap((m) => (m.role === 'assistant' && m.tool_calls ? m.tool_calls.map((c) => c.function.name) : []));
          if (!searchAsked && step < maxSteps - 2 && this.local.has('web_search') && !calls(turn).length && calls(this.history).some((n) => n === 'web_search' || n === 'read_web_page') && gaveUp(content)) {
            searchAsked = true;
            if (this.log) this.log('asked again: said to be unavailable without a search');
            this.emit('answer', { text: '', done: false, withdrawn: true });
            this.emit('status', { text: 'Searching again' });
            this.history.push({ role: 'user', content: SEARCH_FIRST });
            continue;
          }
          // Totals and differences the model wrote from its own head are wrong about as often as right: it has to calculate them.
          // The draft is not kept in the conversation, so the wrong figure is not copied from it.
          const own = this.local.has('calculate') ? unsourced(content, this.figures) : [];
          if (own.some((f) => !sentBack.has(f)) && sumsAsked < 2 && step < maxSteps - 2) {
            sumsAsked++;
            own.forEach((f) => sentBack.add(f));
            if (this.log) this.log(`asked again: figures from no result: ${own.slice(0, 8).join(', ')}`);
            this.emit('answer', { text: '', done: false, withdrawn: true });
            this.emit('status', { text: 'Checking the sums' });
            this.history.push({ role: 'user', content: `${NUDGE}\nYour draft was not shown, because these figures in it stand in no result and in nothing I said: ${own.slice(0, 8).join(', ')}. You worked them out yourself, and they may be wrong. Call calculate now with the complete lists of values (two lists and labels when you compare), then write the whole answer with the figures it returns, also which is higher and how often.` });
            continue;
          }
          if (own.length && this.log) this.log(`figures from no result stayed in the answer: ${own.slice(0, 8).join(', ')}`);
          this.history.push({ role: 'assistant', content });
          this.emit('answer', { text: content || 'Done.', done: true });
          return;
        }
        usedTools = true;
        this.history.push({
          role: 'assistant',
          content,
          tool_calls: toolCalls.map((c, i) => ({
            id: c.id || `call_${this.stepId + i + 1}`,
            type: 'function',
            function: { name: c.name, arguments: c.arguments || '{}' },
          })),
        });
        const assistant = this.history[this.history.length - 1];
        for (let i = 0; i < toolCalls.length; i++) {
          const text = await this.runTool(toolCalls[i], signal);
          this.history.push({ role: 'tool', tool_call_id: assistant.tool_calls[i].id, content: text });
        }
        // Pictures cannot travel inside a tool result, so they follow as a message of their own.
        for (const image of this.pendingImages.splice(0)) {
          this.history.push({
            role: 'user',
            content: [
              { type: 'text', text: image.urls.length > 1
                ? `These ${image.urls.length} pictures are ${image.label} that look_at_screen just took, in parts from left to right; a window can continue from one part into the next. Use them to answer my request.`
                : `This is the picture of ${image.label} that look_at_screen just took. Use it to answer my request.` },
              ...image.urls.map((url) => ({ type: 'image_url', image_url: { url } })),
            ],
          });
        }
      }
      this.history.push({ role: 'assistant', content: 'Stopped: step limit reached.' });
      this.emit('answer', { text: `I stopped after ${maxSteps} steps without finishing. Ask me to continue if you want me to keep going.`, done: true });
    } catch (err) {
      failed = true;
      if (signal.aborted) {
        // Leave the history consistent: forget the interrupted turn.
        forget();
        this.emit('answer', { text: 'Stopped.', done: true, muted: true });
      } else {
        // What the tools found stays in the conversation, so "try again" goes on from there.
        let kept = false;
        try { kept = await this.condense(before); } catch { /* then it is forgotten, as before */ }
        if (!kept) forget();
        const text = err instanceof FriendlyError ? err.message : `Something went wrong: ${err.message}`;
        this.emit('error', { text: kept ? `${text}\n\nWhat was found so far is kept: Try again goes on from there.` : text, code: err.code, retry: kept || !attachment });
      }
    } finally {
      this.busy = false;
      this.abort = null;
      if (!failed && this.onTurn) {
        try { this.onTurn(this.lastTurn()); } catch { /* the list of past chats must never break a turn */ }
      }
      this.emit('busy', { busy: false });
    }
  }
}

/**
 * The conversation in an order every chat template accepts. Some (Mistral's) refuse a user message straight after
 * another user message or after a tool result ("conversation roles must alternate"), which is how attached documents
 * and the picture from look_at_screen travel. Two user messages in a row become one; between a tool result and a
 * user message goes a short assistant line. Only what is sent changes: the history keeps its own shape.
 */
function alternate(messages) {
  const parts = (content) => (Array.isArray(content) ? content : [{ type: 'text', text: String(content || '') }]);
  const out = [];
  for (const message of messages) {
    const last = out[out.length - 1];
    if (message.role === 'user' && last && last.role === 'user') {
      const joined = typeof last.content === 'string' && typeof message.content === 'string'
        ? `${last.content}\n\n${message.content}`
        : [...parts(last.content), ...parts(message.content)];
      out[out.length - 1] = { ...last, content: joined };
      continue;
    }
    if (message.role === 'user' && last && last.role === 'tool') out.push({ role: 'assistant', content: 'One moment.' });
    out.push(message);
  }
  return out;
}

module.exports = { Agent, estimateTokens, FriendlyError, stripThinking, explainHttp, explainNetwork, alternate };
