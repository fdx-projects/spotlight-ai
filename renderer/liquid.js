'use strict';
/* exported Liquid */
// Glass that bends what lies behind it. Each surface is drawn as a plate with a rounded edge: the screen behind is blurred,
// and towards the edge it is pulled inwards, softly, as a thick plate does. The numbers were measured from a picture of macOS
// (Spotlight over its dark wallpaper): the panel lets about three quarters of the light through and lifts black to a dark
// grey, the bar goes from nearly black at its top to clear at its bottom, and the hairline shows on the top and bottom edges
// and takes its colour from what stands outside the glass.
// One WebGL context draws all surfaces (a page may only have a few); backdrop.js copies the result into each canvas.
// Without WebGL 2, or when the graphics card drops the context, `Liquid.ready()` is false and backdrop.js only blurs;
// a context that was dropped (a driver restart, waking from sleep) or refused (too soon after start-up) is asked for again
// the next time the window opens (`renew`).

const Liquid = (() => {
  const VERTEX = `#version 300 es
in vec2 corner; out vec2 uv;
void main() { uv = corner; gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0); }`;

  // First the soft picture for the middle, small: a golden-angle disc of samples from the smaller copies of the screen.
  const SOFTEN = `#version 300 es
precision highp float;
uniform sampler2D screen; uniform vec4 area; uniform vec2 radius; uniform float level;
in vec2 uv; out vec4 color;
void main() {
  vec2 at = area.xy + uv * area.zw;
  vec3 sum = vec3(0.0); float all = 0.0;
  for (int i = 0; i < 40; i++) {
    float r = sqrt((float(i) + 0.5) / 40.0);
    float a = float(i) * 2.39996;
    float w = exp(-2.2 * r * r);
    sum += textureLod(screen, at + vec2(cos(a), sin(a)) * r * radius, level).rgb * w;
    all += w;
  }
  color = vec4(sum / all, 1.0);
}`;

  const GLASS = `#version 300 es
precision highp float;
uniform sampler2D screen, soft;
uniform vec4 area;      // the surface on the screen picture: x, y, width, height, 0 to 1
uniform vec2 size;      // of the surface, CSS px
uniform float radius, bezel, level;
uniform float bar;      // 1: the bar, dark at the top; 0: a panel or a window
uniform float deep;     // 0: a panel, 1: a window, which is read for longer and is darker
in vec2 uv; out vec4 color;

float outside(vec2 p) { vec2 q = abs(p) - size * 0.5 + radius; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius; }
float bright(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec2 place(vec2 p) { return area.xy + (p / size + 0.5) * area.zw; }

vec3 seen(vec2 p) { // the screen at a point of the surface (CSS px from its middle), a little soft
  vec2 s = vec2(4.4) / size * area.zw;
  vec2 at = place(p);
  vec3 sum = textureLod(screen, at, level).rgb * 1.5;
  for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854 + 0.3; sum += textureLod(screen, at + vec2(cos(a), sin(a)) * s * (i % 2 == 0 ? 1.0 : 1.9), level).rgb; }
  return sum / 9.5;
}

void main() {
  vec2 spot = vec2(uv.x, 1.0 - uv.y);
  float y = spot.y;
  vec2 p = (spot - 0.5) * size;
  float inside = max(-outside(p), 0.0);
  vec3 c = texture(soft, vec2(0.125) + spot * 0.75).rgb;
  vec3 line = vec3(0.0);
  float t = clamp(inside / bezel, 0.0, 1.0);
  if (t < 1.0) {
    vec2 e = vec2(0.5, 0.0);
    vec2 away = vec2(outside(p + e.xy) - outside(p - e.xy), outside(p + e.yx) - outside(p - e.yx));
    away /= max(length(away), 0.0001);
    float pull = pow(1.0 - t, 2.2) * bezel * 0.8;
    vec3 bent = vec3(seen(p - away * pull * 0.95).r, seen(p - away * pull).g, seen(p - away * pull * 1.05).b);
    c = mix(c, bent, 0.8 * (1.0 - smoothstep(0.0, 1.0, t)));
    // the hairline: light from above and below, and a reflection of what stands outside the glass
    float level_ = away.y * away.y;
    vec3 near = textureLod(screen, place(p + away * 38.0), level + 4.0).rgb;
    float thin = exp(-pow(inside / 1.0, 2.0));
    line = thin * (vec3(0.17) * (0.12 + 0.88 * level_) + near * (0.16 + 0.22 * level_));
    line += exp(-inside / 5.0) * (0.035 + 0.05 * near) * (0.2 + 0.8 * level_);
  }
  c = max(mix(vec3(bright(c)), c, 1.12), 0.0);

  // the dark: over black it lifts a little, so the glass can be seen there too
  float dark = mix(mix(0.26, 0.68, deep), mix(0.97, 0.36, pow(y, 1.25)), bar);
  vec3 shade = mix(vec3(mix(0.2, 0.05, deep)), vec3(0.02 + 0.13 * y * y), bar);
  c = mix(c, shade, dark);
  // White text has to stay readable over a white page: what is too bright is pressed down, where it is bright and only there
  float most = mix(0.26, 0.19, deep);
  float knee = most * 0.6;
  float is = bright(c);
  if (is > knee) c *= (knee + (most - knee) * (1.0 - exp(-(is - knee) / (most - knee)))) / is;
  c += (1.0 - c) * line;
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0; // no bands in the dark
  color = vec4(c, 1.0);
}`;

  // The spot where the mouse pointer was. What lies under it is known from the picture before, as long as the edge of the
  // spot still looks the same there; otherwise it is filled from its four sides, the nearer one counting more.
  const FILL = `#version 300 es
precision highp float;
uniform sampler2D spot, before; uniform vec2 texel; uniform vec4 region; uniform float known;
in vec2 uv; out vec4 color;
vec2 in_(vec2 at) { return clamp(at, texel * 0.5, 1.0 - texel * 0.5); }
vec3 now(vec2 at) { return texture(spot, in_(at)).rgb; }
vec3 then(vec2 at) { return textureLod(before, region.xy + in_(at) * region.zw, 0.0).rgb; }
vec3 side(vec2 at, vec2 along) { // further in, more of the side is taken together, so no letter is drawn out into a streak
  vec3 sum = vec3(0.0);
  for (int i = -3; i <= 3; i++) sum += now(at + along * float(i));
  return sum / 7.0;
}
void main() {
  float changed = 0.0;
  if (known > 0.5) for (int i = 0; i < 24; i++) {
    float a = (float(i) + 0.5) / 24.0;
    changed += dot(abs(now(vec2(0.0, a)) - then(vec2(0.0, a))) + abs(now(vec2(1.0, a)) - then(vec2(1.0, a)))
      + abs(now(vec2(a, 0.0)) - then(vec2(a, 0.0))) + abs(now(vec2(a, 1.0)) - then(vec2(a, 1.0))), vec3(1.0 / 288.0));
  }
  if (known > 0.5 && changed < 0.02) { color = vec4(then(uv), 1.0); return; }
  vec4 d = max(vec4(uv.x, 1.0 - uv.x, uv.y, 1.0 - uv.y), 0.004);
  vec4 w = 1.0 / (d * d);
  vec3 sum = side(vec2(0.0, uv.y), vec2(0.0, d.x * 0.16)) * w.x + side(vec2(1.0, uv.y), vec2(0.0, d.y * 0.16)) * w.y
    + side(vec2(uv.x, 0.0), vec2(d.z * 0.16, 0.0)) * w.z + side(vec2(uv.x, 1.0), vec2(d.w * 0.16, 0.0)) * w.w;
  color = vec4(sum / (w.x + w.y + w.z + w.w), 1.0);
}`;

  const SOFT = 28; // px, how far the blur in the middle reaches
  let gl = null;
  let lost = false;
  let soften = null;
  let glass = null;
  let fill = null;
  let spotTexture = null;
  let beforeTexture = null; // the picture before, already without the pointer
  let beforeSize = ''; // and its size, '' when there is none
  let shownSize = '';
  let screenTexture = null;
  let softTexture = null;
  let softTarget = null;
  let softSize = [0, 0];
  let shown = null; // which picture the texture holds
  let shownAt = -1;
  let shownHole = '';
  let picture = [1, 1];

  function program(fragment) {
    const p = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'corner');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'not linked');
    const at = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const { name } = gl.getActiveUniform(p, i); at[name] = gl.getUniformLocation(p, name); }
    return { p, at };
  }

  function texture(min) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  function ready() {
    if (gl) return !lost;
    if (lost) return false;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true });
      if (!gl) throw new Error('no WebGL 2');
      canvas.addEventListener('webglcontextlost', () => { lost = true; console.warn('glass unavailable, plain blur instead: the graphics context was lost'); });
      soften = program(SOFTEN);
      glass = program(GLASS);
      fill = program(FILL);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      screenTexture = texture(gl.LINEAR_MIPMAP_LINEAR);
      beforeTexture = texture(gl.LINEAR_MIPMAP_LINEAR);
      softTexture = texture(gl.LINEAR);
      spotTexture = texture(gl.LINEAR);
      softTarget = gl.createFramebuffer();
    } catch (err) {
      lost = true;
      console.warn('glass unavailable, plain blur instead:', err && err.message);
    }
    return !lost;
  }

  function renew() {
    if (!lost) return;
    gl = null;
    lost = false;
    shown = null;
    softSize = [0, 0];
    beforeSize = shownSize = '';
  }

  /**
   * Hand over the picture of the screen (a video or a canvas); one that is already there is not copied again.
   * @param {{x, y, w, h: number}|null} hole  where the mouse pointer is in it, in picture px: filled from around it
   */
  function load(source, hole = null) {
    const at = source.currentTime === undefined ? 0 : source.currentTime;
    const key = hole ? [hole.x, hole.y, hole.w, hole.h].map(Math.round).join() : '';
    if (source === shown && at === shownAt && key === shownHole) return;
    const size = [source.videoWidth || source.width, source.videoHeight || source.height].join();
    if (source !== shown || at !== shownAt) { // a new picture, not the same one with the pointer found elsewhere
      [screenTexture, beforeTexture] = [beforeTexture, screenTexture];
      beforeSize = shownSize;
    }
    shown = source;
    shownAt = at;
    shownHole = key;
    shownSize = size;
    picture = [source.videoWidth || source.width, source.videoHeight || source.height];
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, screenTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (hole) cover(hole);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  function cover(hole) {
    const x = Math.max(0, Math.round(hole.x));
    const y = Math.max(0, Math.round(hole.y));
    const w = Math.min(picture[0], Math.round(hole.x + hole.w)) - x;
    const h = Math.min(picture[1], Math.round(hole.y + hole.h)) - y;
    if (w < 3 || h < 3) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, softTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, screenTexture, 0);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, spotTexture);
    gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, x, y, w, h, 0); // a copy to read from: a picture cannot be read while it is drawn into
    gl.viewport(x, y, w, h);
    gl.useProgram(fill.p);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, beforeTexture);
    gl.uniform1i(fill.at.spot, 2);
    gl.uniform1i(fill.at.before, 3);
    gl.uniform4f(fill.at.region, x / picture[0], y / picture[1], w / picture[0], h / picture[1]);
    gl.uniform1f(fill.at.known, beforeSize === shownSize ? 1 : 0);
    gl.uniform2f(fill.at.texel, 1 / w, 1 / h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
  }

  /**
   * Draw one surface into its canvas.
   * @param {HTMLCanvasElement} canvas
   * @param {{x, y, w, h: number, screen: {width, height: number}, radius, deep: number, bar: boolean}} o  CSS px on the screen
   */
  function draw(canvas, o) {
    const pixel = window.devicePixelRatio || 1;
    const cw = Math.max(1, Math.round(o.w * pixel));
    const ch = Math.max(1, Math.round(o.h * pixel));
    const scale = picture[0] / o.screen.width; // picture px for one CSS px
    const area = [o.x / o.screen.width, o.y / o.screen.height, o.w / o.screen.width, o.h / o.screen.height];

    // the soft picture reaches a sixth further on every side, so that the blur at the edge knows what comes next
    const sw = Math.max(8, Math.ceil(o.w / 5));
    const sh = Math.max(8, Math.ceil(o.h / 5));
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, softTexture);
    if (softSize[0] !== sw || softSize[1] !== sh) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      softSize = [sw, sh];
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, screenTexture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, softTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, softTexture, 0);
    gl.viewport(0, 0, sw, sh);
    gl.useProgram(soften.p);
    gl.uniform1i(soften.at.screen, 0);
    gl.uniform4f(soften.at.area, area[0] - area[2] / 6, area[1] - area[3] / 6, area[2] * 4 / 3, area[3] * 4 / 3);
    gl.uniform2f(soften.at.radius, SOFT / o.screen.width, SOFT / o.screen.height);
    gl.uniform1f(soften.at.level, Math.max(0, Math.log2(SOFT * scale / 4)));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const all = gl.canvas;
    if (all.width < cw || all.height < ch) { all.width = Math.max(all.width, cw); all.height = Math.max(all.height, ch); }
    gl.viewport(0, all.height - ch, cw, ch); // its top left corner, as the 2D canvas counts
    const radius = Math.min(o.radius, o.w / 2, o.h / 2);
    const bezel = Math.min(Math.max(radius, 10), 26, o.h / 2);
    gl.useProgram(glass.p);
    const u = glass.at;
    gl.uniform1i(u.screen, 0);
    gl.uniform1i(u.soft, 1);
    gl.uniform4f(u.area, ...area);
    gl.uniform2f(u.size, o.w, o.h);
    gl.uniform1f(u.radius, radius);
    gl.uniform1f(u.bezel, bezel);
    gl.uniform1f(u.level, Math.max(0, Math.log2(scale * 1.5)));
    gl.uniform1f(u.deep, o.deep);
    gl.uniform1f(u.bar, o.bar ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    canvas.getContext('2d', { alpha: false }).drawImage(all, 0, 0, cw, ch, 0, 0, cw, ch);
  }

  /** The picture before is from long ago: it says nothing about what is under the pointer now. */
  function forget() { shownSize = beforeSize = ''; }

  return { ready, renew, load, draw, forget };
})();
