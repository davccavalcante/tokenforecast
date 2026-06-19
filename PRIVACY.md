# Privacy Notice, Token Forecast

This notice describes what data `@takk/tokenforecast` processes when you install
and run it. `tokenforecast` is an npm library and CLI that runs entirely inside
your own process and infrastructure. The author (David C Cavalcante) hosts no
service, sees no traffic, and collects no telemetry.

Last updated: **2026-06-19**.

---

## 1. What Token Forecast is, and isn't

`tokenforecast` is a library you install and run in your own environment. There
is **no Token Forecast cloud**, no account, no sign-up. The author does not host
any endpoint that your installation talks to. Token Forecast performs zero
network calls of its own: it is a pure computation over the cost and usage data
**you** hand it, producing forecasts, attributions, drift signals, and scenarios
that never leave your process unless **you** send them somewhere.

---

## 2. Data Token Forecast processes (in your process)

### 2.1 Cost and usage events (in memory)

You pass an array of cost events to the library (`forecast`, `attribute`,
`detectDrift`, the `createForecaster` facade) or to the CLI as a JSON file. Each
event carries a timestamp, optional `provider` / `model` / `feature` / `user`
labels, token counts, and a `cost` value **you** computed. Token Forecast holds
these in memory only for the duration of the call and discards them when it
returns. They are **never** transmitted anywhere.

### 2.2 Grouping labels (`provider`, `model`, `feature`, `user`)

Attribution and seasonality group events by these labels. Token Forecast treats
every label as an **opaque grouping key**: it never resolves, enriches, or
transmits it. If you place a real end-user identifier in the `user` field, that
value is **your** personal data under **your** control; Token Forecast only
counts and sums against it, and never sends it off-process.

### 2.3 Your price book (scenario engine)

The scenario engine re-costs usage against a price book **you** supply at call
time. Token Forecast embeds **no** provider price table and ships **no**
hardcoded prices. Your price book lives in your process and is never persisted
or transmitted by Token Forecast.

### 2.4 The optional `@takk/alkaline` bridge

If you use the `@takk/tokenforecast/alkaline` entry point, it adapts in-memory
`@takk/alkaline` token-meter readings into the cost-event shape. This is a
structural, in-process bridge: the readings stay in your process exactly like
any other event you pass in.

### 2.5 No persistence

Token Forecast writes **no** state file and keeps **no** on-disk cache. The CLI
reads only the input file you point it at and writes its result to standard
output; redirecting that output to a file is **your** action, governed by your
own retention policy.

---

## 3. Data Token Forecast does NOT collect

- **No telemetry to the author.** Token Forecast makes zero outbound network
  calls to the author's infrastructure. Nothing leaves your process unless you
  wire it to leave.
- **No analytics.** No usage statistics, no error reporting, no fingerprinting.
- **No third-party SDK that phones home.** Token Forecast has zero required
  runtime dependencies; audit the tree with `npm ls --all`.

---

## 4. GDPR + LGPD posture

`tokenforecast` itself processes usage counters, cost figures, and opaque
grouping labels, not end-user personal data. The events you feed it are **your**
data under **your** control, and Token Forecast never persists them. If your
labels embed personal data (for example a real user id in the `user` field),
that flow is governed by your own privacy program, not by Token Forecast.

For operators in scope of **GDPR** or **LGPD**:

- **Minimisation**: Token Forecast computes in memory and logs neither the input
  events nor the produced forecasts.
- **Right to erasure**: there is nothing for Token Forecast to erase; it persists
  no state. Erasure is satisfied by deleting whatever input or output **you**
  chose to write to disk.
- **Portability**: every output is a plain JSON object, portable by
  construction.

---

## 5. Security disclosure

See [`SECURITY.md`](./SECURITY.md) for vulnerability reports and the threat
model. The author can be reached at **davcavalcante@proton.me** (preferred) or
**say@takk.ag** (Takk relay) with the `[SECURITY]` prefix.

---

## 6. Children

`tokenforecast` is developer infrastructure with no user-facing surface and no
features directed at children. It is not intended for direct use by children
under 13.

---

## 7. Changes to this notice

This file is versioned in git alongside the code. Material changes are announced
in [`CHANGELOG.md`](./CHANGELOG.md) and in the next release notes on GitHub.

---

## 8. Contact

- General (author): **davcavalcante@proton.me**
- Takk relay: **say@takk.ag**
- LinkedIn: <https://linkedin.com/in/hellodav>
- Security: **davcavalcante@proton.me** (or **say@takk.ag**) with the
  `[SECURITY]` prefix (see [`SECURITY.md`](./SECURITY.md)).
