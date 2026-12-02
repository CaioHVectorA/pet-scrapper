import * as cheerio from "cheerio";
import type { ScrapedJobInput } from "../types.ts";

const BASE_URL = "https://www.99freelas.com.br";

const USER_AGENTS = [
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
];

function decodeHtmlPreservingBreaks(rawHtml: string): string {
  if (!rawHtml) return "";
  const withMarkers = rawHtml.replace(/<br\s*\/?>/gi, "\n");
  const $snippet = cheerio.load(`<div>${withMarkers}</div>`);
  return $snippet("div")
    .text()
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractBudgetMention(text: string): string | null {
  const match = text.match(/R\$\s?[\d.]+(?:,\d{2})?(?:\s*(?:a|até|-)\s*R?\$?\s?[\d.]+(?:,\d{2})?)?/i);
  return match ? match[0].trim() : null;
}

export function build99FreelasBidUrl(projectHrefOrUrl: string): string | null {
  const clean = projectHrefOrUrl.split("?")[0] ?? "";
  const match = clean.match(/\/project\/([^/?#]+)$/);
  if (!match?.[1]) return null;
  return `${BASE_URL}/project/bid/${match[1]}`;
}

export function parse99FreelasHtml(
  html: string,
  fallbackCategory?: string,
): ScrapedJobInput[] {
  const $ = cheerio.load(html);
  const results: ScrapedJobInput[] = [];

  $("li.result-item").each((_, elem) => {
    const $item = $(elem);
    const externalId = ($item.attr("data-id") || "").trim();
    const $titleLink = $item.find("h1.title a").first();
    const title = ($titleLink.text() || $item.attr("data-nome") || "").trim();
    const rawHref = ($titleLink.attr("href") || "").trim();

    if (!externalId || !title || !rawHref) return;

    const cleanPath = rawHref.split("?")[0] || rawHref;
    const url = cleanPath.startsWith("http") ? cleanPath : `${BASE_URL}${cleanPath}`;
    const bidUrl = build99FreelasBidUrl(cleanPath);

    const $info = $item.find("p.information").first();
    const normalizedInfo = $info.text().replace(/\s+/g, " ").trim();
    const infoParts = normalizedInfo.split("|").map((p) => p.trim());

    const category = infoParts[0] || fallbackCategory || null;
    const level = infoParts[1] && !infoParts[1].startsWith("Publicado:") ? infoParts[1] : null;

    const pubAttr = $info.find("b.datetime").attr("cp-datetime");
    const publishedAtMs = pubAttr && /^\d+$/.test(pubAttr) ? Number(pubAttr) : Date.now();

    const expAttr = $info.find("b.datetime-restante").attr("cp-datetime");
    const expiresAtMs = expAttr && /^\d+$/.test(expAttr) ? Number(expAttr) : null;

    const proposalsMatch = normalizedInfo.match(/Propostas:\s*(\d+)/i);
    const interestedMatch = normalizedInfo.match(/Interessados:\s*(\d+)/i);

    const proposalsCount = proposalsMatch
      ? Number(proposalsMatch[1])
      : Number($info.find("b").eq(2).text().trim()) || 0;

    const interestedCount = interestedMatch
      ? Number(interestedMatch[1])
      : Number($info.find("b").eq(3).text().trim()) || 0;

    const $desc = $item.find(".description").first();
    const rawDescription = $desc.attr("data-content") || $desc.html() || $desc.text() || "";
    const description = decodeHtmlPreservingBreaks(rawDescription);

    const tags = $item
      .find("p.habilidades a.habilidade")
      .map((_, a) => $(a).text().trim())
      .get()
      .filter(Boolean);

    const isExclusive =
      $item.find('.flags img[alt*="exclusivo" i], .flags img[title*="Exclusivo" i]')
        .length > 0;

    const ratingRaw = $item.find(".avaliacoes-star").attr("data-score");
    const clientRating =
      ratingRaw && !Number.isNaN(Number(ratingRaw)) ? Number(ratingRaw) : null;

    const reviewsText = $item.find(".avaliacoes-text").text().trim();
    const reviewsMatch = reviewsText.match(/(\d+)/);
    const clientReviews = reviewsMatch ? Number(reviewsMatch[1]) : null;

    const budgetText = extractBudgetMention(`${title}\n${description}`) || "Aberto";

    results.push({
      platform: "99freelas",
      externalId,
      title,
      description,
      url,
      bidUrl,
      category,
      level,
      tags,
      budgetText,
      publishedAtMs,
      expiresAtMs,
      proposalsCount,
      interestedCount,
      isExclusive,
      clientRating,
      clientReviews,
    });
  });

  return results;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface Scrape99FreelasOptions {
  categories: string[];
  pagesPerCategory: number;
  minDelayMs?: number;
  maxDelayMs?: number;
  onProgress?: (info: { category: string; page: number; count: number }) => void;
}

export async function scrape99FreelasCategories(
  options: Scrape99FreelasOptions,
): Promise<{ jobs: ScrapedJobInput[]; errors: string[] }> {
  const minDelay = options.minDelayMs ?? 3200;
  const maxDelay = options.maxDelayMs ?? 4800;
  const seen = new Map<string, ScrapedJobInput>();
  const errors: string[] = [];

  let requestIndex = 0;

  for (const category of options.categories) {
    for (let page = 1; page <= options.pagesPerCategory; page++) {
      if (requestIndex > 0) {
        const jitter = minDelay + Math.floor(Math.random() * Math.max(1, maxDelay - minDelay));
        await sleep(jitter);
      }
      requestIndex++;

      const url = `${BASE_URL}/projects?order=mais-recentes&categoria=${encodeURIComponent(category)}&page=${page}`;
      const ua = USER_AGENTS[requestIndex % USER_AGENTS.length]!;

      try {
        const res = await fetch(url, {
          headers: {
            "User-Agent": ua,
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
            "Cache-Control": "no-cache",
          },
          signal: AbortSignal.timeout(15000),
        });

        if (!res.ok) {
          errors.push(`99Freelas HTTP ${res.status} em ${category} p.${page}`);
          continue;
        }

        const html = await res.text();
        const parsed = parse99FreelasHtml(html, category);
        for (const item of parsed) {
          seen.set(item.externalId, item);
        }
        options.onProgress?.({ category, page, count: parsed.length });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`Erro ao buscar ${category} p.${page}: ${msg}`);
      }
    }
  }

  return {
    jobs: Array.from(seen.values()),
    errors,
  };
}
