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

Every seeded row is flagged `is_demo`. In a local checkout the classifier is a
deterministic stub and the chain is simulated; no real tokens exist.

Collector and recycler accounts cannot be self-registered. They are provisioned
by EcoSort (or by the seeder) -- there is no public path to those roles.

## Photos and classification

The Scan page accepts a dragged or dropped file, a file-picker selection, or a
live camera photo. On a laptop, **Take a photo with your camera** opens the
webcam through `getUserMedia`; on a phone it opens the camera. Camera access
requires `localhost` or an HTTPS origin, so the Vite dev server and an ngrok
tunnel both work. The photo is compressed in the browser before upload, and the
camera stream is stopped as soon as the capture modal closes.

Classification is wired end to end, but **no trained model is used**:

- `backend/api/services/classifier.py` is a deterministic stub. It hashes the
  image bytes to choose a material and label, and derives a made-up confidence
  value from the same hash.
- There are no model weights or ML dependencies in this repository.
- The confidence value comes from the same hash. It is not an accuracy figure
  and should not be presented as one.
- The API accepts an optional `onDevice` payload for a future client-side model,
  but the web client does not send one.

The mobile snapshot under `.backup/` does not change that. It contains an
optional server-side OpenAI vision provider and a TFLite inference scaffold, but
its checked-in `.env` selects `CLASSIFIER_PROVIDER=mock`, no `.tflite` weights are
present, and its tensor preprocessing deliberately throws. Real ML there required
explicitly enabling the hosted provider (with `OPENAI_API_KEY`) or adding a model
and finishing the preprocessing, so it was not active by default either.

To use a real model here, the cleanest options are a hosted vision API behind the
existing classifier boundary or a small local model such as MobileNet or
EfficientNet-Lite. Wire it into `classifier.py`, set `modelAuthoritative` only
when a real model produced the result, and keep the collector-confirmation rule
unchanged. Do not publish an accuracy figure without measuring it on a held-out
set of photos.

## M-Pesa cash-out

Confirmed EcoTokens can be paid out to a Kenyan M-Pesa number. A payout debits
the confirmed balance, converts EST to KES, and records a receipt. Pending
rewards cannot be cashed out, and a payout that has not failed reserves its
tokens so the same reward cannot be spent twice.

`MPESA_MODE` selects the path:

| Mode | Behaviour |
| --- | --- |
| `auto` (default) | Uses Daraja when every credential is present, otherwise the simulator |
| `daraja` | Forces the real B2C API and returns 503 when configuration is incomplete |
| `simulate` | Never contacts Safaricom; returns a `SIM...` receipt |

With no credentials the app works out of the box: cash-outs run in simulate
mode, which moves no money and never leaves the server. Set
`MPESA_MODE=daraja` to force the real B2C path.

### Daraja sandbox setup

1. Create a sandbox app on
   [developer.safaricom.co.ke](https://developer.safaricom.co.ke/) with the
   **M-Pesa Sandbox** product. That is the B2C product; the Lipa Na M-Pesa
   product alone is not enough. Without it, B2C accepts the request and then
   returns `ResultCode 21` ("The initiator is not allowed to initiate this
   request").
2. Put the app's consumer key and secret in `backend/.env` (or the repository
   root `.env`; both are loaded, and real environment variables win):
   `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`.
3. Use sandbox shortcode `600000` and initiator `testapi`. Generate
   `MPESA_SECURITY_CREDENTIAL` by encrypting the initiator password with
   Safaricom's sandbox certificate (RSA, PKCS#1 v1.5, base64):

   ```bash
   curl -o SandboxCertificate.cer https://developer.safaricom.co.ke/certificates/SandboxCertificate.cer
   openssl x509 -inform DER -in SandboxCertificate.cer -pubkey -noout > sandbox-pub.pem
   printf '%s' 'Safaricom999!*!' |
     openssl pkeyutl -encrypt -pubin -inkey sandbox-pub.pem \
       -pkeyopt rsa_padding_mode:pkcs1 | base64 -w0
   ```

   Put the single-line output in `MPESA_SECURITY_CREDENTIAL`. The certificate is
   public; the initiator password and the resulting credential are secrets.
4. Daraja posts the result to a public HTTPS URL. For local testing:

   ```bash
   ngrok http 8000
   ```

   Set `MPESA_CALLBACK_BASE_URL=https://<your-tunnel>.ngrok-free.dev` (no
   trailing slash). The app derives `/api/v1/mpesa/result/` and
   `/api/v1/mpesa/timeout/` from it.
5. Restart Django and cash out a small amount to Safaricom's test number
   `254708374149`. `ResponseCode: 0` only means Safaricom accepted the request;
   the asynchronous result callback is what settles the payout.

For production, set `MPESA_ENV=production`, use the production certificate and
a real shortcode/initiator, and point `MPESA_CALLBACK_BASE_URL` at the deployed
API. The initiator password itself is never stored; only the encrypted
`SecurityCredential` is read from the environment.

The result callback is public, as Daraja requires. It matches a payout by the
random `OriginatorConversationID` (or `ConversationID`), is idempotent, and can
never overwrite a successful payout with a later failure.

## Tests

```bash
cd backend
.venv/bin/python manage.py test api
```

The suite covers the anti-fraud guarantees end to end: a scan never mints,
self-confirmation is refused, a collector at another site is refused, a
material the site does not accept is refused, verification mints exactly once,
a replay is refused, rejection voids the reward, expired scans cannot be
confirmed, and the database constraints hold. The M-Pesa tests cover the
balance reservation, insufficient funds, phone/amount validation, idempotent
retries, role restrictions, successful and failed callbacks, queue timeouts,
and a late success after a transport failure.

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
POST   /api/v1/mpesa/cashout/
GET    /api/v1/mpesa/payouts/
POST   /api/v1/mpesa/result/     (Safaricom callback)
POST   /api/v1/mpesa/timeout/    (Safaricom callback)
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

- **No on-device classifier in the web client.** The web client uploads the
  compressed photo and the server's deterministic stub classifies it. The
  `.backup` mobile snapshot has a TFLite slot, but no model weights and no
  working JPEG-to-tensor step. See [Photos and classification](#photos-and-classification).
- **No QR scanning camera.** The camera is only for taking an item photo. The
  collector picks the site from the list of sites they operate and types (or
  pastes) the user's code. The server-side rules are identical.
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
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1,.ngrok-free.dev,.ngrok.app` | Hosts Django accepts |
| `CORS_ORIGINS` | `http://localhost:5173,...` | Allowed browser origins |
| `PENDING_REWARD_TTL_HOURS` | `72` | How long a pending reward lives |
| `MIN_CONFIDENCE_TO_REWARD` | `0.55` | Below this no reward is attached |
| `MAX_PHOTO_BYTES` | `262144` | Verification photo limit |
| `POLYGON_CHAIN_ID` | `80002` | Chain id reported by the stub minter |
| `MPESA_MODE` | `auto` | `auto`, `daraja` or `simulate` |
| `MPESA_ENV` | `sandbox` | `sandbox` or `production` |
| `MPESA_CONSUMER_KEY` / `MPESA_CONSUMER_SECRET` | empty | Daraja app credentials |
| `MPESA_B2C_SHORTCODE` | empty | B2C shortcode (`600000` in the sandbox) |
| `MPESA_INITIATOR_NAME` | empty | B2C initiator (`testapi` in the sandbox) |
| `MPESA_SECURITY_CREDENTIAL` | empty | Encrypted initiator password |
| `MPESA_CALLBACK_BASE_URL` | empty | Public HTTPS origin for callbacks |
| `MPESA_KES_PER_EST` | `1.00` | Conversion rate |
| `MPESA_MIN_KES` / `MPESA_MAX_KES` | `10` / `150000` | Payout limits |
| `MPESA_HTTP_TIMEOUT_SECONDS` | `20` | Daraja request timeout |

`DARAJA_CONSUMER_KEY`, `DARAJA_CONSUMER_SECRET`, `DARAJA_ENVIRONMENT` and
`DARAJA_SECURITY_CREDENTIAL` are accepted as aliases.

Frontend: set `VITE_API_URL` to the API origin if it is not served from the same
origin (or proxied).

## Data honesty

- Reward rates are prices EcoSort sets, not measured environmental outcomes.
- Seeded rows are flagged and labelled.
- A transaction row only appears after a collector confirms the item; a scan
  alone never creates one.
- The dashboard reports what fraction of items were actually weighed instead of
  dividing total mass by item count.
- No screen states an accuracy rate, a diversion rate, or a carbon figure.
- The local classifier is a hash, not a trained model. Do not present its
  confidence value as an accuracy figure. See
  [Photos and classification](#photos-and-classification).

## Not done

- No object storage for verification photos (accepted, then stored as null).
- No email verification or password reset.
- The login throttle is in-process cache, so it resets on restart and does not
  coordinate across instances.
- No cross-site aggregation view beyond what the recycler dashboard offers.
