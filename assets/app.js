/* Point-and-listen player: one <audio>, never overlapping. */
(() => {
  "use strict";
  const audio = new Audio();
  audio.preload = "none";
  const rows = [...document.querySelectorAll(".row")];
  const playAllBtn = document.getElementById("playall");
  const statusEl = document.getElementById("status");
  const gapBtns = [...document.querySelectorAll("[data-gap]")];

  let current = null;     // element being played
  let seq = null;         // {i} while play-all is running
  let gapTimer = 0;
  let gap = 2;
  let token = 0;          // invalidates stale callbacks

  const say = (t) => { statusEl.textContent = t; };

  function mark(el, cls) {
    document.querySelectorAll(".is-playing, .is-waiting").forEach((n) => {
      n.classList.remove("is-playing", "is-waiting");
    });
    if (el && cls) el.classList.add(cls);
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
    return my;
  }

  let failedTok = -1;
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
    if (next >= rows.length) { stopAll(); say(""); return; }
    // follow-along gap: the row just heard stays marked as "your turn"
    mark(current, "is-waiting");
    gapTimer = setTimeout(() => {
      if (my !== token || !seq) return;
      seq.i = next;
      step();
    }, missing ? 400 : gap * 1000);
  }

  function step() {
    const el = rows[seq.i];
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    say(`${seq.i + 1} / ${rows.length}`);
    play(el);
  }

  function startAll() {
    seq = { i: 0 };
    playAllBtn.textContent = "停止";
    playAllBtn.setAttribute("aria-pressed", "true");
    document.body.classList.add("in-seq");
    step();
  }

  function stopAll() {
    seq = null;
    halt();
    mark(null);
    playAllBtn.textContent = "全部连播";
    playAllBtn.setAttribute("aria-pressed", "false");
    document.body.classList.remove("in-seq");
  }

  audio.addEventListener("ended", () => finished(token, false));
  audio.addEventListener("error", () => { if (audio.getAttribute("src")) failed(token); });

  document.addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-audio]");
    if (!el) return;
    // tapping the row that is sounding stops it
    if (el === current && !audio.paused) { stopAll(); say(""); return; }
    if (seq) stopAll();
    say("");
    play(el);
  });

  playAllBtn.addEventListener("click", () => {
    if (seq) { stopAll(); say(""); } else startAll();
  });

  gapBtns.forEach((b) => b.addEventListener("click", () => {
    gap = Number(b.dataset.gap);
    gapBtns.forEach((x) => x.setAttribute("aria-checked", String(x === b)));
  }));

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && seq) { stopAll(); say(""); }
  });
})();
