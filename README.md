# ATV MENA Startup Sourcing Pipeline

Sources MENA seed/pre-seed + stealth startups from:
- **Wamda** — largest MENA startup directory (no key needed)
- **Product Hunt** — new launches (free API key)
- **StealthCoSpy** — stealth startup mentions via Apify (free tier)
- **Accelerators** — Hub71, Flat6Labs, AstroLabs, DIFC Fintech Hive, Orbit

Scores every startup against ATV's four thesis pods using Claude. Runs automatically every Monday 7am UTC.

---

## Env vars

| Variable | Required | Where to get it |
|---|---|---|
| `ANTHROPIC_KEY` | Yes | console.anthropic.com |
| `PRODUCT_HUNT_KEY` | Yes | producthunt.com/v2/oauth/applications |
| `APIFY_KEY` | Yes (for stealth) | apify.com → Settings → Integrations |
| `ATTIO_KEY` | Optional | Attio → Settings → API Keys |

---

## Deploy to Vercel

1. Push this folder to a GitHub repo
2. Import repo in Vercel
3. Add env vars in Vercel → Settings → Environment Variables
4. Deploy

---

## Hit the endpoint

```
GET https://your-app.vercel.app/api/source
```

Response:
```json
{
  "total": 60,
  "high_fit_count": 9,
  "stealth_count": 4,
  "sources": {
    "wamda": 20,
    "product_hunt": 18,
    "stealth_co_spy": 8,
    "accelerators": 14
  },
  "startups": [
    {
      "name": "...",
      "score": 9,
      "pod": "Capital Infrastructure",
      "rationale": "...",
      "country": "UAE",
      "stage": "seed",
      "stealth": false,
      "source": "Wamda"
    }
  ]
}
```

Runs automatically every Monday 7am UTC via Vercel cron (Pro plan required for cron).
