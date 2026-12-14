'use strict';
/**
 * The agent loop: send the conversation to LM Studio, run the tool calls the
 * model asks for (through the safety layer), feed the results back, repeat
 * until the model answers in plain text.
 */
const { classify } = require('./safety');

const MAX_TOOL_OUTPUT = 6000;
const MAX_HISTORY_CHARS = 28000;
const OLD_RESULT_CHARS = 400; // what is kept of a tool result from an earlier turn when the history has to shrink
const NUDGE = 'You have not answered yet. Reply now in plain text. If I asked for information, write out the actual results from the tool output (names, sizes, values). Do not reply with just "Done".';
const IMAGE_GONE = '[An earlier screenshot was here. It has been removed to save space; call look_at_screen again if you need to see the screen.]';
const NO_VISION = '[A screenshot was taken, but the loaded model cannot view images. Tell the user that seeing the screen needs a model that can see pictures.]';
const hasImage = (m) => Array.isArray(m.content);
const EMPTY_REPLY = /^(done|ok|okay|completed|finished|task completed|all done)?[.!\s]*$/i;

class FriendlyError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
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
    return new FriendlyError('The conversation no longer fits in the model\'s context window. Start a new chat (Ctrl+N), or raise the context size with /context.', 'context');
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
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.history = [];
    this.maxHistoryChars = MAX_HISTORY_CHARS;
    this.busy = false;
    this.abort = null;
    this.stepId = 0;
  }

  reset() {
    this.history = [];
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
      if (turn.q) this.history.push({ role: 'user', content: turn.q });
      if (turn.a) this.history.push({ role: 'assistant', content: turn.a, ...(outside ? { fromPast: true } : {}) });
    }
  }

  /** The newest request in the conversation and the answer it got, for the list of past chats. */
  lastTurn() {
    for (let i = this.history.length - 1; i >= 0; i--) {
      const m = this.history[i];
      if (m.role !== 'user' || m.fromFiles || m.content === NUDGE || (Array.isArray(m.content) && !m.fromUser)) continue; // not a picture look_at_screen took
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
   * Make room once the history gets too big for a small model. Long tool results from earlier turns
   * are shortened first, oldest first, so a follow-up such as "continue" still knows what was asked
   * and what was tried; only if that is not enough are the oldest whole turns dropped.
   */
  trimHistory() {
    const size = () => this.historyChars();
    // With a known context size the limit is what the instructions, the tools and an answer leave free.
    const limit = this.contextChars() || this.maxHistoryChars;
    for (let i = 0; i < this.history.length - 1 && size() > limit; i++) {
      const m = this.history[i];
      if (m.role === 'tool' && typeof m.content === 'string' && m.content.length > OLD_RESULT_CHARS + 80) {
        m.content = `${m.content.slice(0, OLD_RESULT_CHARS)}\n[The rest of this result was removed to save space. Run the tool again if it is needed.]`;
      }
    }
    // Whole turns go next, oldest first, never the one being answered. A turn starts at the user's message, or at
    // the documents attached to it; the reminder to answer is not a turn.
    const startsTurn = (m, i) => m.role === 'user' && m.content !== NUDGE && (m.fromFiles || !(this.history[i - 1] && this.history[i - 1].fromFiles));
    while (size() > limit) {
      const nextUser = this.history.findIndex((m, i) => i > 0 && startsTurn(m, i));
      if (nextUser === -1) break;
      this.history.splice(0, nextUser);
    }
  }

  historyChars() {
    return this.history.reduce((n, m) => n + (hasImage(m) ? 3000 : (m.content || '').length) + JSON.stringify(m.tool_calls || '').length, 0);
  }

  /**
   * How many characters of conversation fit the model's context, or 0 when its size is not known.
   * The instructions and tools are measured from the first reply (about 5,000 tokens); 3,000 tokens stay free for
   * thinking and the answer; a token is counted as 2.8 characters, which is on the careful side for web pages.
   */
  contextChars() {
    const { contextTokens } = typeof this.settings === 'function' ? this.settings() : {};
    if (!(contextTokens > 0)) return 0;
    return Math.max(6000, Math.floor((contextTokens - (this.baseTokens || 5500) - 3000) * 2.8));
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
        this.history[i] = { role: 'user', content: own + (keepNewest ? IMAGE_GONE : NO_VISION) };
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
          messages: [{ role: 'system', content: this.systemPrompt() }, ...alternate(this.history.map(({ fromUser, fromFiles, fromPast, ...message }) => message))],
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
      // What the instructions and tools take by themselves: the whole prompt less the conversation (4 characters a token, so rather too much than too little).
      if (!this.baseTokens) this.baseTokens = Math.min(promptTokens, Math.max(2000, promptTokens - Math.ceil(this.historyChars() / 4)));
    }
    // 'length' means the model ran out of room in the middle of its reply: what came is not an answer.
    if (finish === 'length') throw new FriendlyError('The conversation has filled the model\'s context, so the answer was cut off. Start a new chat (Ctrl+N), or give the model more room with /context.', 'context');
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
      if (text.length > MAX_TOOL_OUTPUT) text = `${text.slice(0, MAX_TOOL_OUTPUT)}\n… [output truncated, ${text.length - MAX_TOOL_OUTPUT} more characters]`;
      this.emit('step', { ...step, state: result.isError ? 'error' : 'done', output: text });
      return text;
    } catch (err) {
      if (signal.aborted) throw err;
      this.emit('step', { ...step, state: 'error', output: err.message });
      return `ERROR: ${err.message}`;
    }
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
    const historyStart = this.history.length;
    let failed = false;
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
          content: [{ type: 'text', text: said }, ...images.map((image) => ({ type: 'image_url', image_url: { url: image.url } }))],
        });
      } else {
        this.history.push({ role: 'user', content: said });
      }
      this.trimHistory();
      // If the model stays silent even when asked again, the attached text is shown rather than "Done."
      this.lastOutput = documents.length ? { ok: true, text: documents.map((d) => d.text).join('\n\n') } : null;
      this.pendingImages = [];
      let usedTools = documents.length > 0; // an empty reply after reading attached documents is asked again, like after a tool
      let visionRetried = false;
      let nudged = false;

      for (let step = 0; step < maxSteps; step++) {
        this.emit('status', { text: step === 0 ? 'Thinking' : 'Working' });
        if (step > 0 && this.contextChars()) this.trimHistory(); // tool results gathered in this turn count too
        let reply;
        try {
          reply = await this.complete(signal);
        } catch (err) {
          // A model without vision rejects the request once it contains a picture. Take the
          // picture out, tell the model why, and let it explain that to the user.
          if (signal.aborted || visionRetried || err.code !== 'http' || !this.history.some(hasImage)) throw err;
          visionRetried = true;
          this.dropOldImages(false);
          reply = await this.complete(signal);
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
        this.history.length = historyStart;
        this.emit('answer', { text: 'Stopped.', done: true, muted: true });
      } else {
        this.history.length = historyStart;
        this.emit('error', { text: err instanceof FriendlyError ? err.message : `Something went wrong: ${err.message}`, code: err.code });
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

module.exports = { Agent, FriendlyError, stripThinking, explainHttp, explainNetwork, alternate };
