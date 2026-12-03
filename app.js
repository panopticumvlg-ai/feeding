(function () {
  "use strict";

  var STORE = "feed-plan-v4";
  var THEME = "feed-plan-theme";

  var DEFAULT = {
    goal: 960,
    // Реальный режим: ночное в 02:00, дальше каждые 3 часа с 05:30.
    feeds: [
      { id: "f1", time: "02:00", ml: 120, kind: "Смесь", side: "ночное", done: false },
      { id: "f2", time: "05:30", ml: 120, kind: "Смесь", side: "", done: false },
      { id: "f3", time: "08:30", ml: 120, kind: "Смесь", side: "", done: false },
      { id: "f4", time: "11:30", ml: 120, kind: "Смесь", side: "", done: false },
      { id: "f5", time: "14:30", ml: 120, kind: "Смесь", side: "", done: false },
      { id: "f6", time: "17:30", ml: 120, kind: "Смесь", side: "", done: false },
      { id: "f7", time: "20:30", ml: 120, kind: "Смесь", side: "", done: false },
      { id: "f8", time: "23:30", ml: 120, kind: "Смесь", side: "", done: false }
    ]
  };

  /* ---------- helpers ---------- */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function toMin(t) { var p = String(t || "00:00").split(":"); return (+p[0] || 0) * 60 + (+p[1] || 0); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function hm(m) { m = ((m % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ":" + pad(m % 60); }
  function dur(m) {
    m = Math.max(0, Math.round(m));
    var h = Math.floor(m / 60), r = m % 60;
    if (h && r) return h + " ч " + r + " мин";
    if (h) return h + " ч";
    return r + " мин";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function isNight(f) { var m = toMin(f.time); return m < 300 || m >= 1290; }
  function clampMl(v) {
    if (!isFinite(v) || v <= 0) return null;
    return Math.max(10, Math.min(400, Math.round(v)));
  }
  function nowMin() { var d = new Date(); return d.getHours() * 60 + d.getMinutes(); }

  /* ---------- state ---------- */
  function load() {
    try {
      var raw = localStorage.getItem(STORE);
      if (!raw) return clone(DEFAULT);
      var p = JSON.parse(raw);
      if (!p || !Array.isArray(p.feeds)) return clone(DEFAULT);
      p.goal = Math.max(300, Math.min(1800, +p.goal || DEFAULT.goal));
      p.feeds = p.feeds.filter(function (f) { return f && f.time; }).map(function (f) {
        return {
          id: String(f.id || "u" + Math.random().toString(36).slice(2, 8)),
          time: /^\d{2}:\d{2}$/.test(f.time) ? f.time : "12:00",
          ml: clampMl(+f.ml) || 120,
          kind: f.kind || "Смесь",
          side: String(f.side || "").slice(0, 40),
          done: !!f.done
        };
      });
      if (!p.feeds.length) p.feeds = clone(DEFAULT.feeds);
      return p;
    } catch (e) { return clone(DEFAULT); }
  }

  function dayKey(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }

  var state = load();

  // Старый встроенный график не совпадал с реальным режимом — один раз
  // подставляем новый, сохраняя отметки тех кормлений, что совпали по времени.
  if (!state.plan2) {
    var keep = {};
    state.feeds.forEach(function (f) { if (f.done) keep[f.time] = true; });
    state.feeds = clone(DEFAULT.feeds);
    state.feeds.forEach(function (f) { if (keep[f.time]) f.done = true; });
    state.plan2 = true;
    save();
  }

  var editingId = null;
  var lastNextId = null;

  // новый день — снимаем отметки, план и дозы остаются
  (function rollover() {
    var today = dayKey(new Date());
    if (state.day && state.day !== today) {
      state.feeds.forEach(function (f) { f.done = false; });
      state.day = today;
      save();
      return;
    }
    state.day = today;
    save();
  })();

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) {}
    if (window.__flashSave) window.__flashSave();
  }
  function sorted() { return state.feeds.slice().sort(function (a, b) { return toMin(a.time) - toMin(b.time); }); }
  function byId(id) { for (var i = 0; i < state.feeds.length; i++) if (state.feeds[i].id === id) return state.feeds[i]; return null; }

  /* ---------- toast ---------- */
  var toastEl = document.getElementById("toast"), toastT = 0;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastT);
    toastT = setTimeout(function () { toastEl.classList.remove("show"); }, 2200);
  }

  /* ---------- render: timeline ---------- */
  var timeline = document.getElementById("timeline");

  var GROUPS = [
    { label: "Ночь · 00:00 — 06:00", test: function (m) { return m < 360; } },
    { label: "Утро · 06:00 — 12:00", test: function (m) { return m >= 360 && m < 720; } },
    { label: "День · 12:00 — 17:00", test: function (m) { return m >= 720 && m < 1020; } },
    { label: "Вечер · 17:00 — 22:00", test: function (m) { return m >= 1020 && m < 1320; } },
    { label: "Поздний вечер · 22:00 — 24:00", test: function (m) { return m >= 1320; } }
  ];

  function render() {
    renderTimeline();
    renderSummary();
    renderNext();
  }

  function renderTimeline() {
    var list = sorted();
    var nm = nowMin();
    if (!list.length) {
      timeline.innerHTML = '<div class="empty">Пока нет кормлений. Нажмите «Добавить кормление».</div>';
      return;
    }
    var html = "", placed = false;
    GROUPS.forEach(function (g) {
      var items = list.filter(function (f) { return g.test(toMin(f.time)); });
      if (!items.length) return;
      html += '<div class="group"><p class="grouplabel">' + g.label + '</p><div class="rows">';
      items.forEach(function (f) {
        if (!placed && g.test(nm) && toMin(f.time) > nm) { html += nowMarker(nm); placed = true; }
        html += feedRow(f, list);
      });
      if (!placed && g.test(nm)) { html += nowMarker(nm); placed = true; }
      html += "</div></div>";
    });
    timeline.innerHTML = html;
  }

  function nowMarker(nm) {
    return '<div class="nowline" aria-hidden="true"><div class="bar"><span class="rule"></span></div>' +
      '<div class="lbl">Сейчас · ' + hm(nm) + "</div></div>";
  }

  function feedRow(f, list) {
    var night = isNight(f);
    var idx = list.indexOf(f);
    var gap = idx > 0 ? toMin(f.time) - toMin(list[idx - 1].time) : null;
    var gapNote = (typeof gap === "number" && gap > 0 && gap < 600) ? '<span class="gapnote">+' + dur(gap) + "</span>" : "";
    var side = f.side ? '<span class="note">' + esc(f.side) + "</span>" : "";

    var volHtml = (editingId === f.id)
      ? '<span class="vol-edit"><input type="number" min="10" max="400" step="10" inputmode="numeric" value="' + (+f.ml || 0) +
        '" aria-label="Объём в мл"><button type="button" data-act="save">OK</button>' +
        '<button type="button" class="ghost" data-act="saveAll">всем</button></span>'
      : '<button class="vol" type="button" data-act="edit" aria-label="Изменить объём">' + (+f.ml || 0) + "<em>мл</em></button>";

    return '<div class="feed" data-id="' + f.id + '" data-done="' + (f.done ? 1 : 0) + '" data-night="' + (night ? 1 : 0) + '">' +
      '<div class="t"><b>' + esc(f.time) + "</b><small>" + (f.done ? "готово" : (night ? "ночь" : "план")) + "</small></div>" +
      '<div class="dot"><i></i></div>' +
      '<div class="card">' + volHtml +
        '<div class="meta"><span class="kind">' + esc(f.kind) + "</span>" +
          (side || gapNote ? '<span class="note">' + (side ? esc(f.side) : "") + (side && gapNote ? " · " : "") +
            (gapNote ? "+" + dur(gap) : "") + "</span>" : "") +
        "</div>" +
        '<button class="mark" type="button" data-act="toggle" aria-pressed="' + (f.done ? "true" : "false") + '" aria-label="' +
        (f.done ? "Снять отметку " + esc(f.time) : "Отметить кормление " + esc(f.time)) + '">' +
        (f.done ? "✓" : "Отметить") + "</button>" +
      "</div></div>";
  }

  /* ---------- render: summary ---------- */
  var C = 2 * Math.PI * 31;

  function renderSummary() {
    var done = state.feeds.filter(function (f) { return f.done; });
    var ml = done.reduce(function (s, f) { return s + (+f.ml || 0); }, 0);
    var totalMl = state.feeds.reduce(function (s, f) { return s + (+f.ml || 0); }, 0);
    var nightDone = done.filter(isNight).length;
    var list = sorted(), gaps = [];
    list.forEach(function (f, i) { if (i) gaps.push(toMin(f.time) - toMin(list[i - 1].time)); });
    var avg = gaps.length ? gaps.reduce(function (a, b) { return a + b; }, 0) / gaps.length : 0;

    document.getElementById("statFeeds").textContent = done.length + "/" + state.feeds.length;
    document.getElementById("statMl").textContent = ml;
    document.getElementById("statNight").textContent = nightDone;
    document.getElementById("statGap").textContent = gaps.length ? (avg / 60).toFixed(1).replace(".", ",") + " ч" : "—";
    document.getElementById("summaryLine").textContent = totalMl + " мл · " + state.feeds.length + " кормлений";
    document.getElementById("planLine").textContent = "из " + state.goal + " мл";

    var pct = state.goal > 0 ? Math.min(1, ml / state.goal) : 0;
    var arc = document.getElementById("ringArc");
    arc.style.strokeDasharray = C.toFixed(1);
    arc.style.strokeDashoffset = (C * (1 - pct)).toFixed(1);
    document.getElementById("ringPct").textContent = Math.round(pct * 100) + "%";
    document.getElementById("ringMl").textContent = ml + " мл";
    document.getElementById("ringLeft").textContent = pct >= 1
      ? "цель выполнена" + (ml > state.goal ? " · +" + (ml - state.goal) + " мл" : "")
      : "осталось " + (state.goal - ml) + " мл";
    document.getElementById("goalVal").textContent = state.goal;

    renderTrack(list);
  }

  function renderTrack(list) {
    var html = '<div class="rail"></div>';
    [0, 360, 720, 1080, 1440].forEach(function (m) {
      html += '<span class="tick" style="left:' + (m / 1440 * 100) + '%"></span>';
      if (m % 720 === 0) html += '<span class="lab" style="left:' + (m / 1440 * 100) + '%">' + (m === 1440 ? "24" : pad(m / 60)) + "</span>";
    });
    list.forEach(function (f) {
      var x = Math.min(100, Math.max(0, toMin(f.time) / 1440 * 100));
      html += '<span class="pt' + (f.done ? " on" : "") + '" style="left:' + x.toFixed(2) + '%"></span>';
    });
    var nm = nowMin() / 1440 * 100;
    html += '<span class="tick" style="left:' + nm.toFixed(2) + '%;background:var(--now);height:16px;top:11px"></span>';
    document.getElementById("track").innerHTML = html;
  }

  /* ---------- render: next feed ---------- */
  function upcomingFeed() {
    var list = sorted(), nm = nowMin();
    if (!list.length) return null;
    for (var i = 0; i < list.length; i++) if (toMin(list[i].time) > nm) return { feed: list[i], tomorrow: false };
    return { feed: list[0], tomorrow: true };
  }

  function renderNext() {
    var up = upcomingFeed();
    var card = document.getElementById("nextCard");
    var btn = document.getElementById("ncMark");
    if (!up) {
      document.getElementById("ncTime").textContent = "—";
      document.getElementById("ncCd").textContent = "пусто";
      document.getElementById("ncMl").textContent = "";
      document.getElementById("ncKind").textContent = "";
      card.querySelector(".nc-label").textContent = "График пуст";
      btn.disabled = true;
      btn.textContent = "Нет кормлений";
      return;
    }
    var nm = nowMin();
    var target = toMin(up.feed.time) + (up.tomorrow ? 1440 : 0);
    var diff = target - nm;
    document.getElementById("ncTime").textContent = up.feed.time;
    document.getElementById("ncCd").textContent = up.tomorrow ? "завтра" : (diff <= 0 ? "сейчас" : "через " + dur(diff));
    document.getElementById("ncMl").textContent = (+up.feed.ml || 0) + " мл";
    document.getElementById("ncKind").textContent = up.feed.kind + (up.feed.side ? " · " + up.feed.side : "");
    card.querySelector(".nc-label").textContent = "Следующее кормление";

    btn.disabled = false;
    btn.setAttribute("data-done", up.feed.done ? "1" : "0");
    btn.textContent = up.feed.done ? "✓ Покормлен" : "Покормил · " + (+up.feed.ml || 0) + " мл";
    lastNextId = up.feed.id;
  }

  /* ---------- events: timeline ---------- */
  timeline.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-act]");
    if (!btn) return;
    var row = btn.closest(".feed");
    var id = row && row.getAttribute("data-id");
    var act = btn.getAttribute("data-act");

    if (act === "toggle") {
      var f = byId(id);
      if (f) {
        f.done = !f.done;
        save(); render();
        if (navigator.vibrate) try { navigator.vibrate(12); } catch (err) {}
        toast(f.done ? "Отмечено: " + f.time + " · " + f.ml + " мл" : "Отметка снята · " + f.time);
      }
      return;
    }
    if (act === "edit") {
      editingId = id; render();
      setTimeout(function () {
        var inp = timeline.querySelector(".vol-edit input");
        if (inp) { inp.focus(); inp.select(); }
      }, 0);
      return;
    }
    if (act === "save" || act === "saveAll") commitVolume(row, act === "saveAll");
  });

  timeline.addEventListener("keydown", function (e) {
    var inp = e.target.closest(".vol-edit input");
    if (!inp) return;
    if (e.key === "Enter") { e.preventDefault(); commitVolume(inp.closest(".feed"), false); }
    if (e.key === "Escape") { e.preventDefault(); editingId = null; render(); }
  });

  document.addEventListener("pointerdown", function (e) {
    if (editingId === null) return;
    if (e.target.closest(".vol-edit, .vol")) return;
    var row = timeline.querySelector('.feed[data-id="' + editingId + '"]');
    if (row && row.querySelector(".vol-edit")) commitVolume(row, false);
  }, true);

  function commitVolume(row, applyAll) {
    if (!row) return;
    var id = row.getAttribute("data-id");
    var inp = row.querySelector(".vol-edit input");
    var val = clampMl(inp ? parseInt(inp.value, 10) : NaN);
    if (val === null) { if (inp) inp.focus(); return; }
    state.feeds.forEach(function (f) { if (f.id === id || applyAll) f.ml = val; });
    editingId = null;
    save(); render();
    toast(applyAll ? "Доза " + val + " мл у всех кормлений" : "Доза " + val + " мл");
  }

  /* ---------- events: next-card button ---------- */
  document.getElementById("ncMark").addEventListener("click", function () {
    if (!lastNextId) return;
    var f = byId(lastNextId);
    if (!f) return;
    f.done = !f.done;
    save(); render();
    if (navigator.vibrate) try { navigator.vibrate(12); } catch (err) {}
    toast(f.done ? "Отмечено: " + f.time + " · " + f.ml + " мл" : "Отметка снята");
  });

  /* ---------- events: goal ---------- */
  function setGoal(d) {
    state.goal = Math.max(300, Math.min(1800, state.goal + d));
    save(); render();
  }
  document.getElementById("goalPlus").addEventListener("click", function () { setGoal(30); });
  document.getElementById("goalMinus").addEventListener("click", function () { setGoal(-30); });

  /* ---------- sheet ---------- */
  var sheet = document.getElementById("sheet"), scrim = document.getElementById("scrim");
  var addBtn = document.getElementById("addToggle");
  var sheetFromHistory = false;

  function openSheet(force) {
    var open = force === undefined ? !sheet.classList.contains("open") : force;
    var wasOpen = sheet.classList.contains("open");
    sheet.classList.toggle("open", open);
    scrim.classList.toggle("open", open);
    document.body.style.overflow = open ? "hidden" : "";
    // кнопка «Назад» на Android закрывает шторку, а не выходит из приложения
    if (open && !wasOpen && !sheetFromHistory) {
      try { history.pushState({ sheet: 1 }, ""); sheetFromHistory = true; } catch (e) {}
    }
    if (!open && wasOpen && sheetFromHistory) {
      sheetFromHistory = false;
      if (history.state && history.state.sheet) { try { history.back(); } catch (e) {} }
    }
    if (open) {
      var t = document.getElementById("fTime");
      t.value = hm(nowMin());
      setTimeout(function () {
        t.focus();
        // подсказка, чтобы поле не пряталось под клавиатурой
        try { t.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) {}
      }, 240);
    }
  }
  window.addEventListener("popstate", function () {
    if (sheet.classList.contains("open")) {
      sheetFromHistory = false;
      openSheet(false);
    }
  });
  addBtn.addEventListener("click", function () { openSheet(true); });
  scrim.addEventListener("click", function () { openSheet(false); planClose(); });
  document.getElementById("cancelAdd").addEventListener("click", function () { openSheet(false); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && sheet.classList.contains("open")) openSheet(false);
  });

  document.getElementById("addForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var time = document.getElementById("fTime").value || hm(nowMin());
    var ml = clampMl(parseInt(document.getElementById("fMl").value, 10));
    if (ml === null) { document.getElementById("fMl").focus(); return; }
    state.feeds.push({
      id: "u" + Date.now(),
      time: time,
      ml: ml,
      kind: document.getElementById("fKind").value,
      side: document.getElementById("fSide").value.trim(),
      done: false
    });
    save(); render(); openSheet(false);
    this.reset();
    document.getElementById("fMl").value = 120;
    document.getElementById("fSide").value = "";
    toast("Добавлено: " + time + " · " + ml + " мл");
  });


  /* ---------- редактор графика ---------- */
  var sheetPlan = document.getElementById("sheetPlan");
  var planListEl = document.getElementById("planList");
  var planRows = [];

  function planOpen() {
    planRows = sorted().map(function (f) {
      return { time: f.time, ml: +f.ml || 120, done: !!f.done };
    });
    document.getElementById("planStep").value = 180;
    document.getElementById("planMl").value = planRows.length ? planRows[0].ml : 120;
    planRender();
    sheetPlan.classList.add("open");
    scrim.classList.add("open");
    document.body.style.overflow = "hidden";
  }

  function planClose() {
    sheetPlan.classList.remove("open");
    scrim.classList.remove("open");
    document.body.style.overflow = "";
  }

  function planRender() {
    planListEl.innerHTML = planRows.length
      ? planRows.map(function (r, i) {
          return '<div class="planrow" data-i="' + i + '">' +
            '<input type="time" value="' + r.time + '" aria-label="Время кормления">' +
            '<input type="number" min="10" max="400" step="10" inputmode="numeric" value="' + r.ml +
            '" aria-label="Объём в мл">' +
            '<button class="del" type="button" data-del="' + i + '" aria-label="Удалить время">×</button>' +
            "</div>";
        }).join("")
      : '<p class="planhint">Пока пусто — нажми «Добавить время».</p>';
  }

  planListEl.addEventListener("input", function (e) {
    var row = e.target.closest(".planrow");
    if (!row) return;
    var i = +row.getAttribute("data-i");
    var inputs = row.querySelectorAll("input");
    if (inputs[0].value) planRows[i].time = inputs[0].value;
    var ml = clampMl(parseInt(inputs[1].value, 10));
    if (ml !== null) planRows[i].ml = ml;
  });

  planListEl.addEventListener("click", function (e) {
    var b = e.target.closest("[data-del]");
    if (!b) return;
    planRows.splice(+b.getAttribute("data-del"), 1);
    planRender();
  });

  document.getElementById("planAdd").addEventListener("click", function () {
    var ml = clampMl(parseInt(document.getElementById("planMl").value, 10)) || 120;
    planRows.push({ time: hm(nowMin()), ml: ml, done: false });
    planRender();
  });

  // Сетка от первого времени: шаг в минутах, пока сутки не замкнутся.
  document.getElementById("planFill").addEventListener("click", function () {
    var step = Math.max(30, Math.min(720, parseInt(document.getElementById("planStep").value, 10) || 180));
    var ml = clampMl(parseInt(document.getElementById("planMl").value, 10)) || 120;
    var start = planRows.length ? toMin(planRows[0].time) : nowMin();
    var out = [];
    for (var t2 = 0; t2 < 1440; t2 += step) {
      out.push({ time: hm(start + t2), ml: ml, done: false });
      if (out.length >= 24) break;
    }
    planRows = out;
    planRender();
    toast("Сетка: " + out.length + " кормлений по " + step + " мин");
  });

  document.getElementById("planSave").addEventListener("click", function () {
    if (!planRows.length) { toast("Нужно хотя бы одно время"); return; }
    var prev = {};
    state.feeds.forEach(function (f) { prev[f.time] = f; });
    state.feeds = planRows.map(function (r, i) {
      var old = prev[r.time];
      return {
        id: old ? old.id : "u" + Date.now() + i,
        time: r.time,
        ml: clampMl(r.ml) || 120,
        kind: old ? old.kind : "Смесь",
        side: old ? old.side : "",
        done: old ? old.done : false
      };
    });
    save(); render(); planClose();
    toast("График сохранён · " + state.feeds.length + " кормлений");
  });

  document.getElementById("planCancel").addEventListener("click", planClose);
  document.getElementById("optSchedule").addEventListener("click", function () {
    openSheet(false);
    planOpen();
  });

  document.getElementById("optReset").addEventListener("click", function () {
    if (!confirm("Вернуть базовый график и дозу 120 мл?")) return;
    state = clone(DEFAULT);
    save(); render(); openSheet(false);
    toast("График сброшен");
  });

  /* ---------- голосовые команды ---------- */
  var micBtn = document.getElementById("micBtn");
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var recog = null, listening = false;

  // Числа берём цифрами; основных словесных форм хватает для «сто двадцать».
  function vNum(text) {
    var m = text.match(/(\d{2,3})/);
    if (m) return +m[1];
    var words = { "сто двадцать": 120, "сто сорок": 140, "сто пятьдесят": 150,
                  "сто": 100, "девяносто": 90, "восемьдесят": 80,
                  "семьдесят": 70, "шестьдесят": 60, "пятьдесят": 50 };
    for (var k in words) if (text.indexOf(k) >= 0) return words[k];
    return null;
  }

  function voiceSay(txt) { toast("🎙 " + txt); }

  function voiceCommand(raw) {
    var s = String(raw || "").toLowerCase().replace(/ё/g, "е").trim();
    if (!s) return;
    var up = upcomingFeed();

    if (/(покорм|кормил)/.test(s)) {
      if (!up) { voiceSay("график пуст"); return; }
      var ml = clampMl(vNum(s));
      if (ml) up.feed.ml = ml;
      up.feed.done = true;
      save(); render();
      voiceSay("отмечено " + up.feed.time + " · " + up.feed.ml + " мл");
      return;
    }
    if (/(добав|запиши)/.test(s)) {
      var ml2 = clampMl(vNum(s)) || 120;
      state.feeds.push({ id: "v" + Date.now(), time: hm(nowMin()), ml: ml2,
                         kind: "Смесь", side: "голосом", done: false });
      save(); render();
      voiceSay("добавлено " + hm(nowMin()) + " · " + ml2 + " мл");
      return;
    }
    if (/(следующ|когда)/.test(s)) {
      if (!up) { voiceSay("график пуст"); return; }
      var left = toMin(up.feed.time) + (up.tomorrow ? 1440 : 0) - nowMin();
      voiceSay(up.feed.time + " · через " + dur(left));
      return;
    }
    if (/(темен|темн|ночн)/.test(s)) { applyTheme("dark"); voiceSay("темная тема"); return; }
    if (/светл/.test(s)) { applyTheme("light"); voiceSay("светлая тема"); return; }
    if (/(сними|отмени|убери)/.test(s)) {
      var done = sorted().filter(function (f) { return f.done; });
      if (!done.length) { voiceSay("нечего снимать"); return; }
      var last = done[done.length - 1];
      last.done = false; save(); render();
      voiceSay("снята отметка " + last.time);
      return;
    }
    if (/(график|расписан)/.test(s)) { planOpen(); voiceSay("открыт график"); return; }
    voiceSay("не понял: " + s);
  }

  // Ручка для проверки из консоли и для будущей кнопки «повторить»
  window.__voiceCommand = voiceCommand;

  if (SR) {
    micBtn.hidden = false;
    recog = new SR();
    recog.lang = "ru-RU";
    recog.interimResults = false;
    recog.maxAlternatives = 1;
    recog.onstart = function () { listening = true; micBtn.classList.add("live"); };
    recog.onend = function () { listening = false; micBtn.classList.remove("live"); };
    recog.onerror = function (e) {
      listening = false; micBtn.classList.remove("live");
      var err = e && e.error;
      voiceSay(err === "not-allowed" ? "нет доступа к микрофону"
             : err === "no-speech" ? "не услышал"
             : err === "network" ? "нет сети для распознавания"
             : "ошибка распознавания");
    };
    recog.onresult = function (ev) { voiceCommand(ev.results[0][0].transcript); };
    micBtn.addEventListener("click", function () {
      if (listening) { try { recog.stop(); } catch (e) {} return; }
      try { recog.start(); } catch (e) { toast("микрофон занят"); }
    });
  }

  /* ---------- theme ---------- */
  function applyTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem(THEME, t); } catch (e) {}
    var m = t === "dark" ? "#17140F" : "#F5EFE6";
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (el) { el.setAttribute("content", m); });
  }
  try {
    var saved = localStorage.getItem(THEME);
    if (saved) applyTheme(saved);
    else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) applyTheme("dark");
  } catch (e) {}
  document.getElementById("themeBtn").addEventListener("click", function () {
    applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
  });

  /* ---------- clock ---------- */
  try {
    var s = new Date().toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" });
    document.getElementById("dateLabel").textContent = s.charAt(0).toUpperCase() + s.slice(1);
  } catch (e) {}

  setInterval(function () {
    if (editingId === null) renderNext();
    renderTrack(sorted());
  }, 20000);

  /* ---------- PWA: install + update ---------- */
  var deferredPrompt = null;
  var installOpt = document.getElementById("optInstall");
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferredPrompt = e;
    if (installOpt) installOpt.hidden = false;
  });
  if (installOpt) installOpt.addEventListener("click", function () {
    if (!deferredPrompt) { toast("Откройте меню браузера → «Установить приложение»"); return; }
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then(function (r) {
      if (r && r.outcome === "accepted") toast("Приложение установлено");
      deferredPrompt = null;
    });
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").then(function (reg) {
        var bar = document.getElementById("updateBar");
        function offer(worker) {
          if (!bar) return;
          bar.classList.add("show");
          document.getElementById("updateBtn").onclick = function () {
            worker.postMessage({ type: "SKIP_WAITING" });
            window.location.reload();
          };
        }
        if (reg.waiting) offer(reg.waiting);
        reg.addEventListener("updatefound", function () {
          var nw = reg.installing;
          if (!nw) return;
          nw.addEventListener("statechange", function () {
            if (nw.state === "installed" && navigator.serviceWorker.controller) offer(nw);
          });
        });
      }).catch(function () {});
    });
  }

  render();

  // ярлык «Добавить кормление» из manifest
  try {
    if (new URLSearchParams(location.search).get("action") === "add") {
      setTimeout(function () { openSheet(true); }, 120);
    }
  } catch (e) {}
})();
