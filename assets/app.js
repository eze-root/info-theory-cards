/* Handbook: point-and-read player, chapter play-through, entry details, search. */
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ---------------- entries: expand / collapse ---------------- */
  function setOpen(article, open) {
    if (!article) return;
    const t = $(".toggle", article), d = $(".detail", article);
    if (!t || !d) return;
    t.setAttribute("aria-expanded", String(open));
    d.hidden = !open;
    article.classList.toggle("open", open);
  }
  document.addEventListener("click", (ev) => {
    const t = ev.target.closest(".toggle");
    if (!t) return;
    const a = t.closest(".entry");
    setOpen(a, t.getAttribute("aria-expanded") !== "true");
  });
  const expandAll = $("#expandall");
  if (expandAll) expandAll.addEventListener("click", () => {
    const entries = $$(".entry");
    const open = !entries.every((a) => a.classList.contains("open"));
    entries.forEach((a) => setOpen(a, open));
    expandAll.textContent = open ? "全部收起" : "全部展开";
  });
  function openHash() {
    const id = decodeURIComponent(location.hash.slice(1));
    const a = id && document.getElementById(id);
    if (a && a.classList.contains("entry")) {
      setOpen(a, true);
      a.scrollIntoView({ block: "start" });
      a.classList.add("flash");
      setTimeout(() => a.classList.remove("flash"), 1600);
    }
  }
  window.addEventListener("hashchange", openHash);
  openHash();

  /* ---------------- keep the page clear of the fixed bar ---------------- */
  const barEl = $(".bar");
  if (barEl) {
    const fit = () => {
      document.documentElement.style.setProperty("--bar-real", barEl.getBoundingClientRect().height + "px");
      document.body.classList.add("bar-measured");
    };
    fit();
    window.addEventListener("resize", fit);
    if (window.ResizeObserver) new ResizeObserver(fit).observe(barEl);
  }

  /* ---------------- player: one <audio>, never overlapping ---------------- */
  const audio = new Audio();
  audio.preload = "none";
  const statusEl = $("#status");
  const playAllBtn = $("#playall");
  const withEx = $("#withex");
  const gapBtns = $$("[data-gap]");
  const say = (t) => { if (statusEl) statusEl.textContent = t; };

  let current = null, seq = null, gapTimer = 0, gap = 2, token = 0, failedTok = -1;

  function mark(el, cls) {
    $$(".is-playing, .is-waiting").forEach((n) => n.classList.remove("is-playing", "is-waiting"));
    if (!el || !cls) return;
    el.classList.add(cls);
    const art = el.closest(".entry");
    if (art && art !== el) art.classList.add(cls);
  }
  function halt() {
    token++;
    clearTimeout(gapTimer);
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    current = null;
  }
  function play(el) {
    halt();
    const my = token;
    current = el;
    mark(el, "is-playing");
    el.classList.remove("is-missing");
    audio.src = "audio/" + el.dataset.audio + ".mp3";
    const p = audio.play();
    if (p && p.catch) p.catch((err) => {
      if (my !== token) return;
      if (err && err.name === "NotAllowedError") { stopAll(); say("请轻触以播放"); return; }
      failed(my);
    });
  }
  function failed(my) {
    if (my !== token || !current || failedTok === my) return;
    failedTok = my;
    current.classList.add("is-missing");
    say("音频暂缺");
    finished(my, true);
  }
  function finished(my, missing) {
    if (my !== token) return;
    if (!seq) { mark(null); current = null; return; }
    const next = seq.i + 1;
    if (next >= seq.list.length) { stopAll(); say(""); return; }
    mark(current, "is-waiting");
    gapTimer = setTimeout(() => {
      if (my !== token || !seq) return;
      seq.i = next;
      step();
    }, missing ? 350 : gap * 1000);
  }
  function step() {
    const el = seq.list[seq.i];
    const art = el.closest(".entry");
    if (el.classList.contains("ex")) setOpen(art, true);
    (art || el).scrollIntoView({ block: "nearest", behavior: "smooth" });
    say(`${seq.n(seq.i)} / ${seq.total}`);
    play(el);
  }
  function buildList() {
    const list = [], idx = [];
    $$(".entry").forEach((a, k) => {
      const name = $(".play", a);
      if (name) { list.push(name); idx.push(k + 1); }
      if (withEx && withEx.checked) {
        const ex = $(".detail .ex[data-audio$='-ex']", a);
        if (ex) { list.push(ex); idx.push(k + 1); }
      }
    });
    return { list, n: (i) => idx[i], total: $$(".entry").length };
  }
  function startAll() {
    const s = buildList();
    if (!s.list.length) return;
    seq = { i: 0, ...s };
    playAllBtn.textContent = "停止";
    playAllBtn.setAttribute("aria-pressed", "true");
    step();
  }
  function stopAll() {
    seq = null;
    halt();
    mark(null);
    if (playAllBtn) {
      playAllBtn.textContent = "本章连播";
      playAllBtn.setAttribute("aria-pressed", "false");
    }
  }

  audio.addEventListener("ended", () => finished(token, false));
  audio.addEventListener("error", () => { if (audio.getAttribute("src")) failed(token); });

  document.addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-audio]");
    if (!el) return;
    if (el === current && !audio.paused) { stopAll(); say(""); return; }
    if (seq) stopAll();
    say("");
    play(el);
  });
  if (playAllBtn) playAllBtn.addEventListener("click", () => {
    if (seq) { stopAll(); say(""); } else startAll();
  });
  gapBtns.forEach((b) => b.addEventListener("click", () => {
    gap = Number(b.dataset.gap);
    gapBtns.forEach((x) => x.setAttribute("aria-checked", String(x === b)));
  }));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && seq) { stopAll(); say(""); }
  });

  /* ---------------- search (index page) ---------------- */
  const q = $("#q"), results = $("#results");
  if (q && results) {
    const norm = (s) => (s || "").toLowerCase().replace(/[\\{}\s]/g, "");
    let index = null;
    const getIndex = () => index || (index = (window.HB_INDEX || []).map((e) => ({
      e, hay: [e.cn, e.en, e.id, e.cmd, e.tex, e.use, e.sp].map(norm).join("\u0001"),
      key: [e.cn, e.en, e.cmd].map(norm),
    })));
    const symImg = (s, tex) => s
      ? `<img class="m" src="m/${s.k}.svg" alt="" style="${s.w * 1.7 > 3.3 ? `font-size:${(3.3 / s.w).toFixed(3)}rem;` : ""}width:${s.w}em;height:${s.h}em;vertical-align:${s.v}em">`
      : `<code>${escapeHtml(tex)}</code>`;
    function escapeHtml(t) {
      return String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    }
    function run() {
      const v = norm(q.value);
      if (!v) { results.innerHTML = ""; return; }
      const hits = getIndex()
        .map((r) => {
          if (!r.hay.includes(v)) return null;
          const score = r.key.some((k) => k === v) ? 0 : r.key.some((k) => k.startsWith(v)) ? 1 : 2;
          return { r, score };
        })
        .filter(Boolean)
        .sort((a, b) => a.score - b.score)
        .slice(0, 40);
      results.innerHTML = hits.length
        ? hits.map(({ r: { e } }) => `<li><a href="${e.c}.html#${encodeURIComponent(e.id)}">
            <span class="rsym">${symImg(e.s, e.tex)}</span>
            <span class="rname"><span class="cn">${escapeHtml(e.cn || e.en)}</span>
              <span class="en" lang="en">${e.cn ? escapeHtml(e.en) : ""}</span></span>
            <span class="rch">${e.c}</span></a></li>`).join("")
        : `<li class="none">没有找到</li>`;
    }
    q.addEventListener("input", run);
    if (q.value) run();
  }
})();
