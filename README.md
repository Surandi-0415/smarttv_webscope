# Smart TV Non-Dialog ViU Signup — Playwright API & Oracle DB Automation

Playwright + TypeScript API automation suite for the Dialog ViU Smart TV / Desktop Non-Dialog signup happy path, with Oracle DB verification against `OTT_CUSTOMER` and `OTT_SUBSCRIPTIONS`, Playwright HTML reporting, Allure reporting, and timestamped JSON run summaries.

## Project Structure

```text
D:\smarttvnondialog
├── reporters/
│   └── run-summary-reporter.ts   # Saves JSON run summaries into runs/
├── specs/
│   └── signup-nondialog.spec.ts  # Happy-path API + Oracle DB verification spec
├── src/
│   ├── api/
│   │   └── viuSignupClient.ts    # Playwright APIRequestContext wrapper for ViU signup
│   ├── config/
│   │   └── env.ts                # Typed .env loader
│   ├── db/
│   │   ├── oracleClient.ts       # Node oracledb Thin/Thick pool wrapper
│   │   └── ottRepository.ts      # Queries & polling helpers for OTT_CUSTOMER & OTT_SUBSCRIPTIONS
│   ├── helpers/
│   │   ├── attachments.ts        # JSON attachment + timing tracker + header redaction
│   │   └── testData.ts           # Payload builder + unique traceId / non-Dialog MSISDN generators
│   └── types/
│       └── signup.types.ts       # API & Oracle table interfaces
├── tools/
│   └── db-check.ts               # Quick Oracle connectivity check script
├── .env                          # Local secrets & environment configuration (gitignored)
├── .env.example                  # Documented environment template
├── playwright.config.ts
├── package.json
└── tsconfig.json
```

## Setup

1. Install dependencies:
   ```powershell
   npm install
   ```

2. Update `.env` with your staging values:
   - `API_BEARER_TOKEN`: Valid Bearer token for `mife-stg.dialog.lk`
   - `ORACLE_USER`, `ORACLE_PASSWORD`, `ORACLE_CONNECT_STRING`, `ORACLE_SCHEMA`
   - Optional: Leave `TEST_MOBILE_NUMBER` and `TEST_TRACE_ID` blank in `.env` to auto-generate a fresh non-Dialog MSISDN (`71xxxxxxx`) and unique Trace ID (`QNU...`) on every run.
   - Optional: Tune `EXPECTED_CUSTOMER_FINAL_STATUSES`, `EXPECTED_SUBSCRIPTION_FINAL_STATUSES`, `EXPECTED_FREE_OTT_PRODUCT_ID`, and `EXPECTED_FREE_CRM_PRODUCT_ID` once you confirm your exact STG values.

3. Verify Oracle connectivity (optional preflight):
   ```powershell
   npm run db:check
   ```

## Running Tests & Viewing Reports

```powershell
# Run the happy-path API + DB test
npm test

# Run only the signup spec
npm run test:signup

# Typecheck TypeScript files
npm run typecheck

# Open Playwright HTML report
npm run report:pw

# Generate & open Allure report (requires Java for Allure CLI)
npm run report:allure

# Generate single-file Allure report in allure-single/
npm run report:allure:single
```

## Test Flow (`specs/signup-nondialog.spec.ts`)

1. **`1. POST signup is accepted (code 00)`** — Sends the Non-Dialog `DESKTOP`/`Android` `NEW` signup request with Bearer auth and attaches `1-request` (with token redacted) and `1-response`.
2. **`2.1 OTT_CUSTOMER row created with the expected initial state`** — Queries `OTT_CUSTOMER` by `REF_ACCOUNT` / `TRACE_ID`, attaches `2.1-ott_customer`, and verifies non-Dialog fields (`REF_ACCOUNT_CONTRACT_ID` is `null`, `DTV_ACCOUNT` is `null`, device metadata, trace ID, status).
3. **`2.2 OTT_SUBSCRIPTIONS row created on the free non-Dialog package`** — Queries `OTT_SUBSCRIPTIONS` by `OTT_CX_RECORD_SERIAL_NO`, attaches `2.2-ott_subscriptions`, and asserts zero price and no payment gateway reference (`PGW_TRANSACTION_ID` is `null`).
4. **`4.1 OTT_CUSTOMER reaches the provisioned terminal state`** — Polls until terminal status with `PENDING_STATUS` cleared, attaches `4.1-ott_customer-final`, and annotates `provisioningResult`.
5. **`4.2 OTT_SUBSCRIPTIONS reaches the provisioned terminal state`** — Polls until terminal status with `PENDING_STATUS` cleared and attaches `4.2-ott_subscriptions-final`.
6. **Attachments & Run Summary** — Attaches `timings-ms` and writes a summary JSON into `runs/`.
