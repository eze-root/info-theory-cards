/* Mobile-first single-question self-test (quiz.html). */
(() => {
  "use strict";

  const DATA = window.HB_QUIZ || { bankReady: false, chapters: [], items: [] };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const PLAY_ICO =
    '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.2v9.6l7.4-4.8z"/></svg>';

  const MODE_LABELS = {
    name: "看名读音",
    meaning: "看含义选符号",
    symbol: "看符号读音",
  };
  const OPT_TAGS = ["A", "B", "C", "D"];

  const itemMap = new Map(DATA.items.map((it) => [it.id, it]));
  const chapMap = new Map(DATA.chapters.map((c) => [c.no, c]));

  function esc(t) {
    return String(t ?? "").replace(/[&<>"]/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
    }[c]));
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function symImg(s, opts = {}) {
    if (!s || !s.k) return '<span class="texfallback">?</span>';
    const alt = opts.alt != null ? esc(opts.alt) : "";
    const cls = opts.cls ? `m ${opts.cls}` : "m";
    if (opts.fluid) {
      const ar = `${Math.max(s.w, 0.2).toFixed(3)}/${Math.max(s.h, 0.2).toFixed(3)}`;
      return `<img class="${cls} fluid" src="m/${s.k}.svg" alt="${alt}" style="width:${s.w}em;aspect-ratio:${ar}">`;
    }
    return `<img class="${cls}" src="m/${s.k}.svg" alt="${alt}" style="width:${s.w}em;height:${s.h}em;vertical-align:${s.v}em">`;
  }

  const preloadedSvgs = new Set();
  function preloadRoundSvgs(queue) {
    const keys = new Set();
    queue.forEach((it) => {
      if (it.s && it.s.k) keys.add(it.s.k);
      if (Array.isArray(it.distractors)) {
        it.distractors.forEach((did) => {
          const d = itemMap.get(did);
          if (d && d.s && d.s.k) keys.add(d.s.k);
        });
      }
    });
    keys.forEach((k) => {
      if (preloadedSvgs.has(k)) return;
      preloadedSvgs.add(k);
      const im = new Image();
      im.src = `m/${k}.svg`;
    });
  }

  /* ---------------- audio: single shared <audio>, zero overlap ---------------- */
  const audio = new Audio();
  audio.preload = "none";
  let audioToken = 0;
  let audioBtn = null;

  function setAudioStatus(msg) {
    const el = $(".q-audio-status");
    if (el) el.textContent = msg || "";
  }

  function clearAudioMarks() {
    $$("[data-qaudio].is-playing").forEach((n) => n.classList.remove("is-playing"));
  }

  function haltAudio() {
    audioToken++;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    audioBtn = null;
    clearAudioMarks();
  }

  function playAudio(id, btn) {
    haltAudio();
    if (!id) return;
    const my = audioToken;
    audioBtn = btn || null;
    if (btn) {
      btn.classList.remove("is-missing");
      btn.classList.add("is-playing");
    }
    setAudioStatus("");
    audio.src = "audio/" + encodeURIComponent(id) + ".mp3";
    const p = audio.play();
    if (p && p.catch) {
      p.catch((err) => {
        if (my !== audioToken) return;
        clearAudioMarks();
        audioBtn = null;
        if (err && err.name === "NotAllowedError") {
          setAudioStatus("请轻触以播放");
          return;
        }
        if (btn) btn.classList.add("is-missing");
        setAudioStatus("音频暂缺");
      });
    }
  }

  audio.addEventListener("ended", () => {
    clearAudioMarks();
    audioBtn = null;
  });
  audio.addEventListener("error", () => {
    if (!audio.getAttribute("src")) return;
    if (audioBtn) audioBtn.classList.add("is-missing");
    clearAudioMarks();
    audioBtn = null;
    setAudioStatus("音频暂缺");
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) haltAudio();
  });
  window.addEventListener("pagehide", haltAudio);

  /* ---------------- URL parameter helpers ---------------- */
  function parseParams() {
    const sp = new URLSearchParams(location.search);
    let ch = (sp.get("chapter") || sp.get("c") || sp.get("ch") || "01").trim().toLowerCase();
    if (/^\d$/.test(ch)) ch = "0" + ch;
    if (ch !== "all" && !chapMap.has(ch)) {
      ch = chapMap.has("01") ? "01" : (DATA.chapters[0]?.no || "all");
    }

    let mode = (sp.get("mode") || sp.get("m") || "name").trim().toLowerCase();
    if (!MODE_LABELS[mode]) mode = "name";

    const rawCount = (sp.get("count") || sp.get("n") || "10").trim().toLowerCase();
    let count = 10;
    if (rawCount === "all") {
      count = "all";
    } else if (/^\d+$/.test(rawCount) && Number(rawCount) > 0) {
      count = Number(rawCount);
    }
    return { chapter: ch, mode, count };
  }

  function syncUrl() {
    try {
      const sp = new URLSearchParams();
      sp.set("chapter", state.chapter);
      sp.set("mode", state.mode);
      if (state.count === "all") sp.set("count", "all");
      else if (state.count !== 10) sp.set("count", String(state.count));
      const qs = sp.toString();
      const target = location.pathname + (qs ? "?" + qs : "");
      history.replaceState(null, "", target);
    } catch {
      // ignore on restricted origins
    }
  }

  /* ---------------- state ---------------- */
  const init = parseParams();
  const state = {
    chapter: init.chapter,
    mode: init.mode,
    count: init.count,
    retryOnly: false,
    queue: [],
    idx: 0,
    revealed: false,
    rated: false,
    answered: false,
    advancing: false,
    chosenId: null,
    currentOpts: [],
    goodCount: 0,
    missed: [],
  };

  /* ---------------- DOM references ---------------- */
  const chapterSel = $("#q-chapter");
  const modeBtns = $$("[data-mode]");
  const countBtns = $$("[data-count]");
  const countAllBtn = $("#q-count-all");
  const progEl = $("#q-progress");
  const barFill = $("#q-bar-fill");
  const backChapEl = $("#q-back-chap");
  const headLabelEl = $("#q-head-label");
  const stageEl = $("#q-stage");
  const summaryEl = $("#q-summary");

  function populateChapters() {
    if (!chapterSel) return;
    const opts = DATA.chapters.map(
      (c) => `<option value="${esc(c.no)}">${esc(c.no)} ${esc(c.cn)}（${c.count}）</option>`
    );
    opts.push(`<option value="all">全部十章（${DATA.items.length}）</option>`);
    chapterSel.innerHTML = opts.join("");
    chapterSel.value = state.chapter;
  }

  function updateControls() {
    if (chapterSel) chapterSel.value = state.chapter;
    modeBtns.forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.mode === state.mode));
    });
    if (countAllBtn) {
      countAllBtn.textContent = state.chapter === "all" ? "全部" : "整章";
    }
    countBtns.forEach((b) => {
      const want = b.dataset.count === "all" ? "all" : Number(b.dataset.count);
      b.setAttribute("aria-pressed", String(state.count === want));
    });
    if (backChapEl) {
      if (state.chapter !== "all" && chapMap.has(state.chapter)) {
        const c = chapMap.get(state.chapter);
        backChapEl.href = `${c.no}.html`;
        backChapEl.textContent = `${c.no} ${c.cn} · 点读`;
        backChapEl.hidden = false;
        if (headLabelEl) headLabelEl.hidden = true;
      } else {
        backChapEl.hidden = true;
        if (headLabelEl) headLabelEl.hidden = false;
      }
    }
  }

  function getPool(onlyIds = null) {
    let pool = onlyIds
      ? onlyIds.map((id) => itemMap.get(id)).filter(Boolean)
      : state.chapter === "all"
        ? DATA.items.slice()
        : DATA.items.filter((it) => it.c === state.chapter);

    if (state.mode === "meaning") {
      if (!DATA.bankReady) return [];
      pool = pool.filter(
        (it) =>
          it.clueHtml &&
          Array.isArray(it.distractors) &&
          it.distractors.length === 3 &&
          it.distractors.every((d) => itemMap.has(d))
      );
    }
    return pool;
  }

  function startRound(opts = {}) {
    haltAudio();
    const onlyIds = opts.onlyIds || null;
    state.retryOnly = Boolean(onlyIds);
    const pool = getPool(onlyIds);
    const shuffled = shuffle(pool);
    const limit =
      onlyIds || state.count === "all" ? shuffled.length : Math.min(state.count, shuffled.length);

    state.queue = shuffled.slice(0, limit);
    state.idx = 0;
    state.goodCount = 0;
    state.missed = [];
    preloadRoundSvgs(state.queue);
    if (document.activeElement && document.activeElement.closest && document.activeElement.closest(".q-controls")) {
      document.activeElement.blur();
    }
    updateControls();
    syncUrl();
    render();
  }

  function updateProgress(done = false) {
    const total = state.queue.length;
    if (!total) {
      if (progEl) progEl.textContent = "—";
      if (barFill) barFill.style.width = "0%";
      return;
    }
    if (done) {
      if (progEl) progEl.textContent = `${total} / ${total}`;
      if (barFill) barFill.style.width = "100%";
      return;
    }
    const cur = state.idx + 1;
    if (progEl) progEl.textContent = `${cur} / ${total}`;
    if (barFill) barFill.style.width = `${((cur - 1) / total) * 100}%`;
  }

  function audioButtonsHtml(item, replayLabel) {
    if (item.thetaUs) {
      return `
        <div class="q-accents">
          <button type="button" class="q-abtn" data-qaudio="${esc(item.id)}">
            <span class="q-abtn-tag">英音</span>
            <span class="ipa" lang="en-fonipa">${esc(item.ipa)}</span>
            <span class="q-abtn-ico">${PLAY_ICO}</span>
          </button>
          <button type="button" class="q-abtn" data-qaudio="${esc(item.thetaUs.audio)}">
            <span class="q-abtn-tag">美音</span>
            <span class="ipa" lang="en-fonipa">${esc(item.thetaUs.ipa)}</span>
            <span class="q-abtn-ico">${PLAY_ICO}</span>
          </button>
        </div>
        <p class="q-audio-status" aria-live="polite"></p>`;
    }
    return `
      <div class="q-audio-line">
        <button type="button" class="q-abtn" data-qaudio="${esc(item.id)}">
          <span class="q-abtn-ico">${PLAY_ICO}</span>
          <span>${esc(replayLabel)}</span>
        </button>
        <span class="q-audio-status" aria-live="polite"></span>
      </div>`;
  }

  /* ---------------- render active question or summary ---------------- */
  function render() {
    if (!stageEl || !summaryEl) return;

    if (!state.queue.length) {
      stageEl.hidden = false;
      summaryEl.hidden = true;
      stageEl.removeAttribute("data-item-id");
      stageEl.dataset.activeMode = state.mode;
      updateProgress(false);
      renderEmptyState();
      return;
    }

    if (state.idx >= state.queue.length) {
      haltAudio();
      stageEl.hidden = true;
      summaryEl.hidden = false;
      stageEl.removeAttribute("data-item-id");
      updateProgress(true);
      renderSummary();
      return;
    }

    const item = state.queue[state.idx];
    state.revealed = false;
    state.rated = false;
    state.answered = false;
    state.advancing = false;
    state.chosenId = null;

    stageEl.hidden = false;
    summaryEl.hidden = true;
    stageEl.setAttribute("data-item-id", item.id);
    stageEl.dataset.activeMode = state.mode;
    updateProgress(false);

    if (state.mode === "meaning") {
      renderMeaningQuestion(item);
    } else {
      renderPronunciationQuestion(item);
    }
  }

  function renderEmptyState() {
    const isMeaningPending = state.mode === "meaning" && !DATA.bankReady;
    stageEl.innerHTML = isMeaningPending
      ? `<div class="q-card q-empty">
           <p class="label sc" lang="en">meaning quiz</p>
           <h2>「看含义选符号」题库尚未就绪</h2>
           <p class="q-empty-desc">等待 <code>manuscript/quiz.json</code> 到位后自动启用，不随机拼凑可能歧义的干扰项。当前可先练习读音模式：</p>
           <div class="q-btn-row">
             <button type="button" class="q-btn primary" data-switch-mode="name">去练「看名读音」</button>
             <button type="button" class="q-btn secondary" data-switch-mode="symbol">去练「看符号读音」</button>
           </div>
         </div>`
      : `<div class="q-card q-empty">
           <h2>暂无可练习题目</h2>
           <p class="q-empty-desc">请切换其他章节或练习模式。</p>
         </div>`;
  }

  function renderPronunciationQuestion(item) {
    const isName = state.mode === "name";
    const badge = state.retryOnly ? '<span class="q-badge">再练重测</span>' : "";
    const promptMain = isName
      ? `<p class="q-en-prompt" lang="en">${esc(item.en)}</p>`
      : `<div class="q-sym-prompt">${symImg(item.s, { alt: "", fluid: true })}</div>`;
    const hint = isName ? "先自己读出英文名称，再点击听读音对照" : "先自己读出该符号，再点击听读音对照";

    stageEl.innerHTML = `
      <div class="q-card">
        <div class="q-card-head">
          <span class="label sc" lang="en">${isName ? "read aloud · name" : "read aloud · symbol"}</span>
          ${badge}
        </div>
        <div class="q-prompt">
          <div id="q-prompt-main">${promptMain}</div>
          <p class="q-hint" id="q-hint">${hint}</p>
        </div>
        <div id="q-reveal" class="q-reveal" hidden></div>
        <div class="q-actions" id="q-actions">
          <button type="button" id="q-listen" class="q-btn primary">${PLAY_ICO}<span>听读音</span></button>
        </div>
      </div>`;
  }

  function revealCurrent() {
    if (state.revealed || state.mode === "meaning") return;
    const item = state.queue[state.idx];
    if (!item) return;
    state.revealed = true;

    const hintEl = $("#q-hint");
    if (hintEl) hintEl.hidden = true;

    const revEl = $("#q-reveal");
    if (revEl) {
      const isName = state.mode === "name";
      const headBlock = isName
        ? `<div class="q-rev-row">
             <div class="q-rev-sym">${symImg(item.s, { alt: item.en, fluid: true })}</div>
             <div class="q-rev-text">
               <p class="q-cn">${esc(item.cn)}</p>
               ${item.thetaUs ? "" : `<p class="ipa" lang="en-fonipa">${esc(item.ipa)}</p>`}
             </div>
           </div>`
        : `<div class="q-rev-text q-rev-text-solo">
             <p class="q-name-pair"><span class="q-en" lang="en">${esc(item.en)}</span><span class="q-cn">${esc(item.cn)}</span></p>
             ${item.thetaUs ? "" : `<p class="ipa" lang="en-fonipa">${esc(item.ipa)}</p>`}
           </div>`;

      revEl.innerHTML = `
        ${headBlock}
        <p class="q-use">${item.useHtml}</p>
        ${audioButtonsHtml(item, "重听读音")}
      `;
      revEl.hidden = false;
    }

    const actionsEl = $("#q-actions");
    if (actionsEl) {
      actionsEl.innerHTML = `
        <div class="q-btn-row">
          <button type="button" id="q-again" class="q-btn secondary">再练</button>
          <button type="button" id="q-know" class="q-btn primary">会读</button>
        </div>`;
    }

    const firstAudioBtn = $(`#q-reveal [data-qaudio="${CSS.escape(item.id)}"]`);
    playAudio(item.id, firstAudioBtn);
  }

  function rateCurrent(known) {
    if (!state.revealed || state.rated || state.mode === "meaning") return;
    const item = state.queue[state.idx];
    if (!item) return;
    state.rated = true;
    haltAudio();
    if (known) state.goodCount++;
    else state.missed.push(item);
    state.idx++;
    render();
  }

  function renderMeaningQuestion(item) {
    const opts = shuffle([item.id, ...item.distractors])
      .map((id) => itemMap.get(id))
      .filter(Boolean);
    state.currentOpts = opts;
    const isWide = opts.some((o) => o.s && o.s.w > 4.2);
    const badge = state.retryOnly ? '<span class="q-badge">错题重练</span>' : "";

    const optsHtml = opts
      .map(
        (o, idx) => `
        <button type="button" class="q-opt" data-opt-id="${esc(o.id)}" aria-label="选项 ${OPT_TAGS[idx]}">
          <span class="q-opt-tag" aria-hidden="true">${OPT_TAGS[idx]}</span>
          <span class="q-opt-sym">${symImg(o.s, { alt: "", fluid: true })}</span>
        </button>`
      )
      .join("");

    stageEl.innerHTML = `
      <div class="q-card">
        <div class="q-card-head">
          <span class="label sc" lang="en">meaning · choose symbol</span>
          ${badge}
        </div>
        <p class="q-clue" id="q-clue">${item.clueHtml}</p>
        <div class="q-opts${isWide ? " is-wide" : ""}" role="group" aria-label="符号选项">
          ${optsHtml}
        </div>
        <div id="q-feedback" class="q-feedback" hidden></div>
      </div>`;
  }

  function answerOption(optId) {
    if (state.mode !== "meaning" || state.answered) return;
    const item = state.queue[state.idx];
    if (!item || !optId) return;

    state.answered = true;
    state.chosenId = optId;
    const isCorrect = optId === item.id;
    if (isCorrect) state.goodCount++;
    else state.missed.push(item);

    $$(".q-opt", stageEl).forEach((btn) => {
      btn.disabled = true;
      const oid = btn.dataset.optId;
      if (oid === item.id) btn.classList.add("is-correct");
      if (oid === optId) {
        btn.classList.add("is-chosen");
        if (!isCorrect) btn.classList.add("is-wrong");
      }
    });

    const isLast = state.idx + 1 >= state.queue.length;
    const fbEl = $("#q-feedback");
    if (fbEl) {
      fbEl.innerHTML = `
        <p class="q-verdict ${isCorrect ? "ok" : "bad"}">${isCorrect ? "答对了" : "答错了 · 正确符号如下"}</p>
        <div class="q-fb-body">
          <div class="q-fb-sym">${symImg(item.s, { alt: item.en, fluid: true })}</div>
          <div class="q-fb-info">
            <p class="q-name-pair"><span class="q-cn">${esc(item.cn)}</span><span class="q-en" lang="en">${esc(item.en)}</span></p>
            ${item.thetaUs ? "" : `<p class="ipa" lang="en-fonipa">${esc(item.ipa)}</p>`}
            <p class="q-use">${item.useHtml}</p>
          </div>
        </div>
        ${audioButtonsHtml(item, "听读音")}
        <div class="q-actions">
          <button type="button" id="q-next" class="q-btn primary">${isLast ? "查看结算" : "下一题"}</button>
        </div>`;
      fbEl.hidden = false;
    }
  }

  function goNext() {
    if (state.mode !== "meaning" || !state.answered || state.advancing) return;
    state.advancing = true;
    haltAudio();
    state.idx++;
    render();
  }

  /* ---------------- summary ---------------- */
  function renderSummary() {
    const total = state.queue.length;
    const good = state.goodCount;
    const missCount = state.missed.length;
    const isMeaning = state.mode === "meaning";

    const heading = isMeaning ? "本轮选择正确" : "本轮读音自评";
    const bigStat = isMeaning ? `答对 ${good} / ${total}` : `会读 ${good} / ${total}`;
    const pct = total ? Math.round((good / total) * 100) : 0;
    const subStat = isMeaning
      ? missCount
        ? `正确率 ${pct}% · 答错 ${missCount} 项`
        : `正确率 100% · 全部答对`
      : missCount
        ? `待再练 ${missCount} 项`
        : `本轮全部会读`;
    const retryLabel = isMeaning ? `只重练错题（${missCount}）` : `只重练再练项（${missCount}）`;

    const otherModes = Object.keys(MODE_LABELS).filter((m) => m !== state.mode);
    const modeBtnsHtml = otherModes
      .map(
        (m) =>
          `<button type="button" class="q-btn ghost" data-switch-mode="${m}">换模式：${MODE_LABELS[m]}</button>`
      )
      .join("");

    const missedHtml = missCount
      ? `<div class="q-missed-wrap">
           <h3 class="rule-head"><span>${isMeaning ? "本轮错题" : "待再练项"}</span><span class="sc" lang="en">${missCount} ${missCount === 1 ? "item" : "items"}</span></h3>
           <ol class="q-missed">
             ${state.missed
               .map(
                 (it) => `
               <li>
                 <span class="q-msym">${symImg(it.s, { alt: it.en, fluid: true })}</span>
                 <span class="q-mname">
                   <span class="q-m1"><span class="q-cn">${esc(it.cn)}</span> <span class="q-en" lang="en">${esc(it.en)}</span></span>
                   <span class="ipa" lang="en-fonipa">${esc(it.ipa)}${it.thetaUs ? ` · 美 ${esc(it.thetaUs.ipa)}` : ""}</span>
                 </span>
                 <span class="q-mplay">
                   <button type="button" class="play" data-qaudio="${esc(it.id)}" aria-label="朗读 ${esc(it.en)}">${PLAY_ICO}</button>
                 </span>
               </li>`
               )
               .join("")}
           </ol>
         </div>`
      : "";

    const chapReturn =
      state.chapter !== "all" && chapMap.has(state.chapter)
        ? `<a href="${esc(state.chapter)}.html">返回 ${esc(state.chapter)} ${esc(chapMap.get(state.chapter).cn)}</a>`
        : "";

    summaryEl.innerHTML = `
      <div class="q-card q-sum-card">
        <p class="label sc" lang="en">${isMeaning ? "summary · multiple choice" : "summary · self-evaluation"}</p>
        <h2 class="q-sum-title">${heading}</h2>
        <p class="q-sum-score">${bigStat}</p>
        <p class="q-sum-sub">${subStat}</p>
        <div class="q-sum-actions">
          ${missCount ? `<button type="button" id="q-retry-missed" class="q-btn primary">${retryLabel}</button>` : ""}
          <button type="button" id="q-again-round" class="q-btn ${missCount ? "secondary" : "primary"}">再来一轮</button>
        </div>
        <div class="q-sum-modes">${modeBtnsHtml}</div>
        ${missedHtml}
        <nav class="q-sum-nav">
          ${chapReturn}
          <a href="index.html">返回首页</a>
        </nav>
      </div>`;
  }

  /* ---------------- event delegation ---------------- */
  if (chapterSel) {
    chapterSel.addEventListener("change", () => {
      state.chapter = chapterSel.value;
      startRound();
    });
  }

  modeBtns.forEach((b) => {
    b.addEventListener("click", () => {
      const m = b.dataset.mode;
      if (!MODE_LABELS[m] || m === state.mode) return;
      state.mode = m;
      startRound();
    });
  });

  countBtns.forEach((b) => {
    b.addEventListener("click", () => {
      const c = b.dataset.count === "all" ? "all" : Number(b.dataset.count);
      if (c === state.count && !state.retryOnly) return;
      state.count = c;
      startRound();
    });
  });

  document.addEventListener("click", (ev) => {
    const audioEl = ev.target.closest("[data-qaudio]");
    if (audioEl) {
      playAudio(audioEl.dataset.qaudio, audioEl);
      return;
    }
    const switchBtn = ev.target.closest("[data-switch-mode]");
    if (switchBtn) {
      const m = switchBtn.dataset.switchMode;
      if (MODE_LABELS[m]) {
        state.mode = m;
        startRound();
      }
      return;
    }
    if (ev.target.closest("#q-listen")) {
      revealCurrent();
      return;
    }
    if (ev.target.closest("#q-again")) {
      rateCurrent(false);
      return;
    }
    if (ev.target.closest("#q-know")) {
      rateCurrent(true);
      return;
    }
    const optBtn = ev.target.closest(".q-opt");
    if (optBtn && !optBtn.disabled) {
      answerOption(optBtn.dataset.optId);
      return;
    }
    if (ev.target.closest("#q-next")) {
      goNext();
      return;
    }
    if (ev.target.closest("#q-retry-missed")) {
      const ids = state.missed.map((x) => x.id);
      if (ids.length) startRound({ onlyIds: ids });
      return;
    }
    if (ev.target.closest("#q-again-round")) {
      startRound();
      return;
    }
  });

  /* ---------------- keyboard shortcuts ---------------- */
  document.addEventListener("keydown", (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const tag = ev.target && ev.target.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    if (!state.queue.length || state.idx >= state.queue.length) return;

    const onInteractive = Boolean(ev.target && ev.target.closest("button, a"));
    const k = ev.key;

    if (state.mode === "meaning") {
      if (!state.answered) {
        const idxMap = { "1": 0, "2": 1, "3": 2, "4": 3, a: 0, b: 1, c: 2, d: 3, A: 0, B: 1, C: 2, D: 3 };
        if (k in idxMap && state.currentOpts[idxMap[k]]) {
          ev.preventDefault();
          answerOption(state.currentOpts[idxMap[k]].id);
        }
      } else {
        if (k === "r" || k === "R") {
          ev.preventDefault();
          const item = state.queue[state.idx];
          if (item) playAudio(item.id, $(`#q-feedback [data-qaudio="${CSS.escape(item.id)}"]`));
        } else if (k === "ArrowRight" || (!onInteractive && (k === "Enter" || k === " "))) {
          ev.preventDefault();
          goNext();
        }
      }
      return;
    }

    // Pronunciation modes (name / symbol)
    if (!state.revealed) {
      if (!onInteractive && (k === " " || k === "Enter")) {
        ev.preventDefault();
        revealCurrent();
      }
    } else {
      if (k === "r" || k === "R") {
        ev.preventDefault();
        const item = state.queue[state.idx];
        if (item) playAudio(item.id, $(`#q-reveal [data-qaudio="${CSS.escape(item.id)}"]`));
      } else if (k === "1" || k === "ArrowLeft") {
        ev.preventDefault();
        rateCurrent(false);
      } else if (k === "2" || k === "ArrowRight" || (!onInteractive && k === "Enter")) {
        ev.preventDefault();
        rateCurrent(true);
      }
    }
  });

  populateChapters();
  startRound();
})();
