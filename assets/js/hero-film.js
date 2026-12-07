/* ==========================================================================
   Samriddhi — home hero "film"
   1. hero-wheat video plays ONLY with the scroll (+ 3D camera push-in)
   2. Company Introduction over the grain
   3. smoke transition → plant scene, text lights up word by word, hotspots
   4. smoke transition → rocks scene with the six commodities
   Self-contained: touches only #top (the hero section).
   ========================================================================== */
(function () {
  "use strict";
  /* ---- SETTINGS (share of the hero's scroll, 0 → 1) ---- */
  var INTRO_PLAY = 1.2;       // seconds the wheat video plays by itself on load
  var FPS = 24;               // frame rate of hero-wheat.mp4
  var VIDEO_END = 0.25;       // wheat video finished at this point
  var MAX_ZOOM = 1.35;        // camera push-in on the wheat video
  var T = {
    introIn: [0.23, 0.28], introOut: [0.34, 0.38],
    plantIn: [0.37, 0.42], storyIn: [0.44, 0.48], storyWords: [0.46, 0.6], storyOut: [0.62, 0.66],
    rocksIn: [0.64, 0.69], rangeIn: [0.69, 0.73], rangeSteps: [0.73, 0.97]
  };
  var SMOKE_PEAKS = [0.395, 0.665];  // the smoke transition is strongest at these points
  /* --------------------------------------------------------- */

  var hero = document.getElementById("top");
  var vid = document.getElementById("filmVideo");
  if (!hero || !vid) return;

  /* ---- ONE-FILM MODE (data-single on #top): one video carries the whole hero ----
     field → farmer throws the grain → grain flies at you   : Company Introduction
     the warehouse from outside                              : How we work
     inside the warehouse                                    : From India's fields to your specification
     KEYS = [scroll share, video second] — the video follows these points, so each text gets time to read. */
  var SINGLE = hero.hasAttribute("data-single");
  var KEYS = [[0, 0], [0.18, 3.4], [0.34, 4.12], [0.355, 4.25], [0.56, 5.9], [0.64, 6.7], [1, 9.95]];
  if (SINGLE) {
    INTRO_PLAY = 0; MAX_ZOOM = 1.06;   // start on frame 1: the sharpest frame (the drone shot blurs once it moves)
    T = {
      introIn: [0.18, 0.23], introOut: [0.31, 0.34],
      plantIn: [2, 2.1], storyIn: [0.38, 0.42], storyWords: [0.4, 0.52], storyOut: [0.54, 0.57],
      rocksIn: [2, 2.1], rangeIn: [0.64, 0.68], rangeSteps: [0.68, 0.97]
    };
    SMOKE_PEAKS = [];
  }
  function timeAt(p) {
    for (var i = 1; i < KEYS.length; i++) if (p <= KEYS[i][0]) {
      var a = KEYS[i - 1], b = KEYS[i], k = (p - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * k;
    }
    return KEYS[KEYS.length - 1][1];
  }
  var $ = function (id) { return document.getElementById(id); };
  var stage = $("filmStage"), shade = $("filmShade"), copy = $("filmCopy"), tags = $("filmTags"), intro = $("filmIntro");
  var plant = $("scenePlant"), rocks = $("sceneRocks"), mist = $("filmMist"), smoke = $("filmSmoke");
  var story = $("filmStory"), range = $("filmRange");
  var reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var small = matchMedia("(max-width: 760px)").matches || (navigator.connection && navigator.connection.saveData);

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function sm(r, t) { var x = clamp((t - r[0]) / (r[1] - r[0]), 0, 1); return x * x * (3 - 2 * x); }
  function show(el, o, extra) {
    if (!el) return;
    var v = o.toFixed(3);
    if (el.__o !== v) { el.__o = v; el.style.opacity = v; el.style.visibility = o < 0.005 ? "hidden" : "visible"; }
    if (extra !== undefined && el.__t !== extra) { el.__t = extra; el.style.transform = extra; }
  }


  /* Smooth on the live site: the video starts streaming at once, and in the background the whole file
     is downloaded; when it arrives the player switches to that in-memory copy (same frame), so
     scrubbing never waits for the network again. */
  function memoryCopy(v, url) {
    if (!window.fetch || !window.URL || !URL.createObjectURL) return;
    fetch(url).then(function (r) { return r.ok ? r.blob() : null; }).then(function (b) {
      if (!b) return;
      var t = v.currentTime || 0, u = URL.createObjectURL(b);
      v.addEventListener("loadedmetadata", function once() { v.removeEventListener("loadedmetadata", once); try { v.currentTime = t; } catch (e) {} });
      v.src = u; v.load();
    }).catch(function () {});
  }

  /* ---------- 1. wheat video ---------- */
  var dur = 0, shownFrame = -1, wantFrame = 0, introDone = false, readyCalled = false, visible = true;
  function ready() { if (!readyCalled) { readyCalled = true; window.samriddhiReady && window.samriddhiReady(); } }
  /* FRAME MODE (data-frames on #top): the hero is drawn from still pictures instead of the video,
     exactly like the other pages' films — every scroll step shows instantly, no video seeking.
     e.g. data-frames="/heroframes/hero-frame-" data-ext=".jpg" data-fps="24" data-end="240" */
  var FR = hero.dataset.frames ? { base: hero.dataset.frames, ext: hero.dataset.ext || ".jpg", n: +(hero.dataset.end || 0),
            fps: +(hero.dataset.fps || FPS), imgs: [], shown: null, cv: null, ctx: null } : null;
  if (FR && FR.n) {
    var cv = document.createElement("canvas");
    cv.setAttribute("aria-hidden", "true");
    cv.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;background:center/cover no-repeat";
    cv.style.backgroundImage = "url(" + (vid.getAttribute("poster") || (FR.base + "001" + FR.ext)) + ")";
    vid.parentNode.replaceChild(cv, vid);
    FR.cv = cv; FR.ctx = cv.getContext("2d");
    dur = FR.n / FR.fps; introDone = true;
    var url = function (i) { return FR.base + String(i + 1).padStart(3, "0") + FR.ext; };
    /* first frame first, then the rest coarse-to-fine, so any scroll position has a picture early */
    var order = [0], i, k;
    for (k = 16; k >= 1; k /= 2) { for (i = 0; i < FR.n; i += k) if (order.indexOf(i) < 0) order.push(i); if (k === 1) break; }
    var at = 0;
    (function batch() {
      order.slice(at, at + 24).forEach(function (j) {
        var im = new Image(); im.decoding = "async";
        im.onload = function () {
          var ok = function () { im.done = true; FR.shown = null; if (j === 0) ready(); };
          if (im.decode) im.decode().then(ok, ok); else ok();
        };
        im.src = url(j); FR.imgs[j] = im;
      });
      at += 24; if (at < order.length) setTimeout(batch, 25);
    })();
    setTimeout(ready, 2500);
  } else {
  vid.muted = true; vid.playsInline = true;
  vid.src = (small && vid.dataset.srcMobile) || vid.dataset.src;
  var heroUrl = vid.src;
  addEventListener("load", function () { setTimeout(function () { memoryCopy(vid, heroUrl); }, 300); });
  vid.addEventListener("loadedmetadata", function () { dur = vid.duration || 0; });
  vid.addEventListener("loadeddata", ready);
  vid.addEventListener("error", ready);
  setTimeout(ready, 2500);
  vid.load();
  var pr = vid.play();
  function stopIntro() { if (introDone) return; introDone = true; if (!vid.paused) vid.pause(); shownFrame = Math.round(vid.currentTime * FPS); smoothF = shownFrame; }
  if (pr && pr.then) pr.then(function () {
    if (reduced || progress() > 0.005) return stopIntro();
    (function watch() { if (introDone) return; if (vid.currentTime >= INTRO_PLAY || progress() > 0.005) stopIntro(); else requestAnimationFrame(watch); })();
  }).catch(stopIntro); else stopIntro();

  }

  /* seek by whole frames only, and only when the wanted frame changes → no idle shaking */
  var smoothF = 0;
  function driveVideo(v) {
    if (!introDone || !dur) return;
    var last = Math.floor((dur - 0.06) * FPS), first = Math.round(INTRO_PLAY * FPS);
    wantFrame = SINGLE ? clamp(Math.round(timeAt(v) * FPS), first, last) : Math.round(first + v * (last - first));
    smoothF += (wantFrame - smoothF) * (reduced ? 1 : 0.2);
    if (Math.abs(wantFrame - smoothF) < 0.5) smoothF = wantFrame;
    var f = Math.round(smoothF);
    if (FR && FR.cv) { drawHero(Math.round(f * FR.fps / FPS)); return; }
    if (f !== shownFrame && !vid.seeking) { shownFrame = f; vid.currentTime = (f + 0.5) / FPS; }
  }
  /* draw the wanted picture (or the nearest one already loaded), cover-fit, only when it changes */
  function drawHero(n) {
    hero.__mpFrame = n;                                   // read by multiplane.js (the 3D window), if the page has it
    if (hero.classList.contains("mp-on")) return;         // the 3D window is drawing the film: the flat canvas can rest
    var cv = FR.cv, d = Math.min(window.devicePixelRatio || 1, 1.6);
    var w = Math.round(cv.clientWidth * d), h = Math.round(cv.clientHeight * d);
    if (!w || !h) return;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; FR.shown = null; }
    n = clamp(n, 0, FR.n - 1);
    var im = null;
    for (var k = 0; k < FR.n && !im; k++) { var a = FR.imgs[n - k], b = FR.imgs[n + k]; im = (a && a.done && a) || (b && b.done && b) || null; }
    if (!im || im === FR.shown) return; FR.shown = im;
    var sc = Math.max(w / im.naturalWidth, h / im.naturalHeight), iw = im.naturalWidth * sc, ih = im.naturalHeight * sc;
    FR.ctx.drawImage(im, (w - iw) / 2, (h - ih) / 2, iw, ih);
  }

  /* ---------- scene videos: load after the hero is up, play only while seen ---------- */
  var loops = [];
  [plant, rocks, smoke].forEach(function (box) {
    var v = box && box.querySelector("video");
    if (!v) return;
    if (small && v.dataset.posterMobile) v.poster = v.dataset.posterMobile;
    loops.push({ box: box, v: v, loaded: false });
  });
  function loadLoops() {
    loops.forEach(function (l) {
      if (l.loaded) return; l.loaded = true;
      l.v.preload = "auto"; l.v.src = (small && l.v.dataset.srcMobile) || l.v.dataset.src; l.v.load();
    });
  }
  if (!SINGLE) setTimeout(loadLoops, 3500);
  function playIf(l, on) {
    if (on) { if (!l.loaded) loadLoops(); if (l.v.paused) { var q = l.v.play(); if (q && q.catch) q.catch(function () {}); } }
    else if (!l.v.paused) l.v.pause();
  }

  /* ---------- story text lights up word by word ---------- */
  var words = [];
  var st = story && story.querySelector(".story-text");
  if (st) {
    st.innerHTML = st.textContent.trim().split(/\s+/).map(function (w) { return '<span class="wd">' + w + "</span>"; }).join(" ");
    words = Array.prototype.slice.call(st.querySelectorAll(".wd"));
  }

  /* ---------- commodity list + card ---------- */
  var items = range ? Array.prototype.slice.call(range.querySelectorAll(".range-list a")) : [];
  var rImg = $("rangeImg"), rMedia = $("rangeMedia"), rFb = $("rangeFb"), current = -1, hoverIdx = -1;
  /* 3D product cut-outs (background-removed PNGs in /images/). On hover the current one
     turns away in 3D and the next one turns in. If a PNG is missing, the old photo card is used. */
  var R3D = { cereals: "wheat3d.png", oilseeds: "oilseeds3d.png", pulses: "pulses3d.png", cotton: "cotton3d.png", spices: "spices3d.png", flour: "flour3d.png" };
  var r3dBad = {}, r3d = null;
  (function () {
    var card = rMedia && rMedia.closest(".range-card"); if (!card) return;
    var stage = document.createElement("div"); stage.className = "r3d"; stage.setAttribute("aria-hidden", "true");
    stage.innerHTML = '<div class="r3d-float"><img class="r3d-face" alt=""></div><span class="r3d-shadow"></span>';
    card.appendChild(stage);
    r3d = { card: card, stage: stage, face: stage.querySelector(".r3d-face"), shown: "", want: "", busy: false };
    Object.keys(R3D).forEach(function (s) { var im = new Image(); im.onerror = function () { r3dBad[s] = true; }; im.src = "/images/" + R3D[s]; });
    /* the cut-out leans toward the mouse */
    card.addEventListener("pointermove", function (e) {
      var b = card.getBoundingClientRect();
      stage.style.setProperty("--mx", ((e.clientX - b.left) / b.width - .5).toFixed(3));
      stage.style.setProperty("--my", ((e.clientY - b.top) / b.height - .5).toFixed(3));
    });
    card.addEventListener("pointerleave", function () { stage.style.setProperty("--mx", 0); stage.style.setProperty("--my", 0); });
  })();
  /* one image that turns like a coin: spins to edge-on, swaps to the next product, spins back to face you */
  function turn3d(slug, name) {
    r3d.card.classList.add("is3d");
    rImg.alt = name; rFb.textContent = name; r3d.face.alt = name;
    r3d.want = slug;
    if (!r3d.shown) { r3d.shown = slug; r3d.face.src = "/images/" + R3D[slug]; return; }
    if (!r3d.busy) turnNext();
  }
  function turnNext() {
    var target = r3d.want, face = r3d.face;
    if (target === r3d.shown) { r3d.busy = false; return; }
    r3d.busy = true;
    var next = new Image(); next.src = "/images/" + R3D[target];
    var ready = next.decode ? next.decode().catch(function () {}) : Promise.resolve();
    var away = face.animate([{ transform: "rotateY(0deg) scale(1)" }, { transform: "rotateY(90deg) scale(.9)" }],
      { duration: 280, easing: "cubic-bezier(.55,0,1,.45)", fill: "forwards" });
    Promise.all([away.finished, ready]).then(function () {
      if (!next.naturalWidth) { r3dBad[target] = true; r3d.busy = false; current = -1; setItem(items.findIndex(function (a) { return a.dataset.slug === target; })); return; }
      face.src = next.src; r3d.shown = target;
      var back = face.animate([{ transform: "rotateY(-90deg) scale(.9)" }, { transform: "rotateY(0deg) scale(1)" }],
        { duration: 520, easing: "cubic-bezier(0,.55,.25,1)", fill: "forwards" });
      back.finished.then(function () { turnNext(); });   // if the mouse moved on meanwhile, turn again
    });
  }
  function setItem(i) {
    if (i === current || !items[i]) return;
    current = i;
    items.forEach(function (a, k) { a.classList.toggle("on", k === i); });
    var slug = items[i].dataset.slug, name = items[i].dataset.name;
    if (r3d && R3D[slug] && !r3dBad[slug]) { turn3d(slug, name); return; }
    if (r3d) { r3d.card.classList.remove("is3d"); }
    rMedia.classList.add("swap");
    setTimeout(function () {
      rMedia.classList.remove("missing");
      rImg.alt = name; rFb.textContent = name;
      rImg.onload = function () { rMedia.classList.remove("swap"); };
      rImg.onerror = function () { rMedia.classList.add("missing"); rMedia.classList.remove("swap"); };
      rImg.src = "/products/img/" + slug + ".jpg";
    }, 220);
  }
  items.forEach(function (a, k) {
    a.addEventListener("mouseenter", function () { hoverIdx = k; setItem(k); });
    a.addEventListener("mouseleave", function () { hoverIdx = -1; });
  });
  if (items.length) setItem(0);

  function progress() {
    var r = hero.getBoundingClientRect(), total = r.height - innerHeight;
    return total > 0 ? clamp(-r.top / total, 0, 1) : 0;
  }
  new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(hero);

  var lastP = -1;
  function frame() {
    requestAnimationFrame(frame);
    if (!visible) { loops.forEach(function (l) { playIf(l, false); }); return; }
    var p = progress();
    var v = SINGLE ? p : clamp(p / VIDEO_END, 0, 1);
    driveVideo(v);
    if (Math.abs(p - lastP) < 0.00002) return;   // nothing moved → touch nothing
    lastP = p;

    /* wheat: camera push-in, headline out */
    if (!reduced) {
      var e = Math.pow(SINGLE ? sm([0, 0.34], p) : v, 1.3);
      var tf = "perspective(1400px) rotateX(" + (6 * Math.sin(v * Math.PI)).toFixed(2) + "deg) scale(" + ((1 + (MAX_ZOOM - 1) * e) * (1 + 0.075 * Math.sin(v * Math.PI))).toFixed(4) + ")";   // extra scale while tilted: no edges show
      if (stage.__t !== tf) { stage.__t = tf; stage.style.transform = tf; }
    }
    var out = sm([0.008, 0.06], p);
    show(copy, 1 - out, "translate3d(0," + (-70 * out).toFixed(1) + "px,0)");
    show(tags, 1 - sm([0, 0.03], p));
    shade.style.opacity = (1 - 0.55 * sm([0.12, 0.2], p)).toFixed(3);

    /* Company Introduction */
    var inn = sm(T.introIn, p) * (1 - sm(T.introOut, p));
    show(intro, inn, "translate(-50%, " + (-46 + (1 - sm(T.introIn, p)) * 6 - sm(T.introOut, p) * 8).toFixed(2) + "%)");

    /* scenes */
    if (SINGLE) {
      show(stage, 1); show(plant, 0); show(rocks, 0); show(smoke, 0); mist.style.opacity = 0;
      shade.style.opacity = (1 - 0.35 * sm([0.12, 0.2], p)).toFixed(3);
      show(intro, inn, "translate(-50%, " + (-46 + (1 - sm(T.introIn, p)) * 6 - sm(T.introOut, p) * 8).toFixed(2) + "%)");
      var so1 = sm(T.storyIn, p) * (1 - sm(T.storyOut, p));
      show(story, so1);
      var wp1 = sm(T.storyWords, p) * words.length;
      words.forEach(function (w, i) { var on = i < wp1; if (w.__on !== on) { w.__on = on; w.classList.toggle("on", on); } });
      story.classList.toggle("hs-on", p > T.storyWords[0] + 0.04 && so1 > 0.5);
      show(range, sm(T.rangeIn, p));
      if (hoverIdx < 0 && items.length && p >= T.rangeIn[0]) setItem(clamp(Math.floor(sm(T.rangeSteps, p) * items.length), 0, items.length - 1));
      return;
    }
    var pl = sm(T.plantIn, p) * (1 - sm(T.rocksIn, p));
    var rk = sm(T.rocksIn, p);
    show(stage, 1 - sm(T.plantIn, p));
    show(plant, pl);
    show(rocks, rk);
    var pv = plant.querySelector("video"), rv = rocks.querySelector("video");
    if (!reduced) {
      var a = sm([T.plantIn[0], T.storyOut[1]], p), b = sm([T.rocksIn[0], 1], p);
      pv.style.transform = "scale(" + (1.12 - 0.1 * a).toFixed(4) + ")";
      rv.style.transform = "scale(" + (1.1 - 0.08 * b).toFixed(4) + ")";
    }
    mist.style.opacity = sm(T.plantIn, p).toFixed(3);

    /* smoke transitions */
    var sk = 0;
    SMOKE_PEAKS.forEach(function (c) { sk = Math.max(sk, 1 - clamp(Math.abs(p - c) / 0.045, 0, 1)); });
    show(smoke, sk * 0.95);

    /* plant story */
    var so = sm(T.storyIn, p) * (1 - sm(T.storyOut, p));
    show(story, so);
    var wp = sm(T.storyWords, p) * words.length;
    words.forEach(function (w, i) { var on = i < wp; if (w.__on !== on) { w.__on = on; w.classList.toggle("on", on); } });
    story.classList.toggle("hs-on", p > T.storyWords[0] + 0.04 && so > 0.5);

    /* rocks: commodity range */
    show(range, sm(T.rangeIn, p));
    if (hoverIdx < 0 && items.length && p >= T.rangeIn[0]) {
      setItem(clamp(Math.floor(sm(T.rangeSteps, p) * items.length), 0, items.length - 1));
    }

    playIf(loops[0], pl > 0.01);
    playIf(loops[1], rk > 0.01);
    playIf(loops[2], sk > 0.01);
  }
  requestAnimationFrame(frame);

  /* ---------- after the last product (cotton): as you scroll on, the 3D cotton rotates and flies
     down into the cotton photo in the About section, landing exactly on it.
     Target = the element marked data-fly-target, or else the big photo in the About card. ---------- */
  (function () {
    if (!r3d || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var target = document.querySelector("[data-fly-target]") || document.querySelector("#about .intro-visual .l1");
    if (!target) return;
    var photo = target.querySelector(".media") || target;
    photo.style.transition = "none";
    var fly = document.createElement("img");
    fly.className = "r3d-fly"; fly.alt = ""; fly.setAttribute("aria-hidden", "true");
    document.body.appendChild(fly);
    var ease = function (x) { return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
    var lerp = function (a, b, k) { return a + (b - a) * k; };
    var was = false;
    function tick() {
      requestAnimationFrame(tick);
      var y = window.scrollY || window.pageYOffset;
      var hb = hero.getBoundingClientRect(), tb = target.getBoundingClientRect();
      var start = y + hb.bottom - innerHeight;                    // hero stops being pinned
      var end = y + tb.top - innerHeight * (innerWidth < 760 ? .2 : .28);  // photo is well in view
      var q = end > start ? (y - start) / (end - start) : -1;
      var on = q > 0 && q < 1 && r3d.face.getAttribute("src");
      /* the cotton photo stays hidden until the 3D cotton arrives, then fades in as the 3D one fades out */
      photo.style.opacity = (!r3d.face.getAttribute("src") || q >= 1) ? 1 : q <= .78 ? 0 : (q - .78) / .22;
      if (!on) {
        if (was) { fly.style.opacity = 0; r3d.face.style.visibility = ""; was = false; }
        return;
      }
      if (!was) { fly.src = r3d.face.src; was = true; }
      r3d.face.style.visibility = "hidden";
      var a = r3d.face.getBoundingClientRect(), k = ease(q);
      var w = lerp(a.width, tb.width, k), h = lerp(a.height, tb.height, k);
      var x = lerp(a.left, tb.left, k), yy = lerp(a.top, tb.top, k) - Math.sin(Math.PI * q) * innerHeight * .08;  // slight arc
      fly.style.width = w + "px"; fly.style.height = h + "px";
      fly.style.transform = "translate3d(" + x + "px," + yy + "px,0) perspective(900px) rotateZ(" + (-360 * k) + "deg) rotateY(" + (Math.sin(Math.PI * q) * 35) + "deg)";
      fly.style.opacity = q > .8 ? (1 - (q - .8) / .2) : 1;   // fades out while the photo fades in
    }
    requestAnimationFrame(tick);
  })();
})();