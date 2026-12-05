# MizanPro

AI financial co-pilot for Moroccan microbusinesses, designed as a plugin for CIH Mobile.

## Project layout

```
mizanpro/
├── data/
│   ├── generate.mjs          # synthetic data generator (step 1) ✅
│   ├── SCHEMA.md             # data contract shared by tools, agent and UI
│   ├── output/               # generated data (businesses, transactions, monthly summaries)
│   └── tests/                # injection labels + evaluation questions
├── tools/                    # step 2: deterministic KPI engine and agent tools (next)
├── agent/                    # step 3: LLM orchestration + guardrails
├── netlify/functions/        # step 3: serverless endpoint that runs the agent (API key stays server-side)
└── web/                      # step 4: dashboard UI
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
