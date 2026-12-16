// ── MATRIX-EFFEKT ───────────────────────────────────────────────────────────
// Liegt als Ebene ueber der echten Seite: Text und Karten zerbrechen, danach
// laeuft ein dauerhafter Buchstabenregen. Nur eine Pille (oder Esc) beendet ihn.
// Danach steht der Abschiedstext (FAREWELL) in der Farbe der Pille, und erst
// "Weiter" fuehrt auf die Seite:
//   blaue Pille -> normale Seite, rote Pille -> rote Version (data-theme="red").
//
// Ohne React und ohne Abhaengigkeiten. app.jsx ruft arm()/disarm() je nach
// Ansicht auf; start()/choose("blue"|"red")/leave() gehen auch von Hand.
(function () {
  const MATRIX_CONFIG = {
    autoStartMs: 10000,      // spaetestens dann geht es los (nur sichtbare Zeit)
    oncePerVisit: true,      // false: nach einer Pille loest der naechste Klick wieder aus
    // Fallen im Regen mit, etwas kraeftiger als der Rest. {A|B} wechselt laufend
    // zwischen A und B; beide muessen gleich lang sein.
    words: ["Danke", "Sage", "Sage 100", "Sage Office Line", "Sage Operations", "Sage X3", "isales",
      "Avantgarde", "Thank You", "Walk On", "Stay Hard, Stay Hungry, Stay Alive",
      "Everything You Know is {Wrong|Right}"],
    wordShare: 0.2,          // Anteil der (groesseren) Strahlen, die eines davon enthalten
    swapMs: 500,
    messages: [],            // Texte, die im Regen lesbar stehen bleiben, z. B. ["Wach auf."]
    messageHoldMs: 4500,
    messagePauseMs: 5000,
    hint: "Wähle eine Pille.",
    hintAfterMs: 7000
  };

  const FAREWELL = {
    title: "SAGE-NEWS.DE – MISSION BEENDET!",
    paragraphs: [
      "Hallo, ihr wundervollen Menschen da draußen!",
      "Nach fast 30 Jahren im Sage-Universum – Beratung, Projektmanagement, Produkte, Module, Updates und ja, auch das eine oder andere Mal Buchungsläufe, die so schwer zu verstehen waren, dass selbst Yoda den Kopf geschüttelt hätte – verabschiede ich mich aus der Sage-Welt.",
      "Ich habe mich entschieden, meine Laufbahn in neue Galaxien zu lenken. Das bedeutet: Diese Webseite wird als News-Plattform für Sage-Produkte nicht mehr betrieben. Ich hab's versucht, Leute. Ich hab's wirklich versucht.",
      "Mein aufrichtiger Dank geht an alle, die mich auf diesem Weg begleitet haben – und an alle, die ich unterwegs kennenlernen durfte. Ihr habt mich geprägt, herausgefordert und manchmal auch wahnsinnig gemacht. Dafür liebe ich euch. Ehrlich.",
      "Mit maximalem Respekt und minimalem Papierkram verabschiede ich mich.\nWas als Nächstes kommt... in vino veritas.",
      "Ich hatte nie vor, mein Projektende so zu feiern, und doch stehe ich hier. Sage Lebewohl. Sage Danke. Sage Tschüss.",
      "Bis zur nächsten Mission – möge ein funktionierendes Sage-Setup mit euch sein!",
      "Viele Grüße\nRené Münz"
    ],
    contact: "Interessiert, diese Webseite zu übernehmen? Dann meldet euch bei ",
    mail: "Rene.muenz.oc@gmail.com",
    button: "Weiter"
  };

  // Grundfarben des Abschiedstexts. Der Regen davor ist fast schwarz (--mx-ground).
  const GROUND = { blue: "4,16,52", red: "61,7,23" };
  const DONE_KEY = "sn-matrix-done";
  const THEME_KEY = "sn-theme";
  const BREAK_MS = 2600;
  const REBUILD_MS = 1150;
  const RAIN_FONT = "700 24px Inter, system-ui, sans-serif";
  const FALLBACK_TEXT = "Sage 100 Sage X3 Sage Operations Sage HR";
  // Pflichtangaben und der Matrix-Knopf im Footer muessen normal klickbar bleiben.
  const PASS = 'a[href*="impressum"], a[href*="datenschutz"], [data-matrix-pass], .twk-panel';

  const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp01 = v => Math.max(0, Math.min(1, v));

  let state = "idle";        // idle | break | rain | letter | rebuild
  let wanted = false;        // app.jsx moechte den Effekt auf dieser Ansicht
  let armed = false;
  let armTimer = 0;
  let ui = null;             // DOM der Ebene
  let sim = null;            // Zustand der Simulation
  let raf = 0;
  let restoreFocus = null;

  function store(key, value) {
    try {
      if (value === undefined) return sessionStorage.getItem(key);
      if (value === null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, value);
    } catch (e) { /* Speicher gesperrt: dann eben ohne Gedaechtnis */ }
    return null;
  }

  // Neu laden zaehlt als neuer Besuch. Der Weg von einem Beitrag zurueck auf die
  // Startseite dagegen nicht, sonst kaeme man nie zum Lesen.
  const visit = performance.getEntriesByType("navigation")[0];
  if (visit && visit.type === "reload") store(DONE_KEY, null);

  // ── Ausloeser ─────────────────────────────────────────────────────────────
  function onFirstClick(e) {
    // detail 0 = Enter auf einem Link oder Screenreader: nicht abfangen.
    if (e.button !== 0 || e.detail === 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (e.target.closest && e.target.closest(PASS)) return;
    e.preventDefault();
    e.stopPropagation();
    start({ x: e.clientX, y: e.clientY });
  }

  function arm() {
    wanted = true;
    if (armed || state !== "idle" || reducedQuery.matches) return;
    if (MATRIX_CONFIG.oncePerVisit && store(DONE_KEY)) return;
    armed = true;
    window.addEventListener("click", onFirstClick, true);
    if (store(DONE_KEY)) return; // weiterer Durchlauf: nur noch per Klick
    let seen = 0;
    let last = performance.now();
    armTimer = setInterval(() => {
      const now = performance.now();
      if (!document.hidden) seen += Math.min(now - last, 500);
      last = now;
      if (seen >= MATRIX_CONFIG.autoStartMs) start();
    }, 200);
  }

  function disarm() {
    wanted = false;
    unhook();
  }

  function unhook() {
    armed = false;
    clearInterval(armTimer);
    window.removeEventListener("click", onFirstClick, true);
  }

  // ── Ebene aufbauen ────────────────────────────────────────────────────────
  function el(tag, className, parent) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  }

  function buildUi() {
    const root = el("div", "mx");
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", "Matrix-Effekt. Die blaue Pille führt zur normalen Seite, die rote zur roten Version.");
    root.tabIndex = -1;
    const shards = el("div", "mx-shards", root);
    shards.setAttribute("aria-hidden", "true");
    shards.inert = true;
    const veil = el("div", "mx-veil", root);
    const canvas = el("canvas", "mx-canvas", root);
    canvas.setAttribute("aria-hidden", "true");
    const pills = el("div", "mx-pills", root);
    const foot = el("div", "mx-foot", root);
    const hint = el("p", "mx-hint", foot);
    hint.textContent = MATRIX_CONFIG.hint;
    const legal = el("p", "mx-legal", foot);
    legal.innerHTML = '<a href="/impressum/">Impressum</a><a href="/datenschutz/">Datenschutz</a>';
    document.body.appendChild(root);
    return { root, shards, veil, canvas, pills, foot, hint, ctx: canvas.getContext("2d") };
  }

  function lockPage(lock) {
    const page = document.getElementById("root");
    const html = document.documentElement;
    if (lock) {
      const bar = window.innerWidth - html.clientWidth;
      page.inert = true;
      html.style.overflow = "hidden";
      if (bar > 0) document.body.style.paddingRight = bar + "px";
    } else {
      page.inert = false;
      page.style.visibility = "";
      html.style.overflow = "";
      document.body.style.paddingRight = "";
    }
  }

  // ── Buchstaben der Seite einsammeln ───────────────────────────────────────
  function collectGlyphs(origin) {
    const W = window.innerWidth, H = window.innerHeight;
    const max = W < 700 ? 1200 : 3000;
    const out = [];
    const styles = new Map();
    const walker = document.createTreeWalker(document.getElementById("root"), NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const measure = ui.ctx;
    let node;
    while ((node = walker.nextNode()) && out.length < max) {
      const parent = node.parentElement;
      if (!parent || !node.data.trim() || /^(STYLE|SCRIPT)$/.test(parent.tagName)) continue;
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (!box.width || box.bottom < 0 || box.top > H) continue;
      let st = styles.get(parent);
      if (!st) {
        const cs = getComputedStyle(parent);
        st = { hidden: cs.visibility === "hidden", font: `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`,
               rgb: (cs.color.match(/[\d.]+/g) || [7, 23, 47]).map(Number) };
        measure.font = st.font;
        const m = measure.measureText("x");
        st.ratio = m.fontBoundingBoxAscent / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) || 0.8;
        styles.set(parent, st);
      }
      if (st.hidden) continue;
      for (let i = 0; i < node.length && out.length < max; i++) {
        const ch = node.data[i];
        if (/\s/.test(ch)) continue;
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const r = range.getBoundingClientRect();
        if (!r.width || r.bottom < 0 || r.top > H) continue;
        const dist = Math.hypot(r.left - origin.x, r.top - origin.y) / Math.hypot(W, H);
        out.push({
          ch, font: st.font, rgb: st.rgb, w: r.width,
          x: r.left, y: r.top + r.height * st.ratio,
          delay: dist * 1000 + Math.random() * Math.random() * 900,
          vx: rand(-26, 26), vy: rand(-50, 10), rot: 0, vr: rand(-3, 3)
        });
      }
    }
    return out.sort((a, b) => (a.font < b.font ? -1 : a.font > b.font ? 1 : 0));
  }

  // ── Karten in Scherben zerlegen ───────────────────────────────────────────
  // Jede Scherbe ist eine Kopie der Karte mit eigener Schnittkante. Das Original
  // bleibt unberuehrt im DOM und wird nur ausgeblendet.
  function shardPolygons() {
    const a = rand(26, 42), b = rand(58, 76), mid = rand(38, 62);
    const j = () => rand(-7, 7);
    const p = (x, y) => `${x.toFixed(1)}% ${y.toFixed(1)}%`;
    const cutA = [[a + j(), 0], [a + j(), 30], [a + j(), mid], [a + j(), 74], [a + j(), 100]];
    const cutB = [[b + j(), 0], [b + j(), 34], [b + j(), 66], [b + j(), 100]];
    const poly = pts => `polygon(${pts.map(q => p(q[0], q[1])).join(",")})`;
    const left = cutA[2];
    return [
      poly([[0, 0], cutA[0], cutA[1], left, [0, mid + j()]]),
      poly([[0, mid - 7], left, cutA[3], cutA[4], [0, 100]]),
      poly([...cutA, ...cutB.slice().reverse()]),
      poly([...cutB, [100, 100], [100, 0]])
    ];
  }

  function breakCards(origin, reverse) {
    const H = window.innerHeight, diag = Math.hypot(window.innerWidth, H);
    const animations = [];
    ui.shards.textContent = "";
    // Erst alles messen, dann veraendern: sonst erzwingt jede Karte ein Layout.
    const targets = [...document.querySelectorAll("#root [data-mx-block]")]
      .map(node => ({ node, r: node.getBoundingClientRect() }))
      .filter(({ r }) => r.width && r.bottom > 0 && r.top < H);
    targets.forEach(({ node, r }) => {
      const dist = Math.hypot(r.left + r.width / 2 - origin.x, r.top + r.height / 2 - origin.y) / diag;
      shardPolygons().forEach((shape, i) => {
        const copy = node.cloneNode(true);
        copy.removeAttribute("data-mx-gone");
        copy.querySelectorAll("[id]").forEach(n => n.removeAttribute("id"));
        Object.assign(copy.style, {
          position: "absolute", left: r.left + "px", top: r.top + "px",
          width: r.width + "px", height: r.height + "px", margin: "0",
          maxWidth: "none", transition: "none", clipPath: shape
        });
        ui.shards.appendChild(copy);
        const side = i < 2 ? -1 : i === 2 ? rand(-0.4, 0.4) : 1;
        // Breite Bloecke (Kopf, Banner) duerfen nur wenig drehen, sonst
        // schwingen ihre Enden quer durch das Bild.
        const turn = side * rand(7, 20) * Math.min(1, 560 / r.width);
        const dx = side * rand(8, 46);
        const fall = H - r.top + r.height + 160;
        animations.push(copy.animate([
          { transform: "none" },
          { transform: `translate(${dx * 0.18}px, ${rand(3, 12)}px) rotate(${turn * 0.2}deg)`, offset: 0.24, easing: "cubic-bezier(.55,0,.9,.45)" },
          { transform: `translate(${dx}px, ${fall}px) rotate(${turn}deg)` }
        ], {
          duration: reverse ? rand(700, 900) : rand(1050, 1400),
          delay: reverse ? (1 - dist) * 160 + Math.random() * 80 : 420 + dist * 900 + Math.random() * 160,
          direction: reverse ? "reverse" : "normal",
          fill: "both"
        }));
      });
      node.setAttribute("data-mx-gone", "");
    });
    return animations;
  }

  function clearShards() {
    ui.shards.textContent = "";
    document.querySelectorAll("[data-mx-gone]").forEach(n => n.removeAttribute("data-mx-gone"));
  }

  // ── Regen ─────────────────────────────────────────────────────────────────
  // Jeder Strahl ist ein echter Text von der Seite, von oben nach unten lesbar.
  function rainTexts() {
    const titles = [...document.querySelectorAll("#root h1, #root h2, #root h3")]
      .map(n => n.textContent.replace(/\s+/g, " ").trim()).filter(Boolean);
    return titles.length ? titles : [FALLBACK_TEXT];
  }

  // Alle Zeichen einmal in drei Farben vorzeichnen. drawImage ist um ein
  // Vielfaches guenstiger als tausende fillText-Aufrufe je Bild.
  function buildAtlas(texts, dpr) {
    const chars = [...new Set(texts.join("").replace(/[\s{|}]/g, "") + "0123456789")];
    const cell = Math.ceil(34 * dpr);
    const canvas = document.createElement("canvas");
    canvas.width = cell * chars.length;
    canvas.height = cell * 5;
    const c = canvas.getContext("2d");
    c.scale(dpr, dpr);
    c.font = RAIN_FONT;
    c.textAlign = "center";
    c.textBaseline = "middle";
    ["#1d74d8", "#62bdff", "#f2fbff"].forEach((color, row) => {
      c.fillStyle = color;
      chars.forEach((ch, i) => c.fillText(ch, (i + 0.5) * cell / dpr, (row + 0.5) * cell / dpr));
    });
    // Zeile 3 und 4: kraeftigere Zeichen fuer die eingestreuten Worte
    c.font = RAIN_FONT.replace("700", "900");
    c.lineWidth = 1.1;
    c.lineJoin = "round";
    ["#58b2fb", "#f2fbff"].forEach((color, k) => {
      c.fillStyle = c.strokeStyle = color;
      chars.forEach((ch, i) => {
        const x = (i + 0.5) * cell / dpr, y = (k + 3.5) * cell / dpr;
        c.fillText(ch, x, y);
        c.strokeText(ch, x, y);
      });
    });
    return { canvas, cell, index: new Map(chars.map((ch, i) => [ch, i])), chars };
  }

  function atlasTexts() {
    return [...sim.texts, ...MATRIX_CONFIG.words];
  }

  // Zufaelliger Ausschnitt aus einem Berichtstitel
  function snippet(length) {
    const text = sim.texts[Math.floor(Math.random() * sim.texts.length)];
    const len = Math.floor(length);
    const from = Math.floor(Math.random() * Math.max(1, text.length - len));
    return text.slice(from, from + len);
  }

  // Zieht die versteckten Worte wie aus einem Beutel: jedes kommt einmal dran,
  // bevor sich eines wiederholt.
  function nextWord(maxLength) {
    if (!sim.bag.length) sim.bag = MATRIX_CONFIG.words.slice().sort(() => Math.random() - 0.5);
    const at = sim.bag.findIndex(w => w.length <= maxLength);
    return at < 0 ? null : sim.bag.splice(at, 1)[0];
  }

  // Haengt einen neuen Strahl ueber den obersten seiner Spalte. Alle Strahlen
  // einer Spalte fallen gleich schnell, sie koennen sich also nie ueberholen.
  function feedStream(stream, col) {
    const hidden = MATRIX_CONFIG.words.length && Math.random() < MATRIX_CONFIG.wordShare;
    const word = hidden && col.size >= 0.7 ? nextWord(sim.H * 0.9 / col.step) : null;
    stream.word = null;
    if (word) {
      const before = [...snippet(rand(2, 8)), " "];
      const a = [...word.replace(/\{(.+?)\|.+?\}/, "$1")], b = [...word.replace(/\{.+?\|(.+?)\}/, "$1")];
      stream.letters = [...before, ...a, " ", ...snippet(rand(2, 8))];
      stream.word = { from: before.length, to: before.length + a.length, a, b };
    } else {
      stream.letters = [...snippet(rand(12, 34))];
    }
    // y ist die Unterkante, also der vorderste Buchstabe
    stream.y = Math.min(0, col.top) - rand(1, 9) * col.step;
    col.top = stream.y - stream.letters.length * col.step;
    return stream;
  }

  function layout() {
    const W = window.innerWidth, H = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ui.canvas.width = Math.round(W * dpr);
    ui.canvas.height = Math.round(H * dpr);
    sim.W = W; sim.H = H; sim.dpr = dpr;
    sim.atlas = buildAtlas(atlasTexts(), dpr);
    sim.columns = [];
    for (let x = 0; x < W;) {
      const size = Math.random() < 0.16 ? rand(1.05, 1.35) : rand(0.5, 0.85);
      const width = 23 * size;
      const col = {
        x: x + width / 2, size, step: 25 * size, top: -rand(0, H * 0.45),
        speed: rand(170, 400) * (0.65 + size * 0.5),
        light: 0.5 + 0.5 * clamp01((size - 0.4) / 0.8), streams: []
      };
      // So viele Strahlen, dass die Spalte immer von oben bis unten gefuellt ist
      const need = col.top - H * 1.3 - 36 * col.step;
      while (col.top > need) col.streams.push(feedStream({}, col));
      if (sim.still) col.streams.forEach(s => { s.y += H * 1.3; });
      sim.columns.push(col);
      x += width;
    }
  }

  function drawRain(dt, strength) {
    const { ctx } = ui, { atlas, dpr, H } = sim;
    // Der erste Schwall stuerzt herab und beruhigt sich dann zum Dauerregen.
    const rush = state === "letter" ? 2.4 : state === "break" ? 2.8 : 1 + 1.8 * (1 - clamp01(sim.t / 1400));
    const pace = dt * rush;
    const flip = Math.floor(performance.now() / MATRIX_CONFIG.swapMs) % 2 === 1;
    for (const col of sim.columns) {
      col.top += col.speed * pace;
      for (const s of col.streams) {
        s.y += col.speed * pace;
        if (s.y - s.letters.length * col.step > H) feedStream(s, col);
        const letters = s.letters, n = letters.length;
        const size = 34 * col.size;
        for (let i = 0; i < n; i++) {
          const y = s.y - (n - 1 - i) * col.step;
          if (y < -size || y > H + size) continue;
          const word = s.word && i >= s.word.from && i < s.word.to ? s.word : null;
          if (word) letters[i] = (flip ? word.b : word.a)[i - word.from];
          else if (Math.random() < 0.0012) letters[i] = atlas.chars[Math.floor(Math.random() * atlas.chars.length)];
          const at = atlas.index.get(letters[i]);
          if (at === undefined) continue;
          const lead = n - 1 - i;
          const row = word ? (lead === 0 ? 4 : 3) : lead === 0 ? 2 : lead < 5 ? 1 : 0;
          ctx.globalAlpha = word ? strength * 0.9 : strength * col.light * (lead === 0 ? 1 : Math.pow((i + 1) / n, 0.8));
          ctx.drawImage(atlas.canvas, at * atlas.cell, row * atlas.cell, atlas.cell, atlas.cell,
            (col.x - size / 2) * dpr, (y - size / 2) * dpr, size * dpr, size * dpr);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawGlyphs(dt) {
    const { ctx } = ui, { dpr, H } = sim;
    const tint = clamp01(sim.t / (BREAK_MS * 0.5));
    const target = [143, 211, 255];
    let font = "", alive = 0;
    for (const g of sim.glyphs) {
      if (g.y > H + 60) continue;
      alive++;
      if (sim.t > g.delay) {
        g.vy += 1500 * dt;
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        g.rot += g.vr * dt;
      }
      if (g.font !== font) ctx.font = font = g.font;
      const a = (g.rgb[3] === undefined ? 1 : g.rgb[3]);
      const mix = k => Math.round(g.rgb[k] + (target[k] - g.rgb[k]) * tint);
      ctx.fillStyle = `rgba(${mix(0)},${mix(1)},${mix(2)},${(a + (1 - a) * tint).toFixed(2)})`;
      const cos = Math.cos(g.rot) * dpr, sin = Math.sin(g.rot) * dpr, half = g.w / 2;
      ctx.setTransform(cos, sin, -sin, cos, (g.x + half) * dpr, g.y * dpr);
      ctx.fillText(g.ch, -half, 0);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (!alive) sim.glyphs = [];
  }

  // ── Textbotschaften im Regen ──────────────────────────────────────────────
  // Buchstaben fallen an ihren Platz, bleiben lesbar stehen, fallen weiter.
  function nextMessage() {
    const list = MATRIX_CONFIG.messages;
    if (!list.length) return null;
    const text = String(list[sim.msgIndex++ % list.length]);
    const { ctx } = ui, { W, H, dpr } = sim;
    const size = Math.max(22, Math.min(52, W / 22));
    const font = `800 ${size}px Inter, system-ui, sans-serif`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = font;
    const lines = [];
    text.split("\n").forEach(part => {
      let line = "";
      part.split(/\s+/).forEach(word => {
        const probe = line ? line + " " + word : word;
        if (line && ctx.measureText(probe).width > Math.min(W * 0.86, 900)) { lines.push(line); line = word; }
        else line = probe;
      });
      lines.push(line);
    });
    const letters = [];
    lines.forEach((line, row) => {
      const x0 = (W - ctx.measureText(line).width) / 2;
      const y = H / 2 + (row - (lines.length - 1) / 2) * size * 1.35;
      [...line].forEach((ch, i) => {
        if (ch !== " ") letters.push({ ch, x: x0 + ctx.measureText(line.slice(0, i)).width, y, delay: Math.random() * 700, out: Math.random() * 600 });
      });
    });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return { letters, font, size, t: 0, hold: MATRIX_CONFIG.messageHoldMs + text.length * 45 };
  }

  function drawMessage(dt) {
    if (state !== "rain") { sim.msg = null; sim.msgFocus = 0; return; }
    if (!sim.msg) {
      sim.msgWait -= dt * 1000;
      if (sim.msgWait <= 0 || sim.still) sim.msg = nextMessage();
      if (!sim.msg) return;
    }
    const m = sim.msg, { ctx } = ui, { dpr, H } = sim;
    m.t = sim.still ? 2000 : m.t + dt * 1000;
    const leave = 1600 + m.hold;
    sim.msgFocus = Math.min(clamp01(m.t / 900), 1 - clamp01((m.t - leave) / 900));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = m.font;
    ctx.fillStyle = "#f2fbff";
    ctx.textBaseline = "middle";
    let visible = false;
    for (const l of m.letters) {
      const arrive = clamp01((m.t - l.delay) / 900);
      const gone = Math.max(0, m.t - leave - l.out) / 1000;
      const y = l.y - (H * 0.6) * Math.pow(1 - arrive, 4) + 750 * gone * gone;
      if (y < H + 60) visible = true;
      ctx.globalAlpha = arrive;
      ctx.fillText(l.ch, l.x, y);
    }
    ctx.globalAlpha = 1;
    ctx.textBaseline = "alphabetic";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (!visible) { sim.msg = null; sim.msgWait = MATRIX_CONFIG.messagePauseMs; }
  }

  // ── Pillen ────────────────────────────────────────────────────────────────
  // Drei je Farbe, nie mehr. Die Reihenfolge laesst auch gleiche Farben
  // aufeinander folgen und haelt trotzdem immer eine blaue und eine rote im Bild.
  // Die ersten beiden sind ein Paar: sie fallen immer gemeinsam nebeneinander.
  const PILL_ORDER = ["blue", "red", "blue", "blue", "red", "red"];
  const PILL_SPEED = 155; // px je Sekunde
  function buildPills() {
    const order = sim.still ? ["blue", "red"] : PILL_ORDER;
    const count = order.length;
    sim.pills = [];
    for (let i = 0; i < count; i++) {
      const color = order[i];
      const b = el("button", "mx-pill mx-pill-" + color, ui.pills);
      b.type = "button";
      b.setAttribute("aria-label", color === "red" ? "Rote Pille: zur roten Version der Seite" : "Blaue Pille: zur normalen Seite");
      const body = el("span", "mx-pill-body", b);
      const pill = { b, body, color, slot: i, lane: -1, slow: 1, want: 1, tilt: rand(0, 6.28), w: b.offsetWidth, h: b.offsetHeight };
      b.addEventListener("pointerenter", () => { pill.want = 0.12; });
      b.addEventListener("pointerleave", () => { pill.want = 1; });
      b.addEventListener("focus", () => { if (b.matches(":focus-visible")) pill.want = 0.12; });
      b.addEventListener("blur", () => { pill.want = 1; });
      b.addEventListener("click", () => choose(color, pill));
      pill.pair = i < 2;
      pill.gap = (sim.H + pill.h * 2) / (count - 1);
      pill.shift = pill.pair ? 0 : rand(-0.3, 0.3) * pill.gap;
      pill.y = -pill.h - Math.max(0, i - 1) * pill.gap + pill.shift;
      sim.pills.push(pill);
      setLane(pill);
    }
    if (sim.still) {
      sim.pills.forEach((p, i) => {
        p.x = sim.W / 2 + (i ? 20 : -20 - p.w);
        p.y = sim.H * 0.68;
      });
    }
  }

  function setLane(pill) {
    if (pill.pair) {
      // Abstand der beiden: rund 180 px auf dem Desktop, 80 px auf dem Handy
      const apart = pill.w + Math.min(160, sim.W * 0.16);
      const room = sim.W - pill.w - apart;
      // Beim ersten Mal mittig, danach an wechselnder Stelle; Rot haengt an Blau
      if (pill.slot === 0) pill.x = pill.x === undefined ? room / 2 : rand(8, Math.max(9, room - 8));
      else pill.x = sim.pills[0].x + apart;
      return;
    }
    const lanes = Math.max(2, Math.floor(sim.W / 150));
    const taken = new Set(sim.pills.filter(p => p !== pill).map(p => p.lane));
    let free = [...Array(lanes).keys()].filter(l => !taken.has(l));
    if (!free.length) free = [...Array(lanes).keys()].filter(l => l !== pill.lane);
    pill.lane = free[Math.floor(Math.random() * free.length)];
    const width = sim.W / lanes;
    pill.x = pill.lane * width + rand(8, Math.max(9, width - pill.w - 8));
  }

  function movePills(dt) {
    const cycle = sim.H + sim.pills[0].h * 2;
    for (const p of sim.pills) {
      if (!sim.still) {
        p.slow += (p.want - p.slow) * Math.min(1, dt * 9);
        p.y += PILL_SPEED * p.slow * dt;
        p.tilt += dt * 1.1 * p.slow;
        if (p.y > sim.H + p.h + p.shift) {
          // Abstand jedes Mal leicht anders, damit es nicht nach Takt aussieht
          const shift = p.pair ? 0 : rand(-0.3, 0.3) * p.gap;
          p.y += shift - p.shift - cycle;
          p.shift = shift;
          p.want = 1;
          setLane(p);
        }
      }
      p.b.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
      p.body.style.transform = `rotate(${(Math.sin(p.tilt) * 16).toFixed(1)}deg)`;
    }
  }

  // ── Ablauf ────────────────────────────────────────────────────────────────
  function frame(now) {
    raf = 0;
    if (state === "idle") return;
    const dt = Math.min((now - sim.last) / 1000, 0.05);
    sim.last = now;
    sim.t += dt * 1000;
    ui.ctx.clearRect(0, 0, ui.canvas.width, ui.canvas.height);

    if (state === "break") {
      drawRain(sim.t > 700 ? dt : 0, clamp01((sim.t - 700) / 700));
      if (sim.glyphs.length) drawGlyphs(dt);
      if (sim.t >= BREAK_MS) enterRain();
    } else if (state === "rain") {
      drawRain(dt, 1 - 0.72 * (sim.msgFocus || 0));
      if (sim.glyphs.length) drawGlyphs(dt);
      drawMessage(dt);
      movePills(dt);
      if (sim.t > MATRIX_CONFIG.hintAfterMs || sim.still) ui.foot.classList.add("is-hint");
    } else if (state === "letter" && sim.t < 700 && !sim.still) {
      drawRain(dt, 1 - clamp01(sim.t / 700));
    } else {
      return; // Regen ist abgelaufen, die Zeichenflaeche bleibt leer
    }
    // Standbild bei reduzierter Bewegung: ein Bild genuegt.
    if (!(sim.still && state === "rain")) raf = requestAnimationFrame(frame);
  }

  function enterRain() {
    state = "rain";
    sim.t = 0;
    if (sim.W !== window.innerWidth || sim.H !== window.innerHeight) layout();
    clearShards();
    document.documentElement.classList.remove("mx-letters");
    document.getElementById("root").style.visibility = "hidden";
    ui.root.classList.add("is-rain");
    buildPills();
    // Schrift und rote Bilder erst jetzt holen; wer nie so weit kommt, laedt sie nicht.
    document.fonts.load('18px "Share Tech Mono"').catch(() => {});
    ["/assets/sage-news_banner_red.webp", "/assets/sage-news_logo_red.webp"].forEach(src => { new Image().src = src; });
  }

  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); state === "letter" ? leave() : choose("blue"); }
  }

  let resizeTimer = 0;
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state !== "rain") return;
      layout();
      ui.pills.textContent = "";
      buildPills();
      if (!raf) raf = requestAnimationFrame(frame);
    }, 150);
  }

  function start(origin) {
    if (state !== "idle") return;
    unhook();
    const at = origin && origin.x !== undefined ? origin : { x: window.innerWidth / 2, y: window.innerHeight * 0.25 };
    const still = reducedQuery.matches;
    restoreFocus = document.activeElement;
    state = "break";
    ui = buildUi();
    sim = { t: 0, last: performance.now(), still, texts: rainTexts(), glyphs: [], columns: [], bag: [], pills: [], msg: null, msgIndex: 0, msgWait: 1500, origin: at };
    layout();
    // Der kraeftige Schnitt ist auf der Seite oft noch nicht geladen
    document.fonts.load('900 24px "Inter"').then(() => { if (sim) sim.atlas = buildAtlas(atlasTexts(), sim.dpr); }, () => {});
    if (!still) sim.glyphs = collectGlyphs(at);
    lockPage(true);
    ui.root.focus({ preventScroll: true });
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    if (still) {
      ui.veil.style.backgroundColor = "var(--mx-ground)";
      enterRain();
    } else {
      breakCards(at, false);
      // Erst wenn die Kopien auf dem Canvas stehen, den echten Text ausblenden.
      document.documentElement.classList.add("mx-letters");
      ui.veil.animate([
        { backgroundColor: "rgba(2,4,12,0)", backdropFilter: "blur(0px)" },
        { backgroundColor: "rgba(2,4,12,.62)", backdropFilter: "blur(3px)", offset: 0.45 },
        { backgroundColor: "rgba(2,4,12,1)", backdropFilter: "blur(10px)" }
      ], { duration: BREAK_MS - 300, easing: "ease-in-out", fill: "forwards" });
    }
    frame(performance.now());
  }

  function setTheme(theme) {
    if (theme === "red") document.documentElement.dataset.theme = "red";
    else delete document.documentElement.dataset.theme;
    store(THEME_KEY, theme === "red" ? "red" : null);
    window.dispatchEvent(new CustomEvent("sn-theme", { detail: theme }));
  }

  // Wartet, bis React die Bilder der neuen Version eingesetzt hat und sie da
  // sind. Nach einer Sekunde geht es in jedem Fall weiter.
  function pageReady() {
    const frames = new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const images = frames.then(() => Promise.all(
      [...document.querySelectorAll("#root img")].map(i => i.decode().catch(() => {}))));
    return Promise.race([images, new Promise(r => setTimeout(r, 1000))]);
  }

  // ── Abschiedstext ─────────────────────────────────────────────────────────
  function buildLetter(color) {
    const letter = el("div", "mx-letter", ui.root);
    letter.dataset.pill = color;
    const article = el("article", "", letter);
    const title = el("h2", "", article);
    title.textContent = FAREWELL.title;
    title.tabIndex = -1;
    FAREWELL.paragraphs.forEach(text => { el("p", "", article).textContent = text; });
    const contact = el("p", "mx-letter-contact", article);
    const mail = document.createElement("a");
    mail.href = "mailto:" + FAREWELL.mail;
    mail.textContent = FAREWELL.mail;
    contact.append("(" + FAREWELL.contact, mail, ")");
    const next = el("button", "mx-next", article);
    next.type = "button";
    next.textContent = FAREWELL.button;
    next.addEventListener("click", leave);
    // Pflichtangaben wandern aus der Fusszeile des Regens unter den Text
    article.appendChild(ui.foot.querySelector(".mx-legal"));
    return title;
  }

  // Der Text schreibt sich wie im Film: Zeichen flimmern als Zufallscode auf und
  // rasten dann von links nach rechts ein. Die Schrift hat feste Breite, deshalb
  // bricht dabei keine Zeile um. Am Ende steht wieder der unveraenderte Text da.
  const CODE = "ABCDEFGHKLMNPRSTUVXYZ0123456789$%&#=+*<>";
  function decode(letter) {
    const article = letter.querySelector("article");
    const jobs = [];
    [...article.querySelectorAll("h2, p:not(.mx-legal)")].forEach((block, order) => {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      let offset = 0;
      const total = block.textContent.length;
      const ms = 500 + total * 5;
      nodes.forEach(node => {
        const text = node.data;
        const box = document.createElement("span");
        const done = el("span", "", box), live = el("span", "mx-live", box), rest = el("span", "mx-rest", box);
        rest.textContent = text;
        node.replaceWith(box);
        jobs.push({ node, box, done, live, rest, text, start: 350 + order * 210 + ms * offset / total, rate: total / ms, shown: -1 });
        offset += text.length;
      });
    });
    article.setAttribute("aria-busy", "true");
    const began = performance.now();
    let id = 0, tick = 0;
    function end() {
      cancelAnimationFrame(id);
      letter.removeEventListener("pointerdown", end);
      jobs.forEach(j => { if (j.box.isConnected) j.box.replaceWith(j.node); });
      article.removeAttribute("aria-busy");
      letter.classList.add("is-written");
    }
    function step(now) {
      id = requestAnimationFrame(step);
      if (now - tick < 33) return; // 30 Bilder je Sekunde reichen fuers Flimmern
      tick = now;
      let open = false;
      for (const j of jobs) {
        if (j.shown >= j.text.length) continue;
        open = true;
        const pos = Math.floor((now - began - j.start) * j.rate);
        if (pos < 0) continue;
        const edge = Math.min(j.text.length, pos + 14);
        j.shown = pos;
        j.done.textContent = j.text.slice(0, pos);
        // Nur Buchstaben und Ziffern tauschen: Satz- und Leerzeichen bestimmen den Umbruch
        j.live.textContent = j.text.slice(pos, edge).replace(/[\p{L}\d]/gu, () => CODE[Math.floor(Math.random() * CODE.length)]);
        j.rest.textContent = j.text.slice(edge);
      }
      if (!open) end();
    }
    id = requestAnimationFrame(step);
    letter.addEventListener("pointerdown", end); // Klick: sofort fertig
    return end;
  }

  // Pille: Regen laeuft ab, der Text erscheint auf einfarbigem Grund.
  function choose(color, pill) {
    if (state !== "rain" && state !== "break") return;
    sim.color = color === "red" ? "red" : "blue";
    if (pill) sim.origin = { x: pill.x, y: pill.y };
    state = "letter";
    sim.t = 0;
    sim.glyphs = [];
    window.removeEventListener("resize", onResize);
    clearTimeout(resizeTimer);
    clearShards();
    document.documentElement.classList.remove("mx-letters");
    document.getElementById("root").style.visibility = "hidden";
    ui.root.classList.add("is-leaving", "is-letter");
    if (pill) pill.b.classList.add("is-chosen");

    const before = getComputedStyle(ui.veil).backgroundColor;
    ui.veil.getAnimations().forEach(a => a.cancel());
    const ground = `rgb(${GROUND[sim.color]})`;
    ui.veil.style.backgroundColor = ground;
    if (!sim.still) ui.veil.animate([{ backgroundColor: before }, { backgroundColor: ground }], { duration: 800, easing: "ease-out" });

    const title = buildLetter(sim.color);
    ui.root.setAttribute("aria-label", "Abschied von sage-news.de");
    title.setAttribute("aria-label", FAREWELL.title);
    title.focus({ preventScroll: true });
    const letter = ui.root.querySelector(".mx-letter");
    if (sim.still) letter.classList.add("is-written");
    else sim.endDecode = decode(letter);
    ui.pills.inert = true;
    if (!raf) { sim.last = performance.now(); raf = requestAnimationFrame(frame); }
  }

  // "Weiter": die Seite setzt sich in der gewaehlten Farbe wieder zusammen.
  function leave() {
    if (state !== "letter") return;
    const still = sim.still;
    const ground = GROUND[sim.color];
    state = "rebuild";
    if (sim.endDecode) sim.endDecode();
    store(DONE_KEY, "1");
    window.removeEventListener("keydown", onKey);
    ui.root.classList.add("is-done");
    ui.root.querySelector(".mx-letter").inert = true;
    setTheme(sim.color);

    pageReady().then(() => {
      document.getElementById("root").style.visibility = "";
      if (!still) breakCards(sim.origin, true);
      const clear = ui.veil.animate([
        { backgroundColor: `rgba(${ground},1)`, backdropFilter: still ? "none" : "blur(10px)" },
        { backgroundColor: `rgba(${ground},0)`, backdropFilter: still ? "none" : "blur(0px)" }
      ], { duration: still ? 200 : REBUILD_MS, easing: "cubic-bezier(.3,0,.2,1)", fill: "forwards" });
      clear.finished.then(finish, finish);
    });
  }

  function finish() {
    cancelAnimationFrame(raf);
    raf = 0;
    clearShards();
    lockPage(false);
    ui.root.remove();
    ui = sim = null;
    state = "idle";
    if (restoreFocus && restoreFocus !== document.body && restoreFocus.isConnected) restoreFocus.focus({ preventScroll: true });
    if (wanted) arm();
  }

  window.SageMatrix = {
    config: MATRIX_CONFIG,
    arm, disarm, start, choose, leave,
    get state() { return state; }
  };
})();
