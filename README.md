# MizanPro

AI financial co-pilot for Moroccan microbusinesses, designed as a plugin for CIH Mobile.

## Project layout

```
mizanpro/
├── data/                     # step 1: synthetic data generator, data, eval set ✅
├── tools/                    # step 2: deterministic KPI tools, Mizan Score, alerts ✅ (tools/TOOLS.md)
├── cih/                      # step 3: CIH BaaS Pro connector (contract v1.0), sandbox mock, ledger loader ✅
├── agent/                    # step 3: the agent — loop, brain (Gemini/Groq/mock), actions, guardrails, memory, webhooks ✅ (agent/AGENT.md)
├── netlify/functions/        # step 3: /api/agent, /api/approve, /api/state, /api/webhook, /api/simulate-event, daily check ✅
└── web/                      # step 4: the app + “behind the scenes” console ✅ (no build step, no CDN)
```

## Quick start

Requires Node.js 20+.

```bash
npm install
npm test                                  # 31 tests: tools, agent, CIH connector, webhooks, security
node agent/cli.mjs biz_fatima --daily     # watch the agent work
npm start                                 # app + API on http://localhost:8888 (no Netlify CLI needed)
netlify dev                               # same, with the real Netlify runtime (npm i -g netlify-cli)
```

## Generate the data

Requires Node.js 18+. No dependencies.

```bash
node data/generate.mjs
```

The generator is seeded, so it always produces the same data. Change the seed in `mulberry32(...)` for a different dataset.

## The four businesses

| ID | Business | City | Language | Demo story |
|---|---|---|---|---|
| `biz_fatima` | Atelier Couture Fatima | Fès | Darija (Arabic script) | Winter cash crunch and overdraft, then big Eid and wedding-season peaks. Personal and business spending mixed. |
| `biz_hanout` | Hanout Idder | Agadir | Tamazight | High volume, ~20% margin, Ramadan and summer peaks, a planted OTP scam memo. |
| `biz_cafe` | Café Al Waha | Casablanca | French | Ramadan revenue drop pushes the account into overdraft; equipment loan repayments. |
| `biz_taxi` | Petit Taxi Youssef | Marrakech | Darija (Latin script) | Thin margins, daily fuel, tourist seasons, random repair costs. |
