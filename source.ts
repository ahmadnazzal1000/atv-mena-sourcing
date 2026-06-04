import type { VercelRequest, VercelResponse } from "@vercel/node";
import Anthropic from "@anthropic-ai/sdk";

const THESIS_PROMPT = `You are a VC analyst at A-typical Ventures (ATV), a MENA early-stage fund.

Our four thesis pods:
1. National Resilience — detection systems, civil defence, cyber-physical security
2. Infrastructure Intelligence — data platforms, logistics, trade corridor intelligence
3. Decarbonization — energy transition, climate tech, clean infrastructure
4. Capital Infrastructure — fintech, stablecoins, RWA tokenization, digital assets

Score this startup 1-10 for thesis fit. Respond ONLY with valid JSON:
{"score": N, "pod": "closest thesis pod name", "rationale": "one sentence"}

Startup: {name}
Description: {description}
Country: {country}
Stage: {stage}`;

interface Startup {
  name: string;
  description: string;
  country: string;
  stage: string;
  website: string;
  source: string;
  founded: string;
  score?: number | null;
  pod?: string | null;
  rationale?: string | null;
  stealth?: boolean;
}

// ── Wamda scraper ─────────────────────────────────────────────────────────────
async function scrapeWamda(): Promise<Startup[]> {
  const urls = [
    "https://www.wamda.com/startups",
    "https://www.wamda.com/startups?page=2",
  ];
  const results: Startup[] = [];

  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; ATV-Sourcing/1.0)",
          Accept: "text/html",
        },
        signal: AbortSignal.timeout(10000),
      });
      const html = await res.text();

      // Extract startup cards — Wamda uses consistent class patterns
      const cardPattern =
        /class="[^"]*startup[^"]*"[^>]*>([\s\S]*?)(?=class="[^"]*startup[^"]*"|<\/section>)/gi;
      const namePattern = /<h[23][^>]*>([^<]{2,60})<\/h[23]>/gi;
      const descPattern =
        /<p[^>]*class="[^"]*desc[^"]*"[^>]*>([^<]{10,200})<\/p>/gi;
      const countryPattern =
        /(?:country|location)[^>]*>([^<]{2,30})<\/(?:span|p|div)>/gi;

      const names = [...html.matchAll(namePattern)].map((m) =>
        m[1].trim()
      );
      const descs = [...html.matchAll(descPattern)].map((m) => m[1].trim());
      const countries = [...html.matchAll(countryPattern)].map((m) =>
        m[1].trim()
      );

      for (let i = 0; i < names.length; i++) {
        const name = names[i];
        if (name && name.length > 2 && name.length < 60) {
          results.push({
            name,
            description: descs[i] || "",
            country: countries[i] || "MENA",
            stage: "unknown",
            website: "",
            source: "Wamda",
            founded: "",
          });
        }
      }
    } catch (e) {
      console.error("Wamda scrape error:", e);
    }
  }

  return results;
}

// ── Product Hunt (MENA topics) ────────────────────────────────────────────────
async function fetchProductHunt(): Promise<Startup[]> {
  const key = process.env.PRODUCT_HUNT_KEY;
  if (!key) return [];

  const MENA_TOPICS = ["fintech", "artificial-intelligence", "saas", "developer-tools", "security"];
  const results: Startup[] = [];
  const seen = new Set<string>();

  for (const topic of MENA_TOPICS) {
    try {
      const query = `
        query {
          posts(topic: "${topic}", order: VOTES, first: 10) {
            edges {
              node {
                name
                tagline
                description
                votesCount
                website
                createdAt
              }
            }
          }
        }
      `;

      const res = await fetch("https://api.producthunt.com/v2/api/graphql", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query }),
        signal: AbortSignal.timeout(10000),
      });

      const data = await res.json();
      const posts = data.data?.posts?.edges || [];

      for (const { node } of posts) {
        if (!seen.has(node.name)) {
          seen.add(node.name);
          results.push({
            name: node.name,
            description: node.tagline || node.description || "",
            country: "Unknown",
            stage: "unknown",
            website: node.website || "",
            source: "Product Hunt",
            founded: node.createdAt?.split("T")[0] || "",
          });
        }
      }
    } catch (e) {
      console.error(`Product Hunt error for ${topic}:`, e);
    }
  }

  return results;
}

// ── StealthCoSpy via Apify ────────────────────────────────────────────────────
async function fetchStealthCoSpy(): Promise<Startup[]> {
  const apifyKey = process.env.APIFY_KEY;
  if (!apifyKey) return [];

  try {
    // Run Apify Twitter scraper on StealthCoSpy profile
    const runRes = await fetch(
      "https://api.apify.com/v2/acts/apidojo~tweet-scraper/runs?token=" + apifyKey,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startUrls: [{ url: "https://twitter.com/StealthCoSpy" }],
          maxItems: 50,
          addUserInfo: false,
        }),
        signal: AbortSignal.timeout(15000),
      }
    );

    const run = await runRes.json();
    const runId = run.data?.id;
    if (!runId) return [];

    // Poll for completion (max 30s)
    let attempts = 0;
    while (attempts < 6) {
      await new Promise((r) => setTimeout(r, 5000));
      const statusRes = await fetch(
        `https://api.apify.com/v2/acts/apidojo~tweet-scraper/runs/${runId}?token=${apifyKey}`
      );
      const status = await statusRes.json();
      if (status.data?.status === "SUCCEEDED") break;
      attempts++;
    }

    // Fetch results
    const dataRes = await fetch(
      `https://api.apify.com/v2/acts/apidojo~tweet-scraper/runs/${runId}/dataset/items?token=${apifyKey}`
    );
    const tweets = await dataRes.json();

    const results: Startup[] = [];
    const companyPattern =
      /(?:stealth|building|launching|founded|new startup)[:\s]+([A-Z][a-zA-Z0-9\s]{2,40})/gi;
    const menaPattern =
      /(?:UAE|Dubai|Saudi|Riyadh|Qatar|Doha|Egypt|Cairo|Jordan|Kuwait|Bahrain|MENA|GCC)/i;

    for (const tweet of tweets) {
      const text = tweet.full_text || tweet.text || "";
      const isMena = menaPattern.test(text);
      const matches = [...text.matchAll(companyPattern)];

      for (const match of matches) {
        const name = match[1].trim();
        if (name.length > 2) {
          results.push({
            name,
            description: text.slice(0, 200),
            country: isMena ? "MENA" : "Unknown",
            stage: "stealth",
            website: "",
            source: "StealthCoSpy",
            founded: tweet.created_at?.split("T")[0] || "",
            stealth: true,
          });
        }
      }
    }

    return results;
  } catch (e) {
    console.error("StealthCoSpy error:", e);
    return [];
  }
}

// ── Accelerator batch pages ───────────────────────────────────────────────────
async function scrapeAccelerators(): Promise<Startup[]> {
  const sources = [
    { name: "Hub71", url: "https://hub71.com/community/startups/", country: "UAE" },
    { name: "Flat6Labs", url: "https://flat6labs.com/our-startups/", country: "Egypt" },
    { name: "AstroLabs", url: "https://astrolabs.com/startups/", country: "UAE" },
    { name: "DIFC Fintech Hive", url: "https://fintechhive.difc.ae/companies/", country: "UAE" },
    { name: "Orbit Startups", url: "https://orbitstartups.com/portfolio/", country: "MENA" },
  ];

  const results: Startup[] = [];

  for (const source of sources) {
    try {
      const res = await fetch(source.url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; ATV-Sourcing/1.0)" },
        signal: AbortSignal.timeout(8000),
      });
      const html = await res.text();
      const titleMatches = [...html.matchAll(/<h[23][^>]*>([A-Z][^<]{2,50})<\/h[23]>/g)];

      for (const match of titleMatches.slice(0, 20)) {
        const name = match[1].trim();
        if (name.length > 2 && name.length < 50) {
          results.push({
            name,
            description: "",
            country: source.country,
            stage: "pre_seed",
            website: "",
            source: source.name,
            founded: "",
          });
        }
      }
    } catch (e) {
      console.error(`Accelerator scrape failed for ${source.name}:`, e);
    }
  }

  return results;
}

// ── Claude scoring ────────────────────────────────────────────────────────────
async function scoreStartup(
  client: Anthropic,
  startup: Startup
): Promise<{ score: number | null; pod: string | null; rationale: string | null }> {
  const prompt = THESIS_PROMPT
    .replace("{name}", startup.name)
    .replace("{description}", startup.description || "No description provided")
    .replace("{country}", startup.country)
    .replace("{stage}", startup.stage);

  try {
    const msg = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 150,
      messages: [{ role: "user", content: prompt }],
    });
    const text = (msg.content[0] as any).text || "";
    return JSON.parse(text.replace(/```json|```/g, "").trim());
  } catch {
    return { score: null, pod: null, rationale: "Scoring failed" };
  }
}

// ── Handler ───────────────────────────────────────────────────────────────────
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST" && req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const scoreMin = parseInt((req.query.min_score as string) || "7");

  try {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_KEY });

    // 1. Collect from all sources in parallel
    const [wamda, productHunt, stealth, accelerators] = await Promise.all([
      scrapeWamda(),
      fetchProductHunt(),
      fetchStealthCoSpy(),
      scrapeAccelerators(),
    ]);

    const all = [...wamda, ...productHunt, ...stealth, ...accelerators];

    // Deduplicate
    const seen = new Set<string>();
    const unique = all.filter((s) => {
      const key = s.name.toLowerCase().trim();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    // 2. Score in batches of 5
    const scored: Startup[] = [];
    for (let i = 0; i < unique.length; i += 5) {
      const batch = unique.slice(i, i + 5);
      const results = await Promise.all(
        batch.map(async (s) => ({ ...s, ...(await scoreStartup(anthropic, s)) }))
      );
      scored.push(...results);
    }

    scored.sort((a, b) => (b.score || 0) - (a.score || 0));

    const highFit = scored.filter((s) => (s.score || 0) >= scoreMin);
    const stealthHits = scored.filter((s) => s.stealth);

    return res.status(200).json({
      total: scored.length,
      high_fit_count: highFit.length,
      stealth_count: stealthHits.length,
      sources: {
        wamda: wamda.length,
        product_hunt: productHunt.length,
        stealth_co_spy: stealth.length,
        accelerators: accelerators.length,
      },
      startups: scored,
    });
  } catch (e: any) {
    return res.status(500).json({ error: e.message });
  }
}
