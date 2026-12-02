import * as cheerio from "cheerio";
import type { ScrapedJobInput } from "../types.ts";

const API_BASE = "https://www.freelancer.com/api/projects/0.1/projects/active/";
const SITE_BASE = "https://www.freelancer.com";

export interface FreelancerApiProject {
  id: number;
  title: string;
  status?: string;
  seo_url?: string;
  description?: string;
  preview_description?: string;
  deleted?: boolean;
  nonpublic?: boolean;
  type?: "fixed" | "hourly" | string;
  submitdate?: number;
  time_submitted?: number;
  currency?: {
    code?: string;
    sign?: string;
  };
  budget?: {
    minimum?: number | null;
    maximum?: number | null;
  };
  bid_stats?: {
    bid_count?: number | null;
    bid_avg?: number | null;
  };
  upgrades?: {
    sealed?: boolean;
    NDA?: boolean;
  };
  jobs?: Array<{
    name?: string;
    category?: {
      name?: string;
    };
  }>;
  language?: string;
}

function formatBudget(project: FreelancerApiProject): string {
  const min = project.budget?.minimum;
  const max = project.budget?.maximum;
  const sign = project.currency?.sign || "$";
  const code = project.currency?.code || "USD";
  const suffix = project.type === "hourly" ? "/hr" : "";

  if (typeof min === "number" && typeof max === "number") {
    return `${sign}${min}–${max} ${code}${suffix}`;
  }
  if (typeof min === "number") {
    return `${sign}${min}+ ${code}${suffix}`;
  }
  if (typeof project.bid_stats?.bid_avg === "number") {
    return `Avg ${sign}${Math.round(project.bid_stats.bid_avg)} ${code}${suffix}`;
  }
  return "Aberto";
}

export function parseFreelancerApiResponse(
  data: unknown,
  fallbackQuery?: string,
): ScrapedJobInput[] {
  if (!data || typeof data !== "object") return [];
  const root = data as { result?: { projects?: FreelancerApiProject[] } };
  const projects = root.result?.projects;
  if (!Array.isArray(projects)) return [];

  const results: ScrapedJobInput[] = [];

  for (const project of projects) {
    if (!project || !project.id || !project.title) continue;
    if (project.deleted) continue;
    if (project.status && project.status !== "active") continue;

    const description = (
      project.description ||
      project.preview_description ||
      ""
    ).trim();
    if (!description) continue;

    const seoPath = project.seo_url
      ? `/projects/${project.seo_url.replace(/^\/+/, "")}`
      : `/projects/${project.id}`;
    const url = `${SITE_BASE}${seoPath}`;

    const tags = Array.isArray(project.jobs)
      ? project.jobs
          .map((j) => (j.name || "").trim())
          .filter(Boolean)
      : [];

    const category =
      project.jobs?.[0]?.category?.name?.trim() ||
      fallbackQuery ||
      "Freelancer.com";

    const tsSec = project.time_submitted || project.submitdate || 0;
    const publishedAtMs = tsSec > 0 ? tsSec * 1000 : Date.now();
    const bidCount = project.bid_stats?.bid_count ?? 0;

    results.push({
      platform: "freelancer",
      externalId: String(project.id),
      title: project.title.trim(),
      description,
      url,
      bidUrl: url,
      category,
      level: project.type === "hourly" ? "Hourly" : "Fixed",
      tags,
      budgetText: formatBudget(project),
      publishedAtMs,
      expiresAtMs: null,
      proposalsCount: bidCount,
      interestedCount: bidCount,
      isExclusive: Boolean(project.upgrades?.sealed || project.upgrades?.NDA),
      clientRating: null,
      clientReviews: null,
    });
  }

  return results;
}

export function parseFreelancerHtml(
  html: string,
  fallbackSkill?: string,
): ScrapedJobInput[] {
  const $ = cheerio.load(html);
  const results: ScrapedJobInput[] = [];
  const seen = new Set<string>();

  $("#project-list .JobSearchCard-item, .JobSearchCard-item").each(
    (_, elem) => {
      const $card = $(elem);
      const $link = $card.find("a.JobSearchCard-primary-heading-link").first();
      const title = $link.text().replace(/\s+/g, " ").trim();
      const rawHref = ($link.attr("href") || "").trim();
      if (!title || !rawHref) return;

      const url = rawHref.startsWith("http")
        ? rawHref
        : `${SITE_BASE}${rawHref.startsWith("/") ? "" : "/"}${rawHref}`;

      const description = $card
        .find("p.JobSearchCard-primary-description")
        .first()
        .text()
        .replace(/\s+/g, " ")
        .trim();
      if (!description) return;

      const idMatch = rawHref.match(/-(\d+)(?:[/?#]|$)/);
      const externalId = idMatch?.[1] || rawHref.replace(/[^a-z0-9-_]/gi, "_");
      if (seen.has(externalId)) return;
      seen.add(externalId);

      const budgetText =
        $card
          .find(".JobSearchCard-primary-price")
          .first()
          .text()
          .replace(/\s+/g, " ")
          .trim() || "Aberto";

      const tags = $card
        .find(".JobSearchCard-primary-tags a.JobSearchCard-primary-tagsLink")
        .map((_, a) => $(a).text().trim())
        .get()
        .filter(Boolean);

      results.push({
        platform: "freelancer",
        externalId,
        title,
        description,
        url,
        bidUrl: url,
        category: fallbackSkill || "Freelancer.com",
        level: budgetText.includes("/ hr") ? "Hourly" : "Fixed",
        tags,
        budgetText,
        publishedAtMs: Date.now(),
        expiresAtMs: null,
        proposalsCount: 0,
        interestedCount: 0,
        isExclusive: false,
        clientRating: null,
        clientReviews: null,
      });
    },
  );

  return results;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ScrapeFreelancerOptions {
  queries: string[];
  languages: string[];
  limitPerQuery?: number;
  minDelayMs?: number;
  maxDelayMs?: number;
  onProgress?: (info: { query: string; count: number }) => void;
}

export async function scrapeFreelancerQueries(
  options: ScrapeFreelancerOptions,
): Promise<{ jobs: ScrapedJobInput[]; errors: string[] }> {
  const limit = options.limitPerQuery ?? 12;
  const minDelay = options.minDelayMs ?? 1200;
  const maxDelay = options.maxDelayMs ?? 2000;
  const seen = new Map<string, ScrapedJobInput>();
  const errors: string[] = [];

  for (let i = 0; i < options.queries.length; i++) {
    const query = options.queries[i]!;
    if (i > 0) {
      const jitter =
        minDelay + Math.floor(Math.random() * Math.max(1, maxDelay - minDelay));
      await sleep(jitter);
    }

    const params = new URLSearchParams({
      limit: String(limit),
      full_description: "true",
      job_details: "true",
      query,
    });
    for (const lang of options.languages) {
      params.append("languages[]", lang);
    }

    const url = `${API_BASE}?${params.toString()}`;

    try {
      const res = await fetch(url, {
        headers: {
          Accept: "application/json",
          "User-Agent":
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36",
        },
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        errors.push(`Freelancer.com HTTP ${res.status} para query "${query}"`);
        continue;
      }

      const data = await res.json();
      const parsed = parseFreelancerApiResponse(data, query);
      for (const item of parsed) {
        seen.set(item.externalId, item);
      }
      options.onProgress?.({ query, count: parsed.length });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`Erro Freelancer.com "${query}": ${msg}`);
    }
  }

  return {
    jobs: Array.from(seen.values()),
    errors,
  };
}
