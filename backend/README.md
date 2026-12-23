# Stellarcade Backend

## 🚀 Overview

The Stellarcade Backend is a Node.js Express application that manages game logic, user accounts, and interactions with the Stellar network. It serves as the API layer between the frontend and smart contracts.

## 🛠 Tech Stack

- **Framework**: Express.js
- **Database**: PostgreSQL (via Knex.js)
- **Cache**: Redis
- **Blockchain**: Stellar SDK
- **Logging**: Winston
- **Validation**: Express Validator
- **Testing**: Jest & Supertest

## 📂 Folder Structure

```
backend/
├── src/
│   ├── config/         # Configuration (DB, Redis, Stellar, Logger)
│   ├── controllers/    # Route handlers
│   ├── services/       # Business logic and blockchain interactions
│   ├── models/         # Database models
│   ├── routes/         # API endpoint definitions
│   └── middleware/     # Auth, error handling, validation
├── migrations/         # Knex database migrations
├── tests/             # Test suites
├── .env.example       # Environment template
└── package.json
```

## 🚦 Getting Started

### Prerequisites

- Node.js v18+
- PostgreSQL (via Docker or local installation)
- Redis (via Docker or local installation)

### Installation

1. **Install dependencies:**

   ```bash
   npm install
   ```

2. **Set up environment variables:**

   ```bash
   cp .env.example .env
   ```

   Edit `.env` with your local settings. Key variables:

   ```bash
   # Database (PostgreSQL)
   DATABASE_URL=postgres://postgres:postgres@localhost:5432/stellarcade

   # Redis
   REDIS_URL=redis://localhost:6379

   # Stellar Network
   STELLAR_NETWORK=testnet
   HORIZON_URL=https://horizon-testnet.stellar.org
   NETWORK_PASSPHRASE=Test SDF Network ; September 2015

   # Contract IDs (update after deploying contracts)
   PRIZE_POOL_CONTRACT_ID=C...
   RNG_CONTRACT_ID=C...
   COIN_FLIP_CONTRACT_ID=C...

   # Auth
   JWT_SECRET=your_super_secret_jwt_key_change_me
   ```

3. **Start infrastructure services:**

   **Option A: Using Docker (Recommended)**

   From the project root:

   ```bash
   docker-compose up -d
   ```

   This starts PostgreSQL and Redis automatically.

   **Option B: Local installation**

   Ensure PostgreSQL and Redis are running locally on their default ports (5432 and 6379).

4. **Run database migrations:**

   ```bash
   npm run migrate
   ```

5. **Seed the database (optional):**

   Populate your local database with sample data for testing:

   ```bash
   npm run seed
   ```

6. **Start the development server:**

   ```bash
   npm run dev
   ```

   The API will be available at `http://localhost:3000`.

## 🧪 Testing

Run all tests:

```bash
npm test
```

Validate the checked-in OpenAPI spec against the current route definitions:

```bash
npm run openapi:validate
```

Regenerate `openapi.yaml` after changing the API surface:

```bash
npm run openapi:generate
```

Run tests in watch mode:

```bash
npm run test:watch
```

## 📡 API Endpoints

### Health Check

```bash
curl http://localhost:3000/api/health
```

### Versioning

The API supports versioning via URL path or header:

- **Path**: `/api/v1/games`
- **Header**: `X-API-Version: v1`

If no version is specified, the API defaults to `v1`.

See [API Documentation](../docs/API_DOCUMENTATION.md) for complete endpoint reference.

### Tournament listing pagination

`GET /api/tournaments` returns at most 20 tournaments by default, ordered by
`created_at` descending and then `id` descending. Use `?limit=N` to request
between 1 and 100 items. When another page exists, the response includes an
`X-Next-Cursor` header; pass its value as `?cursor=...` to fetch that page.
Omitting `cursor` starts at the newest tournament, and the header is absent on
the final page. A missing `limit` uses 20; a non-integer, zero, negative, or
greater-than-100 limit, or a malformed cursor, returns HTTP 400 with
`INVALID_TOURNAMENT_LIMIT` or `INVALID_TOURNAMENT_CURSOR`. The response body
remains an array, but is now bounded; clients that previously expected the
entire catalog must follow the cursor until the header is absent.

### Webhook replay protection

Webhook requests carry `x-webhook-signature: t=<unix-seconds>,v1=<hex-hmac>`.
The signature covers `<timestamp>.<raw-body>` and is accepted only inside the
timestamp tolerance window (`WEBHOOK_SIGNATURE_TOLERANCE_SEC`, default 300
seconds).

The replay guard reserves the exact timestamp and signature pair with an
atomic `SET ... NX PX` in Redis, using the tolerance window as the TTL. The
reservation happens only after the signature is verified, so a bad signature
or an expired timestamp never consumes the slot for a later valid delivery.

A `403 Webhook Replay Detected` response means that exact signed payload was
already accepted. Do not retry the same signature; it will keep returning 403
until the TTL expires. If the original handling failed and the sender needs to
retry, send a new delivery with a fresh timestamp and signature. A `401`
response means the signature is invalid and should not be retried without
fixing the signing secret or payload.

Multi-instance deployments must have Redis available for the guard to be
shared. Without Redis, the guard falls back to process-local memory, which
still protects a single instance but cannot see requests handled by another
one.

### Audit metadata redaction and bounds

Audit metadata keys are normalized before the sensitive-key check: lowercase
with non-alphanumeric characters removed. `Authorization`, `authorization`,
`private_key`, `private-key` and `privateKey` therefore all redact to
`[REDACTED]`, including inside nested objects and arrays. Non-sensitive keys
are preserved.

Metadata is bounded before persistence: cyclic structures and values deeper than
the audit depth limit are stored as a safe summary (`__audit_metadata_error`),
and serialized metadata larger than the max byte limit is replaced with a
bounded `metadata_too_large` summary. These cases are non-blocking and never
log or persist raw secret values.

### Audit payload hash semantics

`payload_hash` is computed when a `payload` property is explicitly supplied,
including falsy JSON values (`false`, `0`, `""`, `null`). Omitted payloads do
not produce a `payload_hash`. Explicit `undefined` payloads are normalized the
same as `null` for hashing.

### Audit write failure metrics

Audit writes remain non-blocking. Write failures increment bounded in-memory
health metrics (`failuresTotal`, `lastFailureAt`, `lastFailureMessage`) exposed
in deep health under `audit.writeFailures`. The last failure message is
a fixed safe summary ("audit write failed"); raw driver exception text,
query bindings and metadata are never logged by the audit write path or
exposed in the health response.

### Deployment network sync

`validateNetworkSync()` verifies the configured `NETWORK_PROFILE`,
`STELLAR_NETWORK` and resolved network passphrase against the artifact's
network identity and the RPC's `getNetwork()` result. It also reads each
unique contract instance ledger key to detect stale deployment maps after
network resets. This does not establish code version or initialization
correctness, only current network identity and presence.

A matching Testnet or Mainnet artifact with a positive integer deployment
timestamp and nonempty valid contract registry can report `synced: true`
only after those read-only checks succeed. The legacy `Dev` artifact label
does not identify one specific RPC network, so it reports unknown rather
than synced; use the explicit Testnet or Mainnet profile for those
networks. Missing/invalid artifacts, inconsistent passphrases, failed RPC
requests and absent contract instances return `synced: false` with a stable
reason code, without reflecting transport errors or credentials.

### Request correlation IDs

The API accepts one `X-Correlation-Id` token of 1–128 characters containing
only ASCII letters, digits, `.`, `_`, `:` and `-`. Empty, oversized,
whitespace-containing, control-character, duplicate/comma-joined or
otherwise malformed values are replaced with a new UUID. Only that
accepted/generated value enters the request, async logging context and
response header. Deliberate reuse of a valid ID across separate requests is
allowed; distinct concurrent requests maintain their own context.

### Contract WASM artifact validation

The deployment utility resolves the repository root relative to its own source,
so artifact checks do not depend on the process working directory. It expects
Soroban builds at
`contracts/target/wasm32v1-none/release/`, with Cargo package output names:
`stellarcade_prize_pool.wasm`, `stellarcade_random_generator.wasm`, and
`stellarcade_coin_flip.wasm`. The default aliases `prize_pool`, `rng`, and
`coin_flip` map to those package names. Other valid lowercase package names are
converted from hyphens to underscores for the `.wasm` filename.

`checkArtifacts` requires a non-empty array of lowercase alphanumeric names
separated by single hyphens or underscores. A non-array or invalid name throws
`TypeError`; an empty array throws `RangeError`. Each result has a
`status` of `present`, `wrong_target`, or `missing`. Artifacts found only in a
legacy `wasm32-unknown-unknown` directory do not pass validation and include
`wrongTargetPath`; rebuild them for `wasm32v1-none`. Validation report summaries
list absent artifacts in `missingArtifacts` and legacy-target artifacts
separately in `wrongTargetArtifacts`.

## 🐳 Docker

Run the backend in Docker:

```bash
# From project root
docker-compose up backend

# View logs
docker-compose logs -f backend
```

## 🔧 Development Commands

```bash
# Start development server with hot reload
npm run dev

# Start production server
npm start

# Run database migrations
npm run migrate

# Seed database with sample data
npm run seed

# Run tests
npm test

# Run tests in watch mode
npm run test:watch

# Lint code
npm run lint

# Format code
npm run format
```

## ✅ Verification Checklist

After setup, verify the backend is working:

- [ ] Server starts without errors
- [ ] Health endpoint responds: `curl http://localhost:3000/api/health`
- [ ] Database migrations completed successfully
- [ ] Can connect to PostgreSQL
- [ ] Can connect to Redis
- [ ] All tests pass: `npm test`

## 🔍 Troubleshooting

### Database Connection Errors

**Error:** `ECONNREFUSED` or connection timeout

**Solutions:**

1. Verify PostgreSQL is running:

   ```bash
   docker ps | grep postgres
   # or check local service
   ```

2. Check connection string in `.env` matches your setup:

   ```bash
   DATABASE_URL=postgres://postgres:postgres@localhost:5432/stellarcade
   ```

3. Test connection directly:
   ```bash
   # If using Docker
   docker-compose exec db psql -U postgres -d stellarcade -c "SELECT 1;"
   ```

### Redis Connection Errors

**Error:** `Redis connection failed`

**Solutions:**

1. Verify Redis is running:

   ```bash
   docker ps | grep redis
   ```

2. Test Redis connection:
   ```bash
   docker-compose exec redis redis-cli ping
   # Should return: PONG
   ```

### Port Already in Use

**Error:** `EADDRINUSE: address already in use :::3000`

**Solutions:**

```bash
# Find process using port 3000
lsof -i :3000

# Kill the process
kill -9 <PID>
```

### Stellar Network Errors

**Error:** Horizon API timeouts or network errors

**Solutions:**

1. Verify network configuration in `.env`:

   ```bash
   STELLAR_NETWORK=testnet
   HORIZON_URL=https://horizon-testnet.stellar.org
   ```

2. Test Horizon API:

   ```bash
   curl https://horizon-testnet.stellar.org/
   ```

3. Ensure you have test XLM for the configured account:
   - Get test XLM: https://laboratory.stellar.org/#account-creator?network=test

## 📚 Related Documentation

- [Complete Setup Guide](../docs/SETUP.md) - End-to-end local development setup
- [API Reference](../docs/API_DOCUMENTATION.md) - Detailed API documentation
- [Architecture](../docs/ARCHITECTURE.md) - System design overview
- [Security](../docs/SECURITY.md) - Security guidelines

---

_Built with ❤️ for the Stellarcade community._
