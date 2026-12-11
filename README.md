# EcoSort web

A web version of EcoSort: **React + TypeScript** frontend, **Django + Django REST
Framework** backend.

This repository is the web version of EcoSort: a separate, self-contained
port of the same product. The original mobile app and Fastify API are not
part of this repository; they are kept separately.

```
├── backend/     Django + DRF API (SQLite by default)
├── frontend/    React + Vite + TypeScript SPA
└── README.md
```

## The rule the whole product rests on

A reward is created **pending** the moment an item is scanned. No token is
minted until a collector independently confirms the item at a registered
collection point. Scanning something and throwing it away produces nothing, and
a collector cannot confirm their own scan.

That rule is enforced in layers here too:

| Layer | What it does |
| --- | --- |
| Service | `create_scan` has no mint path and computes the amount from the rate card |
| Service | Verification is compare-and-swap inside a transaction, so a race cannot double-settle |
| Database | `CheckConstraint`: a `minted` reward must have a tx hash and a settlement time |
| Database | Partial unique index: at most one accepted verification per scan |
| Database | A rejection must carry a reason |
| Chain of custody | No HTTP route mints; only the verification endpoint can settle |

## Quick start

Two terminals.

**1. Backend**

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python manage.py migrate
.venv/bin/python manage.py seed_demo       # optional demo data
.venv/bin/python manage.py runserver 127.0.0.1:8000
```

**2. Frontend**

```bash
cd frontend
npm install
npm run dev                                # http://localhost:5175
```

The Vite dev server proxies `/api` and `/health` to Django on port 8000, so no
CORS setup is needed in development.

## Demo accounts

After `seed_demo`, all accounts use the password `ecosort-demo-password`:

| Account | Email | What it can do |
| --- | --- | --- |
| Household | `household@demo.ecosort.local` | Scan items, hold rewards, show codes |
| Business | `business@demo.ecosort.local` | Same, for a business |
| Collector | `collector@demo.ecosort.local` | Confirm items at Marina Green Hub |
| Recycler | `recycler@demo.ecosort.local` | Confirm items, see the recovery dashboard |

Every seeded row is flagged `is_demo` and labelled in the UI. The classifier is a
deterministic stub and the chain is simulated; the UI says so wherever it
matters. No real tokens exist.

Collector and recycler accounts cannot be self-registered. They are provisioned
by EcoSort (or by the seeder) -- there is no public path to those roles.

## Tests

```bash
cd backend
.venv/bin/python manage.py test api
```

The suite covers the anti-fraud guarantees end to end: a scan never mints,
self-confirmation is refused, a collector at another site is refused, a
material the site does not accept is refused, verification mints exactly once,
a replay is refused, rejection voids the reward, expired scans cannot be
confirmed, and the database constraints hold.

## API

Same shape as the original API, with trailing slashes (Django convention):

```
GET    /health/
GET    /api/v1/rates/
POST   /api/v1/auth/register/
POST   /api/v1/auth/login/
GET    /api/v1/auth/me/
POST   /api/v1/auth/logout/
POST   /api/v1/auth/logout-all/
POST   /api/v1/auth/password/
POST   /api/v1/wallet/challenge/
POST   /api/v1/wallet/proof/
GET    /api/v1/wallet/
GET    /api/v1/scans/            POST /api/v1/scans/
GET    /api/v1/scans/<id>/
GET    /api/v1/balance/
GET    /api/v1/collection-points/
POST   /api/v1/verifications/
GET    /api/v1/verifications/preview/?code=...
GET    /api/v1/recycler/dashboard/
GET    /api/v1/recycler/verifications/
POST   /api/v1/rewards/<id>/retry-settlement/
POST   /api/v1/admin/expire/
GET    /api/v1/admin/auth-health/
```

Authentication is DRF token auth: `Authorization: Token <key>`.

Interactive API documentation (OpenAPI 3) is served by Django:

- Swagger UI: `http://127.0.0.1:8000/api/docs/`
- Raw schema: `http://127.0.0.1:8000/api/schema/`

## What is different from the mobile app

- **No on-device classifier.** The web client uploads the compressed photo and
  the server's deterministic stub classifies it. No model weights exist in this
  repository, on purpose.
- **No QR scanning camera.** The collector picks the site from the list of
  sites they operate and types (or pastes) the user's code. The server-side
  rules are identical.
- **Token auth instead of opaque sessions.** DRF tokens are stored server-side;
  `logout-all` deletes every token for the account.
- **Wallet linking** works with a browser wallet (MetaMask-style
  `personal_sign`) or by pasting an address and signature. The signature is
  verified server-side with `eth-account`.

## Configuration

Backend environment variables (see `backend/.env.example`) are read by
`ecosort/settings.py`:

| Variable | Default | Meaning |
| --- | --- | --- |
| `DJANGO_SECRET_KEY` | dev key | Set a real one before deploying |
| `DJANGO_DEBUG` | `true` | |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1` | |
| `CORS_ORIGINS` | `http://localhost:5173,...` | Allowed browser origins |
| `PENDING_REWARD_TTL_HOURS` | `72` | How long a pending reward lives |
| `MIN_CONFIDENCE_TO_REWARD` | `0.55` | Below this no reward is attached |
| `MAX_PHOTO_BYTES` | `262144` | Verification photo limit |
| `POLYGON_CHAIN_ID` | `80002` | Chain id reported by the stub minter |

Frontend: set `VITE_API_URL` to the API origin if it is not served from the same
origin (or proxied).

## Honesty in the UI

- Reward rates are prices EcoSort sets, not measured environmental outcomes.
- Seeded rows are flagged and labelled.
- While the chain is the stub, every balance and transaction is labelled
  simulated and no block-explorer link is offered.
- Classifier confidence is shown as an estimate, never as accuracy.
- The dashboard reports what fraction of items were actually weighed instead of
  dividing total mass by item count.
- No screen states an accuracy rate, a diversion rate, or a carbon figure.

## Not done

- No object storage for verification photos (accepted, then stored as null).
- No email verification or password reset.
- The login throttle is in-process cache, so it resets on restart and does not
  coordinate across instances.
- No cross-site aggregation view beyond what the recycler dashboard offers.
