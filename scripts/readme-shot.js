// node scripts/readme-shot.js <page: index.html or notice.html> <step>...  -> README pictures from a test copy (DevTools port 9333).
// steps: js:<expr>  wait:<ms>  shot:<file>  px:<png> (corner colours)  grad:<pad x>,<pad y>|<css gradient> (background, padding, 2x scale)
const fs = require('fs');
(async () => {
  const [part, ...steps] = process.argv.slice(2);
  let page;
  for (let i = 0; i < 40 && !page; i++) { try { page = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((p) => p.url.includes(part)); } catch {} if (!page) await new Promise((r) => setTimeout(r, 500)); }
  if (!page) throw new Error('page not found: ' + part);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0, crop = null;
  const send = (method, params) => new Promise((resolve) => { const my = ++id; const on = (e) => { const m = JSON.parse(e.data); if (m.id === my) { ws.removeEventListener('message', on); resolve(m.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: my, method, params })); });
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return r.exceptionDetails ? 'EXCEPTION ' + JSON.stringify(r.exceptionDetails).slice(0, 300) : r.result.value; };
  for (const step of steps) {
    if (step.startsWith('js:')) console.log('JS', await evaluate(step.slice(3)));
    else if (step.startsWith('px:')) {
      const data = 'data:image/png;base64,' + fs.readFileSync(step.slice(3)).toString('base64');
      console.log('PX', await evaluate(`new Promise((res) => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); const at = (a, b) => { const d = x.getImageData(Math.round(a * (im.width - 1)), Math.round(b * (im.height - 1)), 1, 1).data; return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join(''); }; res(JSON.stringify({ size: [im.width, im.height], tl: at(0, 0), tr: at(1, 0), bl: at(0, 1), br: at(1, 1), tm: at(0.5, 0), ml: at(0, 0.5), mr: at(1, 0.5), bm: at(0.5, 1), q1: at(0.02, 0.25), q3: at(0.98, 0.75) })); }; im.src = ${JSON.stringify(data)}; })`));
    } else if (step.startsWith('grad:')) { // grad:<pad x>,<pad y>|<css gradient>
      const [pads, css] = step.slice(5).split('|');
      const [px, py] = pads.split(',').map(Number);
      await send('Emulation.clearDeviceMetricsOverride', {});
      const size = JSON.parse(await evaluate('JSON.stringify([window.innerWidth, document.body.scrollHeight > 40 ? Math.max(window.innerHeight, 0) : window.innerHeight])'));
      await send('Emulation.setDeviceMetricsOverride', { width: size[0] + 2 * px, height: size[1] + 2 * py, deviceScaleFactor: 2, mobile: false });
      console.log('GRAD', await evaluate(`(() => { const h = document.documentElement; h.style.setProperty('background', ${JSON.stringify(css)}, 'important'); document.body.style.setProperty('background', 'transparent', 'important'); h.style.setProperty('padding', '${py}px ${px}px', 'important'); h.style.setProperty('box-sizing', 'border-box', 'important'); h.style.setProperty('min-height', '100vh', 'important'); for (const k of document.querySelectorAll('.backdrop canvas')) k.style.visibility = 'hidden'; if (document.getElementById('cards')) { for (const k of [h, document.body, document.getElementById('cards')]) k.style.setProperty('overflow', 'visible', 'important'); } else h.style.setProperty('overflow', 'hidden', 'important'); return window.innerWidth + 'x' + window.innerHeight; })()`));
    } else if (step.startsWith('crop:')) { // crop:<x>,<y>,<w>,<h> in page pixels, for the shots after it; crop: alone clears it
      if (step === 'crop:') crop = null; else { const [x, y, width, height] = step.slice(5).split(',').map(Number); crop = { x, y, width, height, scale: 1 }; }
    } else if (step.startsWith('shot:')) { const r = await Promise.race([send('Page.captureScreenshot', crop ? { format: 'png', clip: crop } : { format: 'png' }), new Promise((res) => setTimeout(() => res(null), 8000))]); if (r && r.data) { fs.writeFileSync(step.slice(5), Buffer.from(r.data, 'base64')); console.log('SHOT', step.slice(5)); } else console.log('SHOT failed'); }
    else if (step.startsWith('wait:')) await new Promise((r) => setTimeout(r, Number(step.slice(5))));
  }
  ws.close();
})().catch((e) => { console.log('DRIVER ERROR', e.message); process.exit(1); });
