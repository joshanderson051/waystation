// ============================================================
// PORT SOLACE v2 — engine/post.js (Engineer E)
// Post layer (DESIGN2.md 3.7): bloom on the emissive + traffic group
// only (never on plates or text), a vignette, full-screen flashes.
// The pixi-filters namespace is resolved at runtime (PIXI.filters, then
// window.filters, then PIXI itself); without AdvancedBloomFilter the
// engine runs with no bloom. Tier 1 lowers bloom quality, tier 0 drops it.
// Bloom pulses only through the content under it, never by animating
// the filter.
// Classic script: exports the global `EnginePost`.
// ============================================================
'use strict';

const EnginePost = (() => {
  const U = EngineUtil, ST = EngineStage;

  const S = { F: null, bloom: null, vignette: null, flashG: null, flashes: [], tier: -1, grade: null };

  // The grade: the last thing done to the picture, one pass over the whole stage (as in Build the Ages' worlds). A
  // midtone lift and an S-curve for depth; vibrance, which adds colour to the weakly coloured more than to the strong,
  // leaves greys grey and holds back on skin and warm metal; a little blue in the deep shadows. Every step keeps a
  // value inside 0..1. WebGL only, off at tier 0 and with ?grade=off; without it the stage is drawn as before.
  const GRADE = (() => {
    try { if (/[?&]grade=off(&|$)/.test(location.search)) return null; } catch (e) { /* no address */ }
    return { lift: 0.14, contrast: 0.32, vibrance: 0.5, protect: 0.65, cool: 0.03 };
  })();
  const GRADE_VERT = `in vec2 aPosition; out vec2 vTextureCoord;
uniform vec4 uInputSize; uniform vec4 uOutputFrame; uniform vec4 uOutputTexture;
void main(void) {
  vec2 p = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  p.x = p.x * (2.0 / uOutputTexture.x) - 1.0;
  p.y = p.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  gl_Position = vec4(p, 0.0, 1.0);
  vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
}`;
  const GRADE_FRAG = `in vec2 vTextureCoord; out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec4 uTone;   // lift, contrast, vibrance, protect
uniform vec4 uTint;   // cool, -, -, -
void main(void) {
  vec4 px = texture(uTexture, vTextureCoord);
  vec3 c = px.a > 0.0 ? clamp(px.rgb / px.a, 0.0, 1.0) : vec3(0.0);
  c += uTone.x * c * (1.0 - c);
  c = mix(c, c * c * (3.0 - 2.0 * c), uTone.y);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float sat = (mx - mn) / max(mx, 0.001);
  float hue = (c.g - c.b) / max(c.r - c.b, 0.001);
  float warm = (c.r >= c.g && c.g >= c.b) ? smoothstep(0.1, 0.35, hue) * (1.0 - smoothstep(0.8, 1.0, hue)) : 0.0;
  float k = uTone.z * (1.0 - sat) * smoothstep(0.03, 0.15, sat) * (1.0 - uTone.w * warm);
  c = mix(vec3(l), c, 1.0 + k);
  c += uTint.x * (1.0 - smoothstep(0.0, 0.4, l)) * l * 2.5 * vec3(-0.6, 0.0, 1.0);
  finalColor = vec4(clamp(c, 0.0, 1.0) * px.a, px.a);
}`;
  function makeGrade() {
    const G = GRADE;
    if (!G || typeof PIXI === 'undefined' || !PIXI.Filter || !PIXI.GlProgram) return null;
    try {
      if (PIXI.RendererType && ST.app.renderer.type !== PIXI.RendererType.WEBGL) return null;
      return new PIXI.Filter({
        glProgram: PIXI.GlProgram.from({ vertex: GRADE_VERT, fragment: GRADE_FRAG, name: 'grade' }),
        resources: { gradeUniforms: {
          uTone: { value: new Float32Array([G.lift, G.contrast, G.vibrance, G.protect]), type: 'vec4<f32>' },
          uTint: { value: new Float32Array([G.cool, 0, 0, 0]), type: 'vec4<f32>' } } },
        resolution: 'inherit', antialias: 'inherit', padding: 0,
      });
    } catch (e) { ST.reportError('grade', e); return null; }
  }
  function applyGrade(t) {
    const stage = ST.app && ST.app.stage; if (!stage || !GRADE) return;
    const want = t > 0;
    if (want && !S.grade) S.grade = makeGrade();
    if (want && S.grade) { stage.filterArea = ST.app.screen; stage.filters = [S.grade]; }   // the screen itself: no bounds to measure each frame
    else if (stage.filters && stage.filters.length) stage.filters = null;
  }

  // Resolve the filter namespace wherever the build attached it.
  function filtersNS() {
    if (S.F !== null) return S.F;
    let F = null;
    try {
      if (typeof PIXI !== 'undefined' && PIXI.filters && PIXI.filters.AdvancedBloomFilter) F = PIXI.filters;
      else if (typeof window !== 'undefined' && window.filters && window.filters.AdvancedBloomFilter) F = window.filters;
      else if (typeof PIXI !== 'undefined' && PIXI.AdvancedBloomFilter) F = PIXI;
    } catch (e) { F = null; }
    S.F = F || false;
    return S.F;
  }

  function makeBloom(quality) {
    const F = filtersNS();
    if (!F) return null;
    try {
      const f = new F.AdvancedBloomFilter({ threshold: 0.42, bloomScale: 1.1, brightness: 1.0, blur: 6, quality });
      f.padding = 32;
      return f;
    } catch (e) { ST.reportError('bloom', e); return null; }
  }

  function applyTier(t) {
    if (t === S.tier) return;
    S.tier = t;
    const group = ST.layers.bloomGroup;
    applyGrade(t);
    if (t === 0 || !filtersNS()) { group.filters = null; S.bloom = null; return; }
    S.bloom = makeBloom(t === 1 ? 2 : 4);
    group.filters = S.bloom ? [S.bloom] : null;
  }

  function buildVignette() {
    const tex = ST.bake('post|vignette', 512, 512, g => {
      const gr = g.createRadialGradient(256, 256, 256 * 0.5, 256, 256, 256 * 1.02);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.6, 'rgba(0,0,0,.1)'); gr.addColorStop(1, 'rgba(0,0,0,.28)');   // lighter since the grade: the corners stay dark, not dim
      g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
    }).texture;
    const sp = new PIXI.Sprite(tex); sp.eventMode = 'none';
    S.vignette = sp;
    ST.layers.post.addChild(sp);
    S.flashG = new PIXI.Graphics(); S.flashG.eventMode = 'none'; S.flashG.visible = false;
    ST.layers.post.addChild(S.flashG);
    onResize();
  }
  function onResize() {
    if (!S.vignette) return;
    // stretch the square gradient over the viewport (corners reach the full 38%)
    S.vignette.width = ST.w * 1.15; S.vignette.height = ST.h * 1.15;
    S.vignette.position.set(-ST.w * 0.075, -ST.h * 0.075);
  }

  // Full-screen flash quad: colour at `alpha` fading out over `ms`.
  function flash(color, alpha, ms) {
    if (ST.reduced && alpha > 0.3) alpha = 0.3;
    S.flashes.push({ color: U.int(color || '#FFFFFF'), alpha: U.clamp(alpha == null ? 0.2 : alpha, 0, 1), t0: ST.time, life: (ms > 0 ? ms : 240) / 1000 });
  }

  function update() {
    if (ST.tier !== S.tier) applyTier(ST.tier);
    const g = S.flashG; if (!g) return;
    g.clear();
    let any = false;
    for (let i = S.flashes.length - 1; i >= 0; i--) {
      const f = S.flashes[i], k = (ST.time - f.t0) / f.life;
      if (k >= 1) { S.flashes.splice(i, 1); continue; }
      any = true;
      g.rect(0, 0, ST.w, ST.h).fill({ color: f.color, alpha: f.alpha * (1 - k) * (1 - k) });
    }
    g.visible = any;
  }

  function init() {
    buildVignette();
    ST.onResize(onResize);
    applyTier(ST.tier);
  }

  return {
    init, update, flash,
    get bloomActive() { return !!S.bloom; },
  };
})();
