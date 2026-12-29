// Paste this whole file into your Cloudflare Worker (Edit code), then Deploy.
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

/* =========================================================
   FIELD ORDERS → ntfy  (Cloudflare Worker, runs every minute)

   At the start of each time block it posts ONE notification to your
   ntfy topic. Every post uses the same ntfy sequence ID, so the new
   block REPLACES the previous notification in your notification bar.
   Swipe it away and it stays gone until the next block starts.

   Settings (Worker → Settings → Variables and Secrets):
     NTFY_TOPIC    (Secret)  your private ntfy topic name      — required
     SCHEDULE_URL  (Text)    https://<you>.github.io/<repo>/field-orders/schedule.json — required
     APP_URL       (Text)    timetable address; tapping the notification opens it — optional
     NTFY_PRIORITY (Text)    1–5. Default 2 = silent, icon in status bar. 3 = sound/vibrate
     NTFY_TOKEN    (Secret)  ntfy access token — optional
     NTFY_SERVER   (Text)    default https://ntfy.sh
   ========================================================= */
const TZ = 'Europe/London';
const CATCH_UP_MIN = 10;      // if a minute is missed, still post up to 10 min late
const SEQUENCE_ID = 'field-orders-now';

const partsFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', weekday: 'short' });
function londonNow(epoch) {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(epoch)).map(x => [x.type, x.value]));
  return { min: (+p.hour) * 60 + (+p.minute), dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}

async function loadSchedule(env) {
  const res = await fetch(env.SCHEDULE_URL, { cf: { cacheTtl: 120, cacheEverything: true } });
  if (!res.ok) throw new Error('schedule.json fetch failed: ' + res.status);
  return res.json();
}

function currentBlock(cfg, epoch) {
  const { min, dow } = londonNow(epoch);
  const day = FO.buildDay(cfg, dow);
  const idx = FO.currentIndex(day.rows, min);
  const r = day.rows[idx];
  const next = day.rows.slice(idx + 1).find(x => !x.cont) || null;
  const title = r.a;
  const message = `${FO.fmt(r.s)}–${FO.fmt(r.shownEnd)}` + (next ? ` · Next: ${next.a} at ${FO.fmt(next.s)}` : '');
  return { min, row: r, title, message, minutesIn: min - r.s };
}

async function run(env, epoch) {
  if (!env.NTFY_TOPIC || !env.SCHEDULE_URL) throw new Error('Set NTFY_TOPIC and SCHEDULE_URL');
  const server = (env.NTFY_SERVER || 'https://ntfy.sh').replace(/\/+$/, '');
  const auth = env.NTFY_TOKEN ? { Authorization: 'Bearer ' + env.NTFY_TOKEN } : {};
  const cur = currentBlock(await loadSchedule(env), epoch);

  if (cur.row.cont) return 'overnight (continuing) — nothing to send';
  if (cur.minutesIn >= CATCH_UP_MIN) return 'block already under way — nothing to send';

  // Already sent this block? (covers the catch-up minutes and any retries)
  const poll = await fetch(`${server}/${env.NTFY_TOPIC}/json?poll=1&since=20m`, { headers: auth });
  if (poll.ok) {
    for (const line of (await poll.text()).split('\n')) {
      if (!line) continue;
      try { const m = JSON.parse(line); if (m.event === 'message' && m.title === cur.title && m.message === cur.message) return 'already sent'; } catch (e) {}
    }
  }
  const body = {
    topic: env.NTFY_TOPIC,
    sequence_id: SEQUENCE_ID,
    title: cur.title,
    message: cur.message,
    priority: Math.min(5, Math.max(1, parseInt(env.NTFY_PRIORITY || '2', 10) || 2)),
  };
  if (env.APP_URL) body.click = env.APP_URL;
  const res = await fetch(server + '/', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error('ntfy publish failed: ' + res.status + ' ' + await res.text());
  return 'sent: ' + cur.title + ' (' + cur.message + ')';
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(run(env, event.scheduledTime).then(r => console.log(r)));
  },
  // Opening the Worker's address shows what it thinks the current block is (sends nothing).
  async fetch(request, env) {
    try {
      const cur = currentBlock(await loadSchedule(env), Date.now());
      return new Response(`Field Orders notifier is running.\nNow: ${cur.title} (${cur.message})\n`, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    } catch (e) {
      return new Response('Setup problem: ' + e.message + '\n', { status: 500 });
    }
  },
};
