# Sawari Sindh backend

Phone + PIN accounts, the booking engine, the landing page and the APK download —
all from one Node process and one SQLite file.

```
server/
  index.mjs          HTTP server, 8 routes
  sync-engine.mjs    regenerates lib/engine.js from the app's own code
  lib/engine.js      GENERATED - the same engine the APK runs on-device
  lib/store.mjs      SQLite records + sessions
  lib/auth.mjs       PIN hashing, throttling, phone normalising
  public/            landing page, privacy policy, icon, the APK
  data/              sawari.db (git-ignored)
  deploy.sh          one-command VPS setup
```

## Why the engine is shared

The booking rules — commission maths, wallet holds, PIN pickup, trip state
machine — live in `start.html` so practice mode works offline. Reimplementing
them here would let the two drift, and the first symptom would be real money
calculated two different ways.

So `npm run sync-engine` copies the engine block out of the page and appends
export statements. `lib/engine.js` is generated; never edit it by hand. After
any change to the engine in `start.html`, run `npm run sync-engine`. The test
suite fails if it is stale.

## Run it locally

```bash
cd server
OPERATOR_PHONE=03001112222 node index.mjs
```

```
http://localhost:3000          landing page
http://localhost:3000/api/health
```

The database is created on first run at `server/data/sawari.db`.

## Routes

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/register` | `{name, phone, pin, role}` → `{token, ...state}` |
| POST | `/api/auth/login` | `{phone, pin}` → `{token, ...state}` |
| POST | `/api/auth/logout` | revokes the session |
| POST | `/api/account/delete` | `{confirm:"DELETE"}` — Play Store requires this |
| GET | `/api/state?from&to` | the whole dashboard for the signed-in user |
| POST | `/api/change` | `{type, input, key}` — one mutation, idempotent by `key` |
| GET | `/api/offers?trip=ID` | a passenger's offers on their own trip |
| GET | `/api/health` | uptime checks |

`POST /api/change` accepts these `type` values, all of which the app already
sends: `profile`, `driverApply`, `driverReview`, `settings`, `topup`,
`topupReview`, `payMode`, `book`, `offer`, `select`, `cancel`, `start`, `finish`.

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | listen port |
| `DB_FILE` | `server/data/sawari.db` | SQLite path |
| `APK_DIR` | `server/public` | static root |
| `OPERATOR_PHONE` | — | **required**; that number becomes the admin account |

`OPERATOR_PHONE` is the only way to become an operator. Nothing the client sends
can grant admin, so a rider cannot promote themselves.

## Security

- PINs are scrypt-hashed with a per-user salt; the raw PIN is never stored.
- Five wrong PINs lock that number for 15 minutes.
- Sessions are 32 random bytes, stored server-side, revocable.
- Every mutation needs a client-generated idempotency key, so a retried request
  after a dropped connection cannot double-book or double-top-up.
- Role checks run before any lookup, so an unapproved driver learns nothing
  about which trip ids exist.
- Passengers' exact pickup and phone number are hidden from drivers who have not
  been selected; the engine strips them per viewer.
- Static file serving is confined to `public/`.
- No location, contacts, camera or SMS permission is requested at all.

## Deploy to a VPS

Buy an Ubuntu 22.04/24.04 box (1 vCPU, 1 GB RAM is enough for thousands of
users — the app polls every 12 s, so load is a trickle). Then from your machine:

```bash
rsync -a --exclude data --exclude node_modules ./ root@SERVER:/srv/sawari/
ssh root@SERVER 'cd /srv/sawari && DOMAIN=api.sawarisindh.pk OPERATOR_PHONE=03xxxxxxxxx bash deploy.sh'
```

`deploy.sh` installs Node 22, a `systemd` service, Caddy with automatic HTTPS,
and opens the firewall. Point the domain's DNS at the server first.

Upload the APK after the app is built:

```bash
scp app/build/outputs/apk/release/Sawari-Sindh-1.7.apk root@SERVER:/srv/sawari/public/
```

## Deploy to Render (free, for the beta)

Render's free tier sleeps after 15 minutes idle and has a 5 GB monthly
bandwidth cap. Fine for a 20-user pilot, not for a 450-member group.

1. **New +** → **Web Service** → pick this repo
2. Root Directory: `server`
3. Build Command: `npm install`
4. Start Command: `node index.mjs`
5. Environment: `OPERATOR_PHONE=03xxxxxxxxx`
6. **Create Web Service**

Free instances have an ephemeral disk, so SQLite data is lost on redeploy. Use a
Render disk (paid) or point `DB_FILE` at a persistent volume before real users.

## Operating it

Day to day you do not touch the server. Everything — driver approvals, top-up
approvals, commission rate, your payment QR — is in the app under
**Account → Panel**, from your phone.

The server itself needs:

```bash
systemctl status sawari      # is it running
journalctl -u sawari -n 50   # recent log lines
systemctl restart sawari     # restart
```

## Backups

The whole state is one file. Copy it while the server is stopped, or use
SQLite's own backup:

```bash
sqlite3 /srv/sawari/data/sawari.db ".backup '/root/sawari-$(date +%F).db'"
```

Keep a weekly copy off the server. There is no other copy of this data.
