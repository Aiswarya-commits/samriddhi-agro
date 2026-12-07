/* ==========================================================================
   multiplane.js — the screen becomes a window into a real, layered 3D scene.
   Used only by the film hero on pages with  <section class="ab-film" data-multiplane="field|lab">
     field : Sustainability — soil and stones up close, wheat sprouts and grows
             row by row as you scroll, ripening gold, hills and sunrise behind.
     lab   : Quality — a warehouse aisle of stacked sacks; the lamps switch on
             one by one, you walk up to the inspection table and the samples
             get scanned.
   Every object sits at its own real depth, so when you move your head (camera
   button from look3d.js), tilt your phone or move the mouse, near things slide
   over far things exactly as they would through a real window.

   How it fits with the rest of the page (nothing else is changed):
     • about-film.js still runs the hero: pinning, scroll, text fades, the next
       section rising over it. This file only draws the picture.
     • look3d.js still owns the camera / tilt / mouse. It shares where you look
       from in window.__look3d; this file reads it.
     • If WebGL is not available the original film frame is shown instead.
   ========================================================================== */
import * as THREE from "/assets/js/vendor/three.module.min.js";


/* ---------------- small helpers ---------------- */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sm = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const lerp = (a, b, k) => a + (b - a) * k;
function rng(seed) {                         // the same random layout on every visit
  let s = seed >>> 0;
  return () => { s += 0x6d2b79f5; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function noise2(seed) {                      // smooth value noise for drawing textures and shapes
  const r = rng(seed), P = new Float32Array(512);
  for (let i = 0; i < 512; i++) P[i] = r();
  const h = (x, y) => P[((x * 73 + y * 151) & 511 + 512) % 512];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v);
  };
}
function fbm(n, x, y, oct) { let a = 0, s = 0.5, f = 1; for (let i = 0; i < oct; i++) { a += n(x * f, y * f) * s; f *= 2; s *= 0.5; } return a; }
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const col = (hex) => new THREE.Color(hex);

/* shared GLSL: noise + fog (custom shaders use the same haze as the built-in materials) */
const GLSL_NOISE = `
  float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
  float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y); }
  float fbm(vec2 p){ float a=0.0, s=0.5; for(int i=0;i<5;i++){ a+=vnoise(p)*s; p*=2.03; s*=0.5; } return a; }
`;
const GLSL_FOG = `
  uniform vec3 uFogCol; uniform float uFogDen;
  vec3 applyFog(vec3 c, float d){ float f = 1.0 - exp(-uFogDen*uFogDen*d*d); return mix(c, uFogCol, clamp(f,0.0,1.0)); }
`;

/* ==========================================================================
   The window: the screen is a fixed rectangle in the 3D world (width 2×aspect,
   height 2, at z = 0). Your eye sits in front of it. When your eye moves, the
   view through the rectangle is recomputed (an "off-axis" view), so the frame
   stays put and the world behind it shifts with true depth.
   ========================================================================== */
function start(sec) {
  // page films: the 3D picture goes into the pinned frame, above the old film.
  // home hero: it goes inside the film stage, so it keeps the hero's own camera push-in.
  const home = !sec.querySelector(".abf-pin") && sec.querySelector("#filmStage");
  const pin = home || sec.querySelector(".abf-pin"), stage = home ? null : sec.querySelector(".abf-stage");
  if (!pin) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const touch = !matchMedia("(hover: hover) and (pointer: fine)").matches;
  const small = matchMedia("(max-width: 760px)").matches;
  const lite = touch || small;                                   // phones and tablets get a lighter scene

  const kind = sec.dataset.multiplane, photo = kind === "photo";
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: !lite && !photo, powerPreference: "high-performance" });
  } catch (e) { sec.classList.remove("mp-wait"); return; }        // no WebGL: the original film frame stays
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, photo ? (lite ? 1 : 1.25) : lite ? 1.4 : 1.6));   // the film is 1280 px wide: drawing it sharper than this only costs speed
  const cv = renderer.domElement;
  cv.className = "mp-canvas"; cv.setAttribute("aria-hidden", "true");
  if (home) pin.appendChild(cv); else pin.insertBefore(cv, stage ? stage.nextSibling : pin.firstChild);   // above the film, below the shade and the words

  const css = document.createElement("style");
  css.textContent =
    ".mp-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;opacity:0;transition:opacity 1.4s ease}" +
    ".mp-on .mp-canvas{opacity:1}" +
    ".ab-film.mp-on .abf-stage{opacity:0;visibility:hidden;transition:opacity 1.4s ease 0.2s,visibility 0s linear 1.6s}" +
    "#top.mp-on #filmStage>canvas:not(.mp-canvas){visibility:hidden;transition:visibility 0s linear 1.6s}";   /* the old film is fully switched off once hidden */
  document.head.appendChild(css);

  const cam = new THREE.PerspectiveCamera();
  cam.matrixAutoUpdate = true;
  const S = photo ? photoScene(sec, lite, renderer) : kind === "lab" ? labScene(lite) : fieldScene(lite);
  renderer.setClearColor(S.clear);

  let W = 1, H = 1, aspect = 1;
  function size() {
    W = pin.clientWidth || innerWidth; H = pin.clientHeight || innerHeight; aspect = W / H;
    renderer.setSize(W, H, false);
    S.resize && S.resize(aspect);
  }
  size(); addEventListener("resize", size);

  /* where the eye is: comes from look3d.js (camera / tilt / mouse), eased here once more */
  const eye = { x: 0, y: 0, z: 0 };
  const D = 2.6;                                     // normal distance from your eye to the screen
  function place(t, dt) {
    const L = window.__look3d;
    let lx = 0, ly = 0, lz = 0, amp = 0, src = "";
    // the raw target (not look3d's eased one), so it is smoothed only once, here
    if (L) { lx = (L.tx != null ? L.tx : L.x) || 0; ly = (L.ty != null ? L.ty : L.y) || 0; lz = (L.tz != null ? L.tz : L.z) || 0; amp = L.amp || 0; src = L.src || ""; }
    // mouse: a gentle look; tilt: stronger; head tracking: the full window effect
    const R = S.range ? S.range(amp) : 0.26 + 0.9 * amp;
    const M = S.maxEye || 9;
    const VY = S.vy || 0.7;                            // how far up/down, compared with sideways
    let tx = clamp(-lx * R * (lite ? 0.8 : 1), -M, M), ty = clamp(ly * R * 0.62, -M * VY, M * VY);
    const tz = lz * (S.lean == null ? 1 : S.lean);
    if (S.maxEye) {                                    // corners reach no further than straight sideways moves, so edges stay clean
      const r = Math.hypot(tx / M, ty / (M * VY));
      if (r > 1) { tx /= r; ty /= r; }
    }
    // follow the head smoothly (the same feel at 30, 60 or 120 frames a second)
    const rate = src === "head" ? 11 : src === "tilt" ? 9 : 4.5;      // head: quick; mouse: gentle glide
    const kxy = dt ? 1 - Math.exp(-dt * rate) : 1, kz = dt ? 1 - Math.exp(-dt * rate * 0.5) : 1;
    eye.x += (tx - eye.x) * kxy; eye.y += (ty - eye.y) * kxy; eye.z += (tz - eye.z) * kz;
    const ex = eye.x, ey = S.eyeY + eye.y, ez = D * (1 - 0.32 * eye.z);
    cam.position.set(ex, ey, ez);
    cam.updateMatrixWorld();
    if (S.cover) S.cover(ex, ey, ez, aspect);            // photo mode: never let the film's edge come into view
    // the frustum that passes exactly through the screen rectangle, seen from the eye
    const n = 0.04, f = 400, k = n / ez;
    cam.projectionMatrix.makePerspective((-aspect - ex) * k, (aspect - ex) * k, (1 - ey) * k, (-1 - ey) * k, n, f);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  /* scroll progress, measured the same way about-film.js does */
  let prog = 0;
  function scrollProgress() {
    const r = sec.getBoundingClientRect();
    const span = Math.max(1, r.height - innerHeight);
    const p = clamp(-r.top / span, 0, 1);
    const riseAt = sec.hasAttribute("data-rise") ? (r.height - 2 * innerHeight) / span : 0.86;
    return sm(0, riseAt > 0.1 ? riseAt : 0.86, p);
  }

  let visible = true;
  if ("IntersectionObserver" in window) new IntersectionObserver((es) => { visible = es[0].isIntersecting; }).observe(sec);

  const clock = new THREE.Clock();
  const last = { x: 9, y: 9, z: 9, dirty: true };
  addEventListener("resize", () => { last.dirty = true; });
  let shown = false, t = 0;
  function tick() {
    requestAnimationFrame(tick);
    if (!visible || document.hidden) { clock.getDelta(); return; }
    const dt = Math.min(clock.getDelta(), 0.05);
    if (!reduced) t += dt;
    const target = scrollProgress();
    prog += (target - prog) * (reduced ? 1 : 0.1);
    if (Math.abs(target - prog) < 0.0005) prog = target;
    place(t, dt);
    const fresh = S.update(t, prog, dt);
    const moved = Math.abs(eye.x - last.x) + Math.abs(eye.y - last.y) + Math.abs(eye.z - last.z) > 2e-5;
    if (fresh === false && !moved && !last.dirty) return;              // nothing changed: skip drawing this frame
    last.x = eye.x; last.y = eye.y; last.z = eye.z; last.dirty = false;
    renderer.render(S.scene, cam);
    if (!shown) { shown = true; requestAnimationFrame(() => sec.classList.add("mp-on")); }
  }
  // compile shaders first so the first scroll is smooth
  try { place(0); S.update(0, scrollProgress(), 0); renderer.compile(S.scene, cam); } catch (e) {}
  requestAnimationFrame(tick);
}

/* ==========================================================================
   SCENE 1 — the field (Sustainability)
   Depth layers, near → far:
     soil clods + stones (0.2–4 m)  ·  sprouting wheat in rows (1.5–32 m)
     tree line (34 m)  ·  two hill ridges (60 m, 95 m)  ·  sunrise sky
   Scroll: soil → sprouts → tall green wheat → golden ears; the eye rises from
   just above the soil to standing height while the sun climbs.
   ========================================================================== */
function fieldScene(lite) {
  const scene = new THREE.Scene();
  const R = rng(7);
  const fogCol = col("#c9a173");
  scene.fog = new THREE.FogExp2(fogCol, 0.016);
  const world = new THREE.Group(); scene.add(world);           // everything that the eye moves through
  const G = 0;                                                  // ground height inside the world group
  const sunDir = new THREE.Vector3(0.42, 0.02, -1).normalize();

  /* ---- sky: a dome that is drawn from where you look, so it is right from every angle ---- */
  const skyU = {
    uSun: { value: sunDir.clone() }, uTop: { value: col("#3d6e86") }, uMid: { value: col("#d7a36e") },
    uHor: { value: col("#f3c48a") }, uGround: { value: fogCol.clone() }, uSunCol: { value: col("#ffd9a0") }, uTime: { value: 0 }
  };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: GLSL_NOISE + `
      uniform vec3 uSun,uTop,uMid,uHor,uGround,uSunCol; uniform float uTime; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir); float e = d.y;
        vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.16, e));
        c = mix(c, uTop, smoothstep(0.12, 0.6, e));
        c = mix(c, uGround, smoothstep(0.0, -0.04, e));
        float s = max(dot(d, normalize(uSun)), 0.0);
        c += uSunCol * (pow(s, 5.0)*0.45 + pow(s, 40.0)*0.8);
        c += vec3(1.0,0.96,0.86) * smoothstep(0.9990, 0.9996, s) * 3.0;          // the sun itself
        // long thin clouds lit from below
        vec2 q = d.xz / max(e + 0.08, 0.03);
        float cl = smoothstep(0.55, 0.85, fbm(q*vec2(0.35,1.6) + vec2(uTime*0.004, 0.0))) * smoothstep(0.02, 0.12, e) * (1.0 - smoothstep(0.35, 0.7, e));
        c = mix(c, mix(vec3(1.0,0.78,0.55), vec3(1.0,0.92,0.8), s), cl*0.55);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  scene.add(sky);                                               // not in the world group: the sky is infinitely far

  /* ---- hills and trees: flat cut-out layers at real distances (like painted stage flats) ---- */
  function ridgeTex(seed, rough, peaks, color, top) {
    const n = noise2(seed);
    return canvasTex(2048, 512, (g, w, h) => {
      const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, top); grd.addColorStop(1, color);
      g.fillStyle = grd; g.beginPath(); g.moveTo(0, h);
      for (let x = 0; x <= w; x += 4) {
        const u = x / w, y = h * (0.92 - 0.78 * (fbm(n, u * peaks, 0.5, 5) * (1 - rough) + Math.abs(n(u * peaks * 4, 3.1) - 0.5) * rough));
        g.lineTo(x, y);
      }
      g.lineTo(w, h); g.closePath(); g.fill();
    });
  }
  function treeTex(seed) {
    const r = rng(seed);
    return canvasTex(2048, 256, (g, w, h) => {
      for (let i = 0; i < 260; i++) {
        const x = r() * w, s = 10 + r() * 34, base = h - 6 - r() * 10;
        g.fillStyle = "#2a2a16"; g.fillRect(x - 1, base - s * 0.4, 2, s * 0.45);
        for (let k = 0; k < 4; k++) {
          const cx = x + (r() - 0.5) * s * 0.9, cy = base - s * 0.55 - r() * s * 0.9, rr = s * (0.35 + r() * 0.35);
          const gr = g.createRadialGradient(cx + rr * 0.3, cy - rr * 0.4, rr * 0.1, cx, cy, rr);
          gr.addColorStop(0, "#5e5a2c"); gr.addColorStop(1, "#2b3016");
          g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.fill();
        }
      }
      g.fillStyle = "#2b3016"; g.fillRect(0, h - 10, w, 10);
    });
  }
  function flat(tex, w, h, z, y, x = 0) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: true }));
    m.position.set(x, y + h / 2, z); world.add(m); return m;
  }
  flat(ridgeTex(11, 0.15, 3.2, "#8b7d78", "#a7958a"), 520, 30, -110, G - 3);
  flat(ridgeTex(23, 0.35, 5.5, "#5b5a41", "#7c7653"), 320, 13, -68, G - 2);
  flat(treeTex(31), 150, 4.2, -38, G - 0.6, 6);
  flat(treeTex(37), 110, 3.2, -30, G - 0.5, -24);

  /* ---- the ground: soil up close, crop canopy further out (fills in as the field grows) ---- */
  const groundU = {
    uGrow: { value: 0 }, uRipe: { value: 0 }, uSun: { value: sunDir }, uFogCol: { value: fogCol }, uFogDen: { value: 0.016 },
    uWorldZ: { value: 0 }
  };
  const gGeo = new THREE.PlaneGeometry(400, 260, 1, 1); gGeo.rotateX(-Math.PI / 2); gGeo.translate(0, G, -120);
  const ground = new THREE.Mesh(gGeo, new THREE.ShaderMaterial({
    uniforms: groundU,
    vertexShader: `varying vec3 vL; varying vec3 vW; void main(){ vL = position; vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: GLSL_NOISE + GLSL_FOG + `
      uniform float uGrow, uRipe; uniform vec3 uSun; varying vec3 vL; varying vec3 vW;
      void main(){
        vec2 q = vL.xz;
        float n = fbm(q*2.6), n2 = vnoise(q*22.0), n3 = vnoise(q*70.0);
        float furrow = 0.5 + 0.5*sin(q.x*6.2831/0.32 + n*1.5);                 // sowing rows
        vec3 soil = mix(vec3(0.030,0.020,0.013), vec3(0.115,0.080,0.052), clamp(n*0.75 + furrow*0.35, 0.0, 1.0));
        soil *= 0.75 + 0.45*n2 + 0.25*n3;
        float wet = smoothstep(0.62, 0.75, fbm(q*0.9 + 7.0));                   // a few damp darker patches
        soil = mix(soil, soil*0.55, wet);
        float far = smoothstep(2.5, 14.0, -vL.z);
        vec3 crop = mix(vec3(0.07,0.15,0.035), vec3(0.62,0.44,0.14), uRipe) * (0.65 + 0.6*fbm(q*vec2(1.6,0.8)));
        crop *= 0.85 + 0.3*furrow;
        vec3 c = mix(soil, crop, clamp(uGrow*1.25 - 0.1, 0.0, 1.0) * far);
        // low sun: everything warm; a soft glow towards the sun across the ground
        vec3 v = normalize(vW - cameraPosition);
        float s = pow(max(dot(normalize(vec3(v.x, 0.0, v.z)), normalize(vec3(uSun.x, 0.0, uSun.z))), 0.0), 8.0);
        c *= vec3(1.25, 1.0, 0.78) * (0.8 + 0.7*s);
        c = applyFog(c, length(vW - cameraPosition));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  world.add(ground);

  /* ---- the wheat: thousands of plants, each with stalk, two leaves and an ear with awns ---- */
  function plantGeometry() {
    const pos = [], aT = [], part = [], edge = [];
    function ribbon(pts, widths, kind, rotY) {                 // a flat strip along the given points
      const c = Math.cos(rotY), s = Math.sin(rotY);
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], wa = widths[i] / 2, wb = widths[i + 1] / 2;
        const quad = [[a[0] - wa, a[1], a[2], a[3], -1], [a[0] + wa, a[1], a[2], a[3], 1], [b[0] + wb, b[1], b[2], b[3], 1], [b[0] - wb, b[1], b[2], b[3], -1]];
        [0, 1, 2, 0, 2, 3].forEach((k) => {
          const q = quad[k];
          pos.push(q[0] * c - q[2] * s, q[1], q[0] * s + q[2] * c); aT.push(q[3]); part.push(kind); edge.push(q[4]);
        });
      }
    }
    const stalk = [], sw = [];
    for (let i = 0; i <= 6; i++) { const t = i / 6 * 0.8; stalk.push([0, t, 0, t]); sw.push(0.012 - t * 0.006); }
    [0, Math.PI / 2].forEach((r) => ribbon(stalk, sw, 0, r));
    [[0.4, 1], [2.4, -1]].forEach(([r, side]) => {           // two leaves curving out and down
      const L = [], lw = [];
      for (let i = 0; i <= 5; i++) { const u = i / 5; L.push([side * u * 0.2, 0.12 + u * 0.3 - u * u * 0.22, 0, 0.12 + u * 0.18]); lw.push(0.03 * Math.sin(Math.PI * (0.15 + u * 0.8))); }
      ribbon(L, lw, 1, r);
    });
    const ear = [], ew = [];
    for (let i = 0; i <= 18; i++) {                              // spikelets: the ear swells and pinches along its length
      const u = i / 18; ear.push([0, 0.76 + u * 0.24, 0, 0.76 + u * 0.24]);
      ew.push(0.044 * Math.pow(Math.sin(Math.PI * (0.06 + u * 0.86)), 0.6) * (i % 2 ? 1 : 0.62));
    }
    [0, Math.PI / 3, -Math.PI / 3].forEach((r) => ribbon(ear, ew, 2, r));
    for (let k = 0; k < 4; k++) {                              // awns: the fine whiskers on the ear
      const a = (k / 4) * Math.PI, ox = Math.cos(a) * 0.012, oz = Math.sin(a) * 0.012, A = [], aw = [];
      for (let i = 0; i <= 2; i++) { const u = i / 2; A.push([ox * (1 + u * 4), 0.86 + u * 0.24, oz * (1 + u * 4), 0.86 + u * 0.24]); aw.push(0.0035 * (1 - u * 0.7)); }
      ribbon(A, aw, 3, a);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aT", new THREE.Float32BufferAttribute(aT, 1));
    g.setAttribute("aPart", new THREE.Float32BufferAttribute(part, 1));
    g.setAttribute("aEdge", new THREE.Float32BufferAttribute(edge, 1));
    return g;
  }
  const geo = plantGeometry();
  const N = lite ? 5200 : 11000;
  const iA = new Float32Array(N * 4), iB = new Float32Array(N * 4);
  let n = 0;
  const put = (x, z, h, delay) => {
    if (n >= N) return;
    iA.set([x, z, h, R() * Math.PI * 2], n * 4);
    iB.set([R() * 6.28, delay, R(), (R() - 0.5) * 0.25], n * 4);
    n++;
  };
  // plants that frame the view up close (like the pillar in a real window), left and right
  for (let i = 0; i < (lite ? 26 : 44); i++) {
    const side = i % 2 ? 1 : -1, z = -0.7 - R() * 1.6;
    put(side * (1.9 + R() * 1.6) * (2.6 - z) / 2.6, z, 0.85 + R() * 0.35, R() * 0.12);
  }
  // the field: rows near, scattered far; more plants per metre close by so the screen fills evenly
  while (n < N) {
    const u = R(), z = -(1.4 * Math.pow(36 / 1.4, u));          // 1.4 m … 36 m, spread by distance
    const half = (2.4 + 2.2) * (2.6 - z) / 2.6 + 2;              // wide enough for any head position
    let x = (R() * 2 - 1) * half;
    if (z > -10) x = Math.round(x / 0.32) * 0.32 + (R() - 0.5) * 0.08;   // sown rows, matches the soil furrows
    const h = (0.62 + R() * 0.22) * (1 + Math.max(0, -z - 10) * 0.012);
    put(x, z, h, clamp(-z / 36 * 0.35 + R() * 0.18, 0, 0.5)); // near plants come up first, the growth rolls away from you
  }
  geo.setAttribute("iA", new THREE.InstancedBufferAttribute(iA, 4));
  geo.setAttribute("iB", new THREE.InstancedBufferAttribute(iB, 4));
  geo.instanceCount = n;

  const wheatU = {
    uGrow: { value: 0 }, uRipe: { value: 0 }, uTime: { value: 0 }, uWind: { value: 1 }, uSun: { value: sunDir },
    uFogCol: { value: fogCol }, uFogDen: { value: 0.016 }
  };
  const wheat = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: wheatU, side: THREE.DoubleSide,
    vertexShader: `
      attribute float aT; attribute float aPart; attribute float aEdge; attribute vec4 iA; attribute vec4 iB;
      uniform float uGrow, uRipe, uTime, uWind;
      varying float vT; varying float vPart; varying float vTone; varying vec3 vW; varying float vG; varying float vEdge;
      void main(){
        float g = clamp((uGrow - iB.y) / 0.62, 0.0, 1.0); g = g*g*(3.0-2.0*g);
        vG = g;
        vec3 p = position;
        float earS = smoothstep(0.45, 0.85, g);
        if (aPart > 1.5) {                                            // ear + awns appear late
          float base = 0.76;
          p.y = base + (p.y - base) * earS; p.x *= earS; p.z *= earS;
        }
        float leafBoost = aPart > 0.5 && aPart < 1.5 ? mix(2.2, 1.0, g) : 1.0;   // a sprout is mostly leaves
        p.xz *= leafBoost;
        float h = iA.z * mix(0.06, 1.0, g);
        float c = cos(iA.w), s = sin(iA.w);
        p.xz = vec2(p.x*c - p.z*s, p.x*s + p.z*c);
        // wind gusts roll across the field, heavy ripe ears nod
        float gust = sin(uTime*1.1 - iA.y*0.35 + iA.x*0.15) * 0.5 + 0.5;
        float sway = (sin(uTime*1.7 + iB.x) * 0.35 + gust * 0.65) * uWind * 0.16 * g;
        float bend = (iB.w + sway + uRipe*0.08*earS) * aT * aT;
        vec3 wp = vec3(iA.x + p.x*h + bend*h*0.8, p.y*h - bend*bend*h*0.5, iA.y + p.z*h + bend*h*0.25);
        vT = aT; vPart = aPart; vTone = iB.z; vEdge = aEdge;
        vec4 w = modelMatrix * vec4(wp, 1.0); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: GLSL_FOG + `
      uniform float uRipe; uniform vec3 uSun;
      varying float vT; varying float vPart; varying float vTone; varying vec3 vW; varying float vG; varying float vEdge;
      void main(){
        float ripe = clamp(uRipe * (0.85 + vTone*0.3), 0.0, 1.0);
        vec3 green = mix(vec3(0.035,0.10,0.015), vec3(0.08,0.18,0.03), vTone);
        vec3 gold  = mix(vec3(0.46,0.22,0.03), vec3(0.62,0.36,0.07), vTone);
        vec3 straw = mix(vec3(0.36,0.22,0.06), vec3(0.50,0.34,0.11), vTone);
        vec3 c = mix(green, straw, ripe * smoothstep(0.3, 0.9, vG));
        if (vPart > 0.5 && vPart < 1.5) c = mix(c, mix(green*0.85, vec3(0.55,0.42,0.18), ripe*0.8), 0.7);   // leaves dry later
        if (vPart > 1.5) c = mix(green*1.3, gold, ripe);                                              // the ear
        c *= 1.0 - 0.45*vEdge*vEdge;                                                                  // rounded: darker at the edges
        c *= 0.75 + 0.5*vTone;
        c *= mix(0.32, 1.0, smoothstep(0.0, 0.55, vT));                                               // shade near the soil
        vec3 v = normalize(vW - cameraPosition);
        float back = pow(max(dot(v, normalize(uSun)), 0.0), 3.0);                                     // sun shining through the plants
        c += vec3(0.9,0.55,0.18) * back * (0.25 + 0.75*vT) * (0.35 + ripe*0.45);
        c *= vec3(1.1, 1.0, 0.85);
        c = applyFog(c, length(vW - cameraPosition));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  wheat.frustumCulled = false;
  world.add(wheat);

  /* ---- soil clods and stones, the closest layer ---- */
  const lumpN = noise2(91);
  function lump(seed, detail, rough) {
    const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const d = 1 + (fbm(lumpN, v.x * 1.7 + seed, v.y * 1.7 + v.z * 1.3, 4) - 0.5) * rough;
      v.multiplyScalar(d); v.y = v.y * 0.78 + 0.12; p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals(); return g;
  }
  const soilMat = new THREE.MeshStandardMaterial({ color: col("#6b5038"), roughness: 1, metalness: 0 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: col("#9b8c78"), roughness: 0.8, metalness: 0 });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sV = new THREE.Vector3(), pV = new THREE.Vector3();
  const clodCount = lite ? 160 : 340;
  [0, 1, 2].forEach((k) => {
    const mesh = new THREE.InstancedMesh(lump(k * 3.1, 2, 0.9), soilMat, Math.ceil(clodCount / 3));
    for (let i = 0; i < mesh.count; i++) {
      const z = -0.15 - Math.pow(R(), 1.6) * 4, half = 2.4 * (2.6 - z) / 2.6 + 1;
      const s = (0.012 + Math.pow(R(), 3) * 0.07) * (1 + (-z) * 0.08);
      pV.set((R() * 2 - 1) * half, G - s * 0.15, z); e.set(R() * 0.6, R() * 6.3, R() * 0.6); q.setFromEuler(e); sV.set(s * (1 + R() * 0.5), s, s * (1 + R() * 0.5));
      mesh.setMatrixAt(i, m4.compose(pV, q, sV));
      mesh.setColorAt(i, new THREE.Color().setHSL(0.07 + R() * 0.03, 0.32, 0.2 + R() * 0.14));
    }
    world.add(mesh);
  });
  const shadowTex = canvasTex(64, 64, (g, w, h) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(0,0,0,.55)"); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(0, 0, w, h); });
  // a few real stones at different distances: the eye can look around each one
  [[-0.55, -0.55, 0.16], [0.95, -0.9, 0.2], [0.25, -1.6, 0.11], [-1.6, -2.4, 0.24], [1.9, -3.1, 0.18], [-0.4, -4.2, 0.14], [2.9, -1.4, 0.26]].forEach(([x, z, s], i) => {
    const st = new THREE.Mesh(lump(10 + i * 2.7, 3, 0.55), stoneMat);
    st.position.set(x, G - s * 0.12, z); st.rotation.set(R() * 0.4, R() * 6.3, R() * 0.4); st.scale.set(s * 1.25, s, s);
    world.add(st);
    const sh = new THREE.Mesh(new THREE.CircleGeometry(s * 1.7, 24), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, fog: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.set(x + s * 0.3, G + 0.002, z + s * 0.2); world.add(sh);
  });

  const sun = new THREE.DirectionalLight(col("#ffcf96"), 2.6); sun.position.copy(sunDir).multiplyScalar(20); scene.add(sun); scene.add(sun.target);
  const fill = new THREE.DirectionalLight(col("#ffe6c8"), 1.3); fill.position.set(-2, 3, 5); scene.add(fill);
  const hemi = new THREE.HemisphereLight(col("#ffd7a3"), col("#2a1a10"), 0.75); scene.add(hemi);

  /* ---- pollen and dust floating in the low sun ---- */
  const dust = dustPoints(lite ? 140 : 260, [-4, 4], [G + 0.02, G + 1.8], [-0.3, -12], col("#ffe2aa"), 0.022, 9);
  world.add(dust.points);

  function resize() {}
  function update(t, p, dt) {
    const grow = 0.1 + 0.9 * sm(0.02, 0.72, p), ripe = sm(0.5, 0.92, p);
    wheatU.uGrow.value = grow; wheatU.uRipe.value = ripe; wheatU.uTime.value = t;
    groundU.uGrow.value = grow; groundU.uRipe.value = ripe;
    // the sun climbs and warms; the eye rises from the soil to standing height and walks in a little
    const elev = lerp(0.015, 0.16, sm(0, 1, p));
    sunDir.set(0.42, elev, -1).normalize(); skyU.uSun.value.copy(sunDir); sun.position.copy(sunDir).multiplyScalar(20);
    skyU.uTime.value = t;
    world.position.y = -lerp(0.42, 1.42, sm(0.0, 0.85, p));
    world.position.z = lerp(0, 1.1, sm(0.05, 1, p));
    sun.intensity = lerp(2.2, 3.0, p);
    dust.update(t);
  }
  return { scene, update, resize, clear: fogCol, eyeY: 0.3 };
}

/* ==========================================================================
   SCENE 2 — the warehouse and lab (Quality & Compliance)
   Depth layers, near → far:
     spilled grain + torn sack (1 m) · steel column (1 m, right) · sack stacks on
     pallets both sides (1.5–26 m) · lamps and roof beams · inspection table with
     samples (7.5 m) · the open loading door and the yard in daylight (26 m)
   Scroll: lamps switch on one by one down the aisle, you walk up to the table,
   the scanner sweeps the samples and the moisture meter reads out.
   ========================================================================== */
function labScene(lite) {
  const scene = new THREE.Scene();
  const R = rng(19);
  const fogCol = col("#6f6a5f");
  scene.fog = new THREE.FogExp2(fogCol, 0.038);
  const world = new THREE.Group(); scene.add(world);
  const F = -1.3, CEIL = 2.7, END = -27;

  /* ---- textures drawn in code ---- */
  const nz = noise2(5);
  const concrete = canvasTex(1024, 1024, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = 120 + (fbm(nz, x / 90, y / 90, 5) - 0.5) * 70 + (Math.random() - 0.5) * 14, i = (y * w + x) * 4;
      img.data[i] = v * 0.98; img.data[i + 1] = v * 0.96; img.data[i + 2] = v * 0.9; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    g.globalAlpha = 0.25; g.strokeStyle = "#2e2c28"; g.lineWidth = 2;           // slab joints
    for (let k = 0; k <= 4; k++) { g.beginPath(); g.moveTo(0, k * h / 4); g.lineTo(w, k * h / 4); g.stroke(); }
    g.globalAlpha = 1;
  });
  concrete.wrapS = concrete.wrapT = THREE.RepeatWrapping; concrete.repeat.set(4, 14);
  const burlap = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = "#c8ab78"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 4) { g.fillStyle = `rgba(70,50,25,${0.12 + Math.random() * 0.12})`; g.fillRect(i, 0, 1.6, h); g.fillRect(0, i, w, 1.6); }
    for (let i = 0; i < 1600; i++) { g.fillStyle = `rgba(255,235,190,${Math.random() * 0.12})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.save(); g.translate(w / 2, h / 2); g.fillStyle = "rgba(30,90,40,.78)"; g.textAlign = "center";
    g.font = "700 46px Inter, Arial, sans-serif"; g.fillText("SAMRIDDHI", 0, -4);
    g.font = "600 24px Inter, Arial, sans-serif"; g.fillText("AGRO · 50 KG", 0, 30);
    g.strokeStyle = "rgba(30,90,40,.7)"; g.lineWidth = 4; g.strokeRect(-150, -60, 300, 110); g.restore();
  });
  const yard = canvasTex(512, 512, (g, w, h) => {                // what you see through the open door
    const s = g.createLinearGradient(0, 0, 0, h); s.addColorStop(0, "#fff6e3"); s.addColorStop(0.55, "#ffe9c4"); s.addColorStop(0.6, "#d9c7a2"); s.addColorStop(1, "#bfae8c");
    g.fillStyle = s; g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(120,110,90,.55)"; g.fillRect(w * 0.08, h * 0.36, w * 0.5, h * 0.22);   // a parked lorry, softly lit
    g.fillRect(w * 0.58, h * 0.42, w * 0.14, h * 0.16);
    g.fillStyle = "rgba(60,55,45,.6)"; [0.16, 0.44, 0.64].forEach((x) => { g.beginPath(); g.arc(w * x, h * 0.59, h * 0.035, 0, 6.3); g.fill(); });
  });

  /* ---- floor, walls, roof ---- */
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 34), new THREE.MeshStandardMaterial({ map: concrete, roughness: 0.62, metalness: 0.05, color: col("#c9c2b4") }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, F, -14); world.add(floor);
  const lane = new THREE.MeshBasicMaterial({ color: col("#c9a227"), fog: true });
  [-1.55, 1.55].forEach((x) => { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 30), lane); l.rotation.x = -Math.PI / 2; l.position.set(x, F + 0.003, -13); world.add(l); });
  const wallMat = new THREE.MeshStandardMaterial({ color: col("#4a4d45"), roughness: 0.9 });
  [-4.2, 4.2].forEach((x) => { const w = new THREE.Mesh(new THREE.PlaneGeometry(34, 4.2), wallMat); w.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2; w.position.set(x, F + 2.1, -14); world.add(w); });
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(9, 34), new THREE.MeshStandardMaterial({ color: col("#2f312d"), roughness: 1 }));
  roof.rotation.x = Math.PI / 2; roof.position.set(0, CEIL, -14); world.add(roof);
  const steel = new THREE.MeshStandardMaterial({ color: col("#5d6460"), roughness: 0.5, metalness: 0.6 });
  for (let z = -1; z > END; z -= 2.4) {                         // roof beams across the aisle
    const b = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.16, 0.12), steel); b.position.set(0, CEIL - 0.1, z); world.add(b);
  }
  const truss = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 30), steel); truss.position.set(0, CEIL - 0.22, -13); world.add(truss);

  /* back wall with the bright loading door */
  const back = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.2), wallMat); back.position.set(0, F + 2.1, END); world.add(back);
  const door = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.7), new THREE.MeshBasicMaterial({ map: yard, fog: false, toneMapped: false, color: col("#ffffff") }));
  door.position.set(-0.3, F + 1.35, END + 0.01); world.add(door);
  const glowTex = canvasTex(128, 128, (g, w, h) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.35, "rgba(255,255,255,.35)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, w, h); });
  const doorGlow = new THREE.Mesh(new THREE.PlaneGeometry(9, 7), new THREE.MeshBasicMaterial({ map: glowTex, color: col("#ffd9a0"), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  doorGlow.position.set(-0.3, F + 1.4, END + 0.6); world.add(doorGlow);
  // daylight from the door spilling along the polished floor towards you
  const streak = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 22), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, color: col("#c9a874"),
    map: canvasTex(64, 512, (g, w, h) => { const l = g.createLinearGradient(0, 0, 0, h); l.addColorStop(0, "rgba(255,255,255,.55)"); l.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = l; g.fillRect(0, 0, w, h); const s = g.createLinearGradient(0, 0, w, 0); s.addColorStop(0, "rgba(0,0,0,1)"); s.addColorStop(0.5, "rgba(0,0,0,0)"); s.addColorStop(1, "rgba(0,0,0,1)"); g.globalCompositeOperation = "destination-out"; g.fillStyle = s; g.fillRect(0, 0, w, h); }) }));
  streak.rotation.x = -Math.PI / 2; streak.position.set(-0.3, F + 0.004, END + 11); world.add(streak);

  /* ---- jute sacks stacked on pallets, both sides of the aisle ---- */
  function sackGeometry() {
    const g = new THREE.BoxGeometry(1, 1, 1, 7, 3, 5), p = g.attributes.position, v = new THREE.Vector3(), s = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); s.copy(v).normalize().multiplyScalar(0.62);
      v.lerp(s, 0.5); v.y *= 1 - 0.25 * (v.x * v.x * 3);          // pillow shape, sagging at the ends
      p.setXYZ(i, v.x * 0.62, v.y * 0.26, v.z * 0.42);
    }
    g.computeVertexNormals(); return g;
  }
  const sackMat = new THREE.MeshStandardMaterial({ map: burlap, roughness: 0.95, color: col("#ffffff") });
  const sackGeo = sackGeometry();
  const bags = [];
  const palletGeo = new THREE.BoxGeometry(1.3, 0.13, 1.3), palletMat = new THREE.MeshStandardMaterial({ color: col("#6b5236"), roughness: 0.9 });
  [-1, 1].forEach((side) => {
    for (let k = 0; k < 14; k++) {
      const z0 = -1.6 - k * 1.78, x0 = side * 2.55;
      if (k === 6 && side > 0) continue;                           // a gap in the stacks: more depth to look into
      const pal = new THREE.Mesh(palletGeo, palletMat); pal.position.set(x0, F + 0.065, z0); world.add(pal);
      const layers = 4 + Math.floor(R() * 5);
      for (let L = 0; L < layers; L++) {
        const alt = L % 2, y = F + 0.13 + 0.115 + L * 0.21;
        const nx = alt ? 2 : 3, nz = alt ? 3 : 2;
        for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
          if (L === layers - 1 && R() < 0.3) continue;
          const x = x0 + (a - (nx - 1) / 2) * (alt ? 0.62 : 0.42), z = z0 + (b - (nz - 1) / 2) * (alt ? 0.42 : 0.62);
          bags.push([x + (R() - 0.5) * 0.03, y, z + (R() - 0.5) * 0.03, alt ? 0 : Math.PI / 2 + (R() - 0.5) * 0.08]);
        }
      }
    }
  });
  bags.push([-0.95, F + 0.11, -1.75, 0.5]);                       // a loose sack on the floor near you
  const sacks = new THREE.InstancedMesh(sackGeo, sackMat, bags.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), pV = new THREE.Vector3();
  bags.forEach((b, i) => {
    e.set((R() - 0.5) * 0.05, b[3], (R() - 0.5) * 0.05); q.setFromEuler(e); pV.set(b[0], b[1], b[2]);
    sacks.setMatrixAt(i, m4.compose(pV, q, one));
    const k = 0.92 + R() * 0.3; sacks.setColorAt(i, new THREE.Color(k, k * (0.95 + R() * 0.06), k * (0.86 + R() * 0.1)));
  });
  world.add(sacks);

  /* steel columns with yellow safety bands — the nearest one is right beside you */
  const bandMat = new THREE.MeshStandardMaterial({ color: col("#d2a72a"), roughness: 0.6 });
  [[1.75, -0.9], [-1.75, -6.5], [1.75, -6.5], [-1.75, -12.4], [1.75, -12.4], [-1.75, -18.3], [1.75, -18.3], [-1.75, -24]].forEach(([x, z]) => {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.2, CEIL - F, 0.2), steel); c.position.set(x, (CEIL + F) / 2, z); world.add(c);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.5, 0.22), bandMat); b.position.set(x, F + 0.25, z); world.add(b);
  });

  /* ---- lamps down the aisle: they switch on one after another as you scroll ---- */
  const lamps = [];
  const shadeMat = new THREE.MeshStandardMaterial({ color: col("#2f3a33"), roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide });
  const beamTexMat = (c) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uOn: { value: 0 }, uCol: { value: c } },
    vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 w = modelMatrix*vec4(position,1.0); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float uOn; uniform vec3 uCol; varying float vY; varying vec3 vN; varying vec3 vV;
      void main(){ float edge = pow(abs(dot(vN, vV)), 1.5); gl_FragColor = vec4(uCol * edge * vY * vY * 0.16 * uOn, 1.0); }`
  });
  const LAMPS = [-2.2, -5.2, -7.6, -10.6, -14.2, -18, -22];
  LAMPS.forEach((z, i) => {
    const g = new THREE.Group(); g.position.set(i === 2 ? 0.55 : 0, CEIL - 0.75, z);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.6), steel); cord.position.y = 0.42; g.add(cord);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.26, 0.2, 28, 1, true), shadeMat); g.add(shade);
    const bulbMat = new THREE.MeshBasicMaterial({ color: col("#fff1d2"), toneMapped: false });
    const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.22, 28), bulbMat); bulb.rotation.x = Math.PI / 2; bulb.position.y = -0.09; g.add(bulb);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), new THREE.MeshBasicMaterial({ map: glowTex, color: col("#ffcf8a"), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    glow.position.y = -0.12; g.add(glow);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 1.1, CEIL - 0.75 - F, 32, 1, true), beamTexMat(col("#ffd7a0")));
    beam.position.y = -(CEIL - 0.75 - F) / 2 - 0.1; g.add(beam);
    world.add(g);
    lamps.push({ bulbMat, glow, beam, at: 0.04 + i * 0.055, on: 0 });
  });
  const lights = [-2.2, -7.6, -14.2].map((z, i) => { const l = new THREE.PointLight(col("#ffd29a"), 0, 0, 1.6); l.position.set(i === 1 ? 0.55 : 0, CEIL - 1, z); world.add(l); return l; });
  const doorLight = new THREE.DirectionalLight(col("#ffe1b0"), 1.4); doorLight.position.set(-0.3, 1.2, END - 4); doorLight.target.position.set(0, -1, 0); world.add(doorLight); world.add(doorLight.target);
  const hemi = new THREE.HemisphereLight(col("#cfc3ab"), col("#3a342a"), 0.35); scene.add(hemi);

  /* ---- the inspection table and the samples on it ---- */
  const TZ = -7.6, TX = 0.45;
  const table = new THREE.Group(); table.position.set(TX, F, TZ); table.scale.setScalar(1.2); world.add(table);
  const tableTop = new THREE.Group(); tableTop.position.y = 0.86; table.add(tableTop);
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.05, 0.8), new THREE.MeshStandardMaterial({ color: col("#c7cdc9"), roughness: 0.3, metalness: 0.7 })); tableTop.add(top);
  [[-0.7, -0.35], [0.7, -0.35], [-0.7, 0.35], [0.7, 0.35]].forEach(([x, z]) => { const l = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.86, 0.04), steel); l.position.set(x, -0.45, z); tableTop.add(l); });
  const kernelTex = (base, seed, dark) => canvasTex(256, 256, (g, w, h) => {
    const r = rng(seed); g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) { const x = r() * w, y = r() * h, a = r() * 3.14; g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = r() < 0.5 ? dark : "rgba(255,240,200,.35)"; g.beginPath(); g.ellipse(0, 0, 5, 2.6, 0, 0, 6.3); g.fill(); g.restore(); }
  });
  const samples = [["#c99a4c", "rgba(110,70,20,.5)"], ["#dcc79a", "rgba(140,110,60,.45)"], ["#b13b1f", "rgba(70,15,10,.5)"], ["#f1ede4", "rgba(190,185,175,.6)"]];
  const trayMat = new THREE.MeshStandardMaterial({ color: col("#e3e6e3"), roughness: 0.25, metalness: 0.8, side: THREE.DoubleSide });
  samples.forEach(([c, d], i) => {
    const x = -0.52 + i * 0.32;
    const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.12, 0.04, 32, 1, true), trayMat); tray.position.set(x, 0.045, 0.06); tableTop.add(tray);
    const heap = new THREE.Mesh(new THREE.ConeGeometry(0.115, i === 3 ? 0.11 : 0.075, 32, 1), new THREE.MeshStandardMaterial({ map: kernelTex(c, 40 + i, d), roughness: i === 3 ? 1 : 0.8 }));
    heap.position.set(x, 0.065 + (i === 3 ? 0.03 : 0.02), 0.06); if (i === 3) heap.scale.set(1.1, 1, 1.1); tableTop.add(heap);
  });
  // moisture meter with a live read-out
  const screenCanvas = document.createElement("canvas"); screenCanvas.width = 256; screenCanvas.height = 128;
  const screenTex = new THREE.CanvasTexture(screenCanvas); screenTex.colorSpace = THREE.SRGBColorSpace;
  const meter = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.13), new THREE.MeshStandardMaterial({ color: col("#20262a"), roughness: 0.5 }));
  meter.position.set(0.55, 0.055, -0.2); meter.rotation.y = -0.4; tableTop.add(meter);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.075), new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
  screen.rotation.x = -Math.PI / 2 + 0.25; screen.position.set(0, 0.032, 0); meter.add(screen);
  let lastRead = "";
  function drawScreen(v, ok) {
    const s = ok ? "OK" : v.toFixed(1) + "%"; if (s === lastRead) return; lastRead = s;
    const g = screenCanvas.getContext("2d"); g.fillStyle = "#0b1a12"; g.fillRect(0, 0, 256, 128);
    g.fillStyle = ok ? "#a9d57a" : "#7dffb0"; g.font = "700 58px 'IBM Plex Mono', monospace"; g.textAlign = "center";
    g.fillText(ok ? "12.4% ✓" : v.toFixed(1) + "%", 128, 82); g.font = "500 18px monospace"; g.fillStyle = "#5fa67a"; g.fillText("MOISTURE", 128, 112);
    screenTex.needsUpdate = true;
  }
  drawScreen(0, false);
  // clipboard with the spec sheet
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.008, 0.3), new THREE.MeshStandardMaterial({ roughness: 0.9,
    map: canvasTex(128, 176, (g, w, h) => { g.fillStyle = "#f4f1e8"; g.fillRect(0, 0, w, h); g.fillStyle = "#5a4a2a"; g.fillRect(0, 0, w, 16); g.fillStyle = "rgba(40,40,40,.45)"; for (let y = 30; y < h - 10; y += 12) g.fillRect(10, y, w * (0.5 + Math.random() * 0.4), 3); g.strokeStyle = "#3d7a1f"; g.lineWidth = 3; for (let y = 30; y < 110; y += 24) { g.beginPath(); g.moveTo(w - 26, y); g.lineTo(w - 20, y + 5); g.lineTo(w - 10, y - 6); g.stroke(); } }) }));
  sheet.position.set(-0.55, 0.03, -0.22); sheet.rotation.y = 0.25; tableTop.add(sheet);
  // the scanner bar that sweeps over the samples, with its green light sheet
  const scanner = new THREE.Group(); tableTop.add(scanner);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.04, 0.06), new THREE.MeshStandardMaterial({ color: col("#1e2a24"), metalness: 0.5, roughness: 0.4 })); bar.position.y = 0.42; scanner.add(bar);
  const laserMat = new THREE.MeshBasicMaterial({ color: col("#5cff9d"), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    map: canvasTex(16, 128, (g, w, h) => { const l = g.createLinearGradient(0, 0, 0, h); l.addColorStop(0, "rgba(255,255,255,.9)"); l.addColorStop(1, "rgba(255,255,255,.15)"); g.fillStyle = l; g.fillRect(0, 0, w, h); }) });
  const laser = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.38), laserMat); laser.position.y = 0.22; scanner.add(laser);
  const lineMat = new THREE.MeshBasicMaterial({ color: col("#7dffb0"), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const line = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 0.012), lineMat); line.rotation.x = -Math.PI / 2; line.position.y = 0.1; scanner.add(line);
  const railMat = new THREE.MeshStandardMaterial({ color: col("#39423d"), metalness: 0.6, roughness: 0.4 });
  [-0.72, 0.72].forEach((x) => { const r = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.44, 0.03), railMat); r.position.set(x, 0.22, 0.06); tableTop.add(r); });
  const tableLight = new THREE.PointLight(col("#7dffb0"), 0, 1.6, 2); tableLight.position.set(0, 0.25, 0.06); tableTop.add(tableLight);

  /* ---- spilled grain right in front of you: the very nearest layer ---- */
  const kGeo = new THREE.IcosahedronGeometry(1, 1);
  const kernels = new THREE.InstancedMesh(kGeo, new THREE.MeshStandardMaterial({ color: col("#c79649"), roughness: 0.55 }), lite ? 260 : 520);
  for (let i = 0; i < kernels.count; i++) {
    const a = R() * 6.28, r = Math.pow(R(), 0.7) * 0.45, x = -0.95 + 0.35 + Math.cos(a) * r * 1.3, z = -1.6 + 0.25 + Math.sin(a) * r * 0.7;
    const hgt = Math.max(0, 0.06 * (1 - r / 0.45)) * R();
    e.set(R() * 3, R() * 3, R() * 3); q.setFromEuler(e); pV.set(x, F + 0.006 + hgt, z);
    kernels.setMatrixAt(i, m4.compose(pV, q, new THREE.Vector3(0.012, 0.007, 0.008)));
    kernels.setColorAt(i, new THREE.Color().setHSL(0.1 + R() * 0.02, 0.55, 0.38 + R() * 0.15));
  }
  world.add(kernels);

  /* ---- dust drifting through the light ---- */
  const dust = dustPoints(lite ? 300 : 700, [-1.6, 1.6], [F, CEIL - 0.4], [-0.6, -25], col("#ffe6bf"), 0.035, 23);
  world.add(dust.points);

  function update(t, p, dt) {
    // lamps on, one after another, with a quick fluorescent flicker
    let lit = 0;
    lamps.forEach((L, i) => {
      const k = sm(L.at, L.at + 0.03, p);
      const flick = k > 0 && k < 1 ? (Math.sin(t * 90 + i * 7) > 0.2 ? 1 : 0.25) : 1;
      L.on = k * flick; lit += k;
      L.bulbMat.color.setRGB(0.25 + 1.6 * L.on, 0.22 + 1.45 * L.on, 0.18 + 1.15 * L.on);
      L.glow.material.opacity = 0.9 * L.on; L.beam.material.uniforms.uOn.value = L.on;
    });
    lights[0].intensity = 3.2 * lamps[0].on; lights[1].intensity = 3.6 * lamps[2].on; lights[2].intensity = 3.2 * lamps[4].on;
    hemi.intensity = 0.25 + 0.35 * (lit / lamps.length);
    // walk up the aisle towards the table
    world.position.z = lerp(0, 5.3, sm(0.02, 0.9, p));
    world.position.y = -lerp(0, 0.18, sm(0.3, 0.9, p));
    // the scan: sweeps over the samples, the read-out counts, then confirms
    const sc = sm(0.42, 0.5, p) * (1 - sm(0.93, 1, p));
    const sweep = Math.sin(t * 1.6) * 0.5 + 0.5;
    scanner.position.z = lerp(-0.22, 0.32, sweep);
    laserMat.opacity = 0.35 * sc; lineMat.opacity = 0.95 * sc; tableLight.intensity = 0.6 * sc;
    const read = sm(0.48, 0.78, p);
    drawScreen(lerp(0, 12.4, read), read >= 0.999);
    dust.update(t);
  }
  return { scene, update, clear: fogCol, eyeY: 0.06 };
}

/* ==========================================================================
   PHOTO MODE — your own film, given real depth.   data-multiplane="photo"
   Every frame of the film (data-frames) has a matching depth map (data-depth):
   a grey picture where white = near and black = far, made by an AI depth model.
   The frame is drawn on a fine 3D mesh pushed back by its depth map, so the
   real footage itself has depth: near stalks slide over the field, the field
   slides over the hills. Scrolling plays the film exactly as before.
     data-depth="/sustaindepth/sustain-depth-"   depth frames (.jpg, same numbers)
     data-depth-range="0.9"                      how deep the scene feels (0.4 – 1.5)
   ========================================================================== */
function photoScene(sec, lite, renderer) {
  const scene = new THREE.Scene();
  const base = sec.dataset.frames, dBase = sec.dataset.depth, ext = sec.dataset.ext || ".jpg", pad = +(sec.dataset.pad || 3);
  const END = +(sec.dataset.mpEnd || 240), step = lite ? 2 : 1;
  const strength = clamp(+(sec.dataset.depthRange || 1), 0.3, 1.6);
  // data-layers="5": split the depth into a few separate planes (like a real multiplane camera), for films
  // that are mostly a smooth slope (fields, aerial shots). Not set = smooth depth, as on Sustainability.
  const layers = clamp(+(sec.dataset.layers || 0), 0, 12);
  const url = (b, i) => b + String(i + 1).padStart(pad, "0") + ext;
  const D = 2.6, OVER = 1.1;                            // how much bigger than the screen the film is drawn
  const EXT = 1.6;                                      // the 3D surface reaches far past the screen, so its edge can never come into view

  const flat = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); flat.needsUpdate = true;
  const colorTex = new THREE.Texture(); colorTex.colorSpace = THREE.SRGBColorSpace; colorTex.minFilter = THREE.LinearFilter; colorTex.generateMipmaps = false; colorTex.wrapS = colorTex.wrapT = THREE.MirroredRepeatWrapping;
  const depthTex = new THREE.Texture(); depthTex.minFilter = THREE.LinearFilter; depthTex.generateMipmaps = false; depthTex.wrapS = depthTex.wrapT = THREE.MirroredRepeatWrapping;
  const U = {
    uColor: { value: colorTex }, uDepth: { value: flat }, uHasColor: { value: 0 },
    uCrop: { value: new THREE.Vector4(0, 0, 1, 1) }, uSpan: { value: EXT / OVER }, uTexel: { value: new THREE.Vector2(1 / 640, 1 / 360) },
    uEye0: { value: new THREE.Vector3(0, 0, D) }, uNearZ: { value: 0.6 * strength }, uFarZ: { value: 4.8 * strength }, uD: { value: D },
    uLayers: { value: layers }
  };
  const segX = lite ? 160 : 256, segY = lite ? 90 : 144;   // enough detail for the soft depth, light enough for any laptop
  let mesh = null;
  const mat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: `
      uniform sampler2D uDepth; uniform vec4 uCrop; uniform float uSpan; uniform vec2 uTexel; uniform vec3 uEye0; uniform float uNearZ, uFarZ, uD, uLayers;
      varying vec2 vUv;
      float dep(vec2 p){ return texture2D(uDepth, p).r; }
      void main(){
        vec2 q = 0.5 + (uv - 0.5) * uSpan;                 // 0..1 = the film; outside it continues as a mirror image
        vec2 st = uCrop.xy + q * uCrop.zw; vUv = st;
        // near things are grown by a hair, so any stretching falls on the background behind them
        vec2 o = uTexel * 1.5, b = uTexel * 4.0;
        float dl = max(max(dep(st), max(dep(st + vec2(o.x, 0.0)), dep(st - vec2(o.x, 0.0)))), max(dep(st + vec2(0.0, o.y)), dep(st - vec2(0.0, o.y))));
        // and the depth is softened, so thin things (awns, hairs) bend gently instead of tearing
        float bl = (dep(st + vec2(b.x, b.y)) + dep(st + vec2(-b.x, b.y)) + dep(st + vec2(b.x, -b.y)) + dep(st - b)
                  + dep(st + vec2(2.0 * b.x, 0.0)) + dep(st - vec2(2.0 * b.x, 0.0)) + dep(st + vec2(0.0, 2.0 * b.y)) + dep(st - vec2(0.0, 2.0 * b.y))) / 8.0;
        float d = mix(bl, dl, 0.45);
        if (uLayers > 0.5) {                               // terraces: flat planes joined by short soft steps
          float x = d * uLayers, f = fract(x);
          d = (floor(x) + smoothstep(0.3, 0.7, f)) / uLayers;
        }
        float inv = mix(1.0 / (uD + uFarZ), 1.0 / (uD + uNearZ), d);
        float L = 1.0 / inv;                                 // how far this pixel is from the eye
        vec3 ray = position - uEye0;                         // from the normal eye through this point of the screen
        vec3 w = uEye0 + ray * (L / uD);                     // pushed back along that ray: looks unchanged from the normal eye
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D uColor; uniform float uHasColor; varying vec2 vUv;
      void main(){
        vec4 c = texture2D(uColor, vUv);
        gl_FragColor = vec4(mix(vec3(0.04, 0.1, 0.06), c.rgb, uHasColor), 1.0);
        #include <colorspace_fragment>
      }`
  });

  let aspect = 16 / 9, imgAspect = 16 / 9;
  function build() {
    if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); }
    const w = 2 * aspect * EXT, h = 2 * EXT;
    mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h, segX, segY), mat);
    mesh.frustumCulled = false; scene.add(mesh);
    // cover-fit the film into the (slightly enlarged) screen, like the original canvas did
    const a = aspect;
    if (a > imgAspect) { const k = imgAspect / a; U.uCrop.value.set(0, (1 - k) / 2, 1, k); }
    else { const k = a / imgAspect; U.uCrop.value.set((1 - k) / 2, 0, k, 1); }
  }
  function resize(a) { aspect = a; build(); }

  /* loading: coarse frames first so it plays straight away, then fill in (same order as about-film.js) */
  const imgs = [], deps = [];
  function load(i) {
    if (imgs[i]) return;
    const a = new Image(), b = new Image(); a.decoding = b.decoding = "async";
    const ok = (im) => () => { const f = () => { im.done = true; need = true; }; im.decode ? im.decode().then(f, f) : f(); };
    a.onload = ok(a); b.onload = ok(b); b.onerror = () => { b.failed = true; };
    a.src = url(base, i); if (dBase) b.src = url(dBase, i); else b.failed = true;
    imgs[i] = a; deps[i] = b;
  }
  const order = [];
  for (let s = 16; s >= step; s /= 2) { for (let i = 0; i < END; i += s) if (!order.includes(i) && i % step === 0) order.push(i); if (s === 1) break; }
  if (!order.includes(END - 1)) order.push(END - 1);
  load(0); let k = 0;
  (function batch() { order.slice(k, k + 24).forEach(load); k += 24; if (k < order.length) setTimeout(batch, 40); })();

  let shown = -1, need = true, cur = 0;
  function nearest(i) {
    for (let d = 0; d < END; d++) {
      const a = i - d, b = i + d;
      if (imgs[a] && imgs[a].done && (deps[a].done || deps[a].failed)) return a;
      if (imgs[b] && imgs[b].done && (deps[b].done || deps[b].failed)) return b;
    }
    return -1;
  }
  function update(t, p) {
    const ext = sec.__mpFrame;                         // home hero: hero-film.js says which frame it shows (it times the film itself)
    const tgt = ext != null ? Math.min(ext, END - 1) : p * (END - 1);
    if (ext != null) cur = tgt; else { cur += (tgt - cur) * 0.35; if (Math.abs(tgt - cur) < 0.02) cur = tgt; }
    const idx = nearest(Math.round(cur / step) * step);
    if (idx < 0 || (idx === shown && !need)) return false;           // same picture as before
    need = false; shown = idx;
    colorTex.image = imgs[idx]; colorTex.needsUpdate = true; U.uHasColor.value = 1;
    if (imgs[idx].naturalWidth) { const ia = imgs[idx].naturalWidth / imgs[idx].naturalHeight; if (Math.abs(ia - imgAspect) > 0.01) { imgAspect = ia; build(); } }
    if (deps[idx].done) {
      depthTex.image = deps[idx]; depthTex.needsUpdate = true; U.uDepth.value = depthTex;
      U.uTexel.value.set(1 / deps[idx].naturalWidth, 1 / deps[idx].naturalHeight);
    } else U.uDepth.value = flat;
    return true;
  }
  /* When the head moves far, the farthest part of the film slides the most. Zoom in exactly enough
     (and only then) that the film's edge never comes into view, like a camera easing in. */
  function cover(ex, ey, ez, aspect) {
    if (!mesh) return;
    const L = U.uFarZ.value, grow = (D + L) / D, s = (ez + L) / ez;
    const nx = Math.max(Math.abs(ex + (aspect - ex) * s), Math.abs(ex - (aspect + ex) * s)) / (aspect * OVER * grow);
    const ny = Math.max(Math.abs(ey + (1 - ey) * s), Math.abs(ey - (1 + ey) * s)) / (OVER * grow);
    const z = Math.max(1, Math.max(nx, ny) * 1.01);
    mesh.scale.set(z, z, 1);
  }
  build();
  return {
    scene, update, resize, cover, vy: 0.5, clear: col("#0b1a10"), eyeY: 0,
    range: (amp) => 0.24 + 0.33 * amp,                  // how far you can look around: mouse 0.24 (was 0.12), camera 0.57 (was 0.38)
    maxEye: 0.5, lean: 0.2, follow: 5.5
  };
}

/* ---------------- floating dust / pollen (shared by both scenes) ---------------- */
function dustPoints(count, xr, yr, zr, color, size, seed) {
  const R = rng(seed), pos = new Float32Array(count * 3), ph = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = lerp(xr[0], xr[1], R()) * (1 + (-lerp(zr[0], zr[1], R())) * 0.12);
    pos[i * 3 + 1] = lerp(yr[0], yr[1], R()); pos[i * 3 + 2] = lerp(zr[0], zr[1], Math.pow(R(), 1.4)); ph[i] = R() * 100;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aPh", new THREE.BufferAttribute(ph, 1));
  const u = { uTime: { value: 0 }, uCol: { value: color }, uSize: { value: size * (window.devicePixelRatio || 1) * 900 } };
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float aPh; uniform float uTime, uSize; varying float vA;
      void main(){ vec3 p = position; p.x += sin(uTime*0.23 + aPh)*0.18; p.y += sin(uTime*0.17 + aPh*1.7)*0.12; p.z += cos(uTime*0.19 + aPh)*0.1;
        vec4 mv = modelViewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv;
        gl_PointSize = uSize * (0.5 + 0.5*fract(aPh)) / -mv.z; vA = (0.35 + 0.65*(0.5+0.5*sin(uTime*0.8 + aPh*3.0))) * smoothstep(24.0, 4.0, -mv.z); }`,
    fragmentShader: `uniform vec3 uCol; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(uCol * a * vA * 0.9, 1.0); }`
  }));
  points.frustumCulled = false;
  return { points, update: (t) => { u.uTime.value = t; } };
}

/* ---------------- go ---------------- */
const sec = document.querySelector("[data-multiplane]");   // a page film (.ab-film) or the home hero (#top)
if (sec) start(sec);
