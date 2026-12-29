/* =========================================================
   FIELD ORDERS — shared timetable logic.
   Used by the app (index.html) AND the notification worker,
   so the screen and your notifications always agree.
   ========================================================= */
(function (root) {
  const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const toMin = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
  const fmt = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  const dur = m => m < 60 ? m + ' min' : (Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : ''));

  /* Rows for one day, covering 00:00–24:00 with no holes.
     kind: 'act' (timetabled), 'free' (gap → Free time), 'night' (overnight).
     s/e are minutes since midnight; shownEnd is the end time to display
     (for the 22:00 Light off row that is 04:30 the next morning).
     cont:true marks the 00:00 row that just continues last night.        */
  function buildDay(cfg, dow) {
    const def = cfg.days[DAY_KEYS[dow]] || { blocks: [] };
    const FREE = cfg.freeTime || 'Free time';
    // "wake" on a day overrides when the overnight block ends that morning (e.g. Saturday 06:30).
    const wakeFor = d => { const w = (cfg.days[DAY_KEYS[d]] || {}).wake; return toMin(w || cfg.overnight.end); };
    const on = cfg.overnight ? { s: toMin(cfg.overnight.start), e: wakeFor(dow), eNext: wakeFor((dow + 1) % 7), a: cfg.overnight.label || 'Light off' } : null;

    const ents = [];
    def.blocks.forEach((b, bi) => (cfg.blocks[b] || []).forEach((e, i) =>
      ents.push({ s: toMin(e.t), e: e.end ? toMin(e.end) : null, a: e.a, blockStart: bi > 0 && i === 0 })));
    ents.sort((x, y) => x.s - y.s);

    const rows = [];
    let cursor = 0;
    if (on) {
      const morning = Math.min(on.e, ents.length ? ents[0].s : on.e);
      if (morning > 0) rows.push({ kind: 'night', s: 0, e: morning, shownEnd: morning, a: on.a, cont: true });
      cursor = morning;
    }
    ents.forEach((en, i) => {
      if (en.s > cursor) rows.push({ kind: 'free', s: cursor, e: en.s, shownEnd: en.s, a: FREE });
      const next = ents[i + 1];
      if (on && en.s >= on.s && !next && en.e === null) {           // e.g. 22:00 Light off
        rows.push({ kind: 'night', s: en.s, e: 1440, shownEnd: on.eNext, a: en.a, blockStart: en.blockStart });
        cursor = 1440; return;
      }
      let end = en.e !== null ? en.e : (next ? next.s : (on ? on.s : 1440));
      rows.push({ kind: 'act', s: en.s, e: end, shownEnd: end, a: en.a, blockStart: en.blockStart });
      cursor = Math.max(cursor, end);
    });
    if (cursor < 1440) {
      const nightStart = on ? Math.max(on.s, cursor) : 1440;
      if (nightStart > cursor) rows.push({ kind: 'free', s: cursor, e: nightStart, shownEnd: nightStart, a: FREE });
      if (on && nightStart < 1440) rows.push({ kind: 'night', s: nightStart, e: 1440, shownEnd: on.eNext, a: on.a });
    }
    return { label: def.label || '', rows };
  }
  const span = r => ((r.shownEnd - r.s) + 1440) % 1440 || 1440;
  function currentIndex(rows, m) {
    for (let i = rows.length - 1; i >= 0; i--) if (m >= rows[i].s) return i;
    return 0;
  }
  root.FO = { DAY_KEYS, toMin, fmt, dur, span, buildDay, currentIndex };
})(typeof globalThis !== 'undefined' ? globalThis : this);
