# Field Orders — Daily Timetable

**Three pieces, all free:**
- **GitHub Pages** hosts the app and your timetable file (`schedule.json`).
- **ntfy** puts the notification in your phone's notification bar.
- **A Cloudflare Worker** checks the time every minute. When a new time block starts, it posts that block to ntfy. GitHub can't do this part: its scheduler runs at most every 5 minutes and often runs late.

Every post uses the same ntfy ID, so **each new block replaces the previous notification**. Swipe it away and it stays gone until the next block starts. There are no reminders.

---

## Step 1 — GitHub (hosting)
1. In your Field Ledger repository, create a folder called `field-orders` next to the `field-ledger` folder.
2. Upload **everything in this zip's `field-orders` folder** into it:
   `index.html, core.js, schedule.json, sw.js, manifest.json, fonts.css, icon-*.png, badge-96.png`.
   The `notify/worker.js` file can go there too, for safekeeping. GitHub doesn't run it.
3. If you added the earlier `field-orders-plan.yml` / `field-orders-reminders.yml` files to `.github/workflows`, **delete them**. They've been replaced.
4. Wait about a minute, then open `https://<username>.github.io/<repo>/field-orders/schedule.json` in a browser. You should see your timetable data. **Copy that address**, because you'll need it in Step 3.
5. On the phone, open `https://<username>.github.io/<repo>/field-orders/` in Chrome, then tap ⋮ → **Add to home screen** → **Install**.

## Step 2 — ntfy (phone)
1. Make sure the ntfy app is **v1.22.2 or newer**. Older versions can't replace notifications.
2. Choose a private topic name that's long and random, e.g. `fo-kentley-7q4m9x2v8k3d`. Anyone who knows it can read it.
3. In ntfy, tap **+**, enter the topic (server **ntfy.sh**), then **Subscribe**.
4. Android → Settings → Apps → **ntfy** → Battery → **Unrestricted**. This keeps delivery instant.

## Step 3 — Cloudflare Worker (the sender)
1. Sign up free at **dash.cloudflare.com**.
2. Go to **Workers & Pages** → **Create** → **Create Worker** (Start with Hello World), name it `field-orders`, then **Deploy**.
3. Click **Edit code**, delete everything, paste the whole of **`notify/worker.js`**, then **Deploy**.
4. Go to the Worker → **Settings** → **Variables and Secrets** → **Add**:
   - `NTFY_TOPIC`: type **Secret**, value = your topic name from Step 2.
   - `SCHEDULE_URL`: type **Text**, value = the `schedule.json` address from Step 1.
   - `APP_URL` (optional): type **Text**, value = the timetable address. Tapping the notification then opens it.
   - `NTFY_PRIORITY` (optional): `2` (default) shows silently in the bar, `3` adds sound and vibration.
   Then click **Deploy**.
5. Go to **Settings** → **Trigger events** (or **Triggers**) → **Add** → **Cron Triggers** → enter `* * * * *` (every minute) → **Add**.
6. **Check it:** open the Worker's own address (shown on its overview, `https://field-orders.<you>.workers.dev`). It should say *"Field Orders notifier is running. Now: …"* with your current block. The next block change will appear in your notification bar.

Cloudflare's free plan allows 100,000 requests a day, and this uses about 1,440.

---

## Changing the timetable later
Edit `schedule.json` on GitHub (pencil icon → edit → Commit). The app and the notifications both read it, so nothing else needs changing. They pick up edits within about 2 minutes.

- Each entry is `{ "t": "HH:MM", "a": "Activity" }`. It runs until the next entry starts.
- Add `"end": "HH:MM"` only if it finishes before the next entry. The gap shows as **Free time**.
- `overnight` sets Light off (22:00–04:30).
- Keep the quotes and commas exactly as they are. If the file breaks, the app shows "Timetable file missing".
