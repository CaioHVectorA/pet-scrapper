import * as cheerio from "cheerio";
import type { ScrapedJobInput } from "../types.ts";

export interface UpworkJsonItem {
  externalId?: string;
  id?: string;
  title?: string;
  description?: string;
  url?: string;
  category?: string;
  level?: string | null;
  budgetText?: string;
  budget?: string;
  tags?: string[];
  skills?: string[];
  publishedAtText?: string;
  publishedAtMs?: number;
}

function stableHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `uw_${(hash >>> 0).toString(16)}`;
}

function normalizeUpworkUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "https://www.upwork.com/nx/search/jobs/";
  if (trimmed.startsWith("http")) return trimmed.split("#")[0] || trimmed;
  return `https://www.upwork.com${trimmed.startsWith("/") ? "" : "/"}${trimmed}`.split(
    "#",
  )[0]!;
}

function extractUpworkId(url: string, title: string, explicitId?: string): string {
  if (explicitId && explicitId.trim()) return explicitId.trim();
  const tildeMatch = url.match(/_~(0?[0-9a-z]+)/i);
  if (tildeMatch?.[1]) return tildeMatch[1];
  return stableHash(`${title}|${url}`);
}

export function parseRelativeEnDateToMs(
  text: string | undefined | null,
  nowMs: number = Date.now(),
): number {
  if (!text) return nowMs;
  const clean = text.toLowerCase().trim();
  if (!clean) return nowMs;

  if (clean.includes("just now") || clean.includes("seconds")) {
    return nowMs;
  }
  if (clean.includes("yesterday")) {
    return nowMs - 24 * 60 * 60_000;
  }

  const numMatch = clean.match(/(\d+)/);
  const qty = numMatch ? Number(numMatch[1]) : 1;

  if (clean.includes("minute")) return nowMs - qty * 60_000;
  if (clean.includes("hour")) return nowMs - qty * 60 * 60_000;
  if (clean.includes("day")) return nowMs - qty * 24 * 60 * 60_000;
  if (clean.includes("week")) return nowMs - qty * 7 * 24 * 60 * 60_000;
  if (clean.includes("month")) return nowMs - qty * 30 * 24 * 60 * 60_000;

  return nowMs;
}

function normalizeJsonItem(item: UpworkJsonItem): ScrapedJobInput | null {
  const title = (item.title || "").trim();
  const description = (item.description || "").trim();
  if (!title || !description) return null;

  const url = normalizeUpworkUrl(item.url || "");
  const externalId = extractUpworkId(url, title, item.externalId || item.id);

  const tags = Array.isArray(item.tags)
    ? item.tags.map((t) => String(t).trim()).filter(Boolean)
    : Array.isArray(item.skills)
      ? item.skills.map((t) => String(t).trim()).filter(Boolean)
      : [];

  const publishedAtMs =
    typeof item.publishedAtMs === "number" && item.publishedAtMs > 0
      ? item.publishedAtMs
      : parseRelativeEnDateToMs(item.publishedAtText);

  return {
    platform: "upwork",
    externalId,
    title,
    description,
    url,
    bidUrl: url,
    category: (item.category || "Upwork").trim(),
    level: item.level ?? null,
    tags,
    budgetText: (item.budgetText || item.budget || "Aberto").trim(),
    publishedAtMs,
    expiresAtMs: null,
    proposalsCount: 0,
    interestedCount: 0,
    isExclusive: false,
    clientRating: null,
    clientReviews: null,
  };
}

export function parseUpworkHtml(html: string): ScrapedJobInput[] {
  const $ = cheerio.load(html);
  const items: ScrapedJobInput[] = [];
  const seen = new Set<string>();

  // 1. Live Upwork Search schema (/nx/search/jobs/)
  $('article.job-tile[data-test="JobTile"], article.job-tile').each((_, elem) => {
    const $card = $(elem);
    const $link = $card
      .find(
        'h2.job-tile-title a[data-test*="job-tile-title-link"], h2.job-tile-title a.air3-link, h2 a',
      )
      .first();
    const title = $link.text().replace(/\s+/g, " ").trim();
    const rawHref = $link.attr("href") || "";
    const url = normalizeUpworkUrl(rawHref);

    const description =
      $card
        .find('div[data-test="UpCLineClamp JobDescription"] p, div[data-test*="JobDescription"]')
        .first()
        .text()
        .replace(/\s+/g, " ")
        .trim() || "";

    if (!title || !description) return;

    const explicitId = $card.attr("data-ev-job-uid") || undefined;
    const externalId = extractUpworkId(url, title, explicitId);
    if (seen.has(externalId)) return;
    seen.add(externalId);

    // Note literal Upwork DOM typo: "job-pubilshed-date"
    const pubText = $card
      .find('small[data-test="job-pubilshed-date"] span, small[data-test="job-published-date"] span')
      .text()
      .trim();

    const jobType = $card
      .find('ul[data-test="JobInfo"] > li[data-test="job-type-label"] strong')
      .text()
      .trim();
    const fixedPrice = $card
      .find('ul[data-test="JobInfo"] > li[data-test="is-fixed-price"] strong')
      .text()
      .trim();
    const level =
      $card
        .find('ul[data-test="JobInfo"] > li[data-test="experience-level"] strong')
        .text()
        .trim() || null;

    const budgetParts = [jobType, fixedPrice].filter(Boolean);
    const budgetText = budgetParts.length > 0 ? budgetParts.join(" • ") : "Aberto";

    const tags = $card
      .find('div[data-test="TokenClamp JobAttrs"] button[data-test="token"] span, .air3-token span')
      .map((_, el) => $(el).text().trim())
      .get()
      .filter(Boolean);

    items.push({
      platform: "upwork",
      externalId,
      title,
      description,
      url,
      bidUrl: url,
      category: "Upwork",
      level,
      tags,
      budgetText,
      publishedAtMs: parseRelativeEnDateToMs(pubText),
      expiresAtMs: null,
      proposalsCount: 0,
      interestedCount: 0,
      isExclusive: false,
      clientRating: null,
      clientReviews: null,
    });
  });

  // 2. Live Upwork SEO skill pages schema (/freelance-jobs/<skill>/)
  $('section.job-tile[data-qa="job-tile"]').each((_, elem) => {
    const $card = $(elem);
    const $link = $card.find('h2 a[data-qa="job-title"], h2 a').first();
    const title = $link.text().replace(/\s+/g, " ").trim();
    const rawHref = $link.attr("href") || "";
    const url = normalizeUpworkUrl(rawHref);

    const description = $card
      .find('p[data-qa="job-description"]')
      .first()
      .text()
      .replace(/\s+/g, " ")
      .trim();

    if (!title || !description) return;

    const externalId = extractUpworkId(url, title);
    if (seen.has(externalId)) return;
    seen.add(externalId);

    const smallTexts = $card
      .find(".mb-6x small.text-muted-on-inverse, small.text-muted-on-inverse")
      .map((_, el) => $(el).text().replace(/\s+/g, " ").trim())
      .get();

    const jobType = smallTexts[0] || "";
    const pubText = smallTexts[1] || "";

    const fixedAmount = $card
      .find('div.icon-content-grid small[data-qa="fixed-price"]')
      .parent()
      .find("strong")
      .first()
      .text()
      .trim();

    const hoursNeeded = $card
      .find('div[data-qa="hours-needed"] strong[data-qa="value"]')
      .first()
      .text()
      .trim();

    const level =
      $card
        .find('div[data-qa="expert-level"] strong[data-qa="value"]')
        .first()
        .text()
        .trim() || null;

    const budgetText =
      [jobType, fixedAmount || hoursNeeded].filter(Boolean).join(" • ") || "Aberto";

    const tags = $card
      .find(".skills-list span.air3-token, [data-qa='ontology-skill'], [data-qa='legacy-skill']")
      .map((_, el) => $(el).text().trim())
      .get()
      .filter(Boolean);

    items.push({
      platform: "upwork",
      externalId,
      title,
      description,
      url,
      bidUrl: url,
      category: "Upwork",
      level,
      tags,
      budgetText,
      publishedAtMs: parseRelativeEnDateToMs(pubText),
      expiresAtMs: null,
      proposalsCount: 0,
      interestedCount: 0,
      isExclusive: false,
      clientRating: null,
      clientReviews: null,
    });
  });

  return items;
}

export function parseUpworkDrop(payload: unknown): ScrapedJobInput[] {
  if (typeof payload === "string") {
    const trimmed = payload.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return parseUpworkDrop(JSON.parse(trimmed));
      } catch {
        return parseUpworkHtml(trimmed);
      }
    }
    return parseUpworkHtml(trimmed);
  }

  if (Array.isArray(payload)) {
    return payload
      .map((entry) => normalizeJsonItem(entry as UpworkJsonItem))
      .filter((x): x is ScrapedJobInput => x !== null);
  }

  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.jobs)) {
      return obj.jobs
        .map((entry) => normalizeJsonItem(entry as UpworkJsonItem))
        .filter((x): x is ScrapedJobInput => x !== null);
    }
    if (typeof obj.html === "string" && obj.html.trim().length > 0) {
      return parseUpworkHtml(obj.html);
    }
    const single = normalizeJsonItem(obj as UpworkJsonItem);
    return single ? [single] : [];
  }

  return [];
}

export function buildUpworkBookmarklet(serverOrigin: string): string {
  const endpoint = `${serverOrigin.replace(/\/$/, "")}/upwork-drop`;
  const code = `(() => {
    const searchCards = Array.from(document.querySelectorAll('article.job-tile[data-test="JobTile"], article.job-tile'));
    const seoCards = searchCards.length ? [] : Array.from(document.querySelectorAll('section.job-tile[data-qa="job-tile"]'));
    let jobs = [];
    if (searchCards.length) {
      jobs = searchCards.map((card) => {
        const a = card.querySelector('h2.job-tile-title a[data-test*="job-tile-title-link"], h2.job-tile-title a.air3-link, h2 a');
        const desc = card.querySelector('div[data-test="UpCLineClamp JobDescription"] p, div[data-test*="JobDescription"]');
        const pub = card.querySelector('small[data-test="job-pubilshed-date"] span, small[data-test="job-published-date"] span');
        const jobType = card.querySelector('ul[data-test="JobInfo"] > li[data-test="job-type-label"] strong');
        const fixed = card.querySelector('ul[data-test="JobInfo"] > li[data-test="is-fixed-price"] strong');
        const lvl = card.querySelector('ul[data-test="JobInfo"] > li[data-test="experience-level"] strong');
        const skills = Array.from(card.querySelectorAll('div[data-test="TokenClamp JobAttrs"] button[data-test="token"] span, .air3-token span')).map(s => s.textContent.trim()).filter(Boolean);
        const bParts = [jobType ? jobType.textContent.trim() : '', fixed ? fixed.textContent.trim() : ''].filter(Boolean);
        return {
          id: card.getAttribute('data-ev-job-uid') || '',
          title: a ? a.textContent.trim() : '',
          url: a ? a.href : location.href,
          description: desc ? desc.innerText.trim() : '',
          budgetText: bParts.length ? bParts.join(' • ') : 'Aberto',
          level: lvl ? lvl.textContent.trim() : null,
          publishedAtText: pub ? pub.textContent.trim() : '',
          tags: skills
        };
      }).filter(j => j.title && j.description);
    } else if (seoCards.length) {
      jobs = seoCards.map((card) => {
        const a = card.querySelector('h2 a[data-qa="job-title"], h2 a');
        const desc = card.querySelector('p[data-qa="job-description"]');
        const smalls = Array.from(card.querySelectorAll('.mb-6x small.text-muted-on-inverse, small.text-muted-on-inverse')).map(s => s.textContent.trim());
        const lvl = card.querySelector('div[data-qa="expert-level"] strong[data-qa="value"]');
        const skills = Array.from(card.querySelectorAll('.skills-list span.air3-token')).map(s => s.textContent.trim()).filter(Boolean);
        return {
          title: a ? a.textContent.trim() : '',
          url: a ? a.href : location.href,
          description: desc ? desc.innerText.trim() : '',
          budgetText: smalls[0] || 'Aberto',
          publishedAtText: smalls[1] || '',
          level: lvl ? lvl.textContent.trim() : null,
          tags: skills
        };
      }).filter(j => j.title && j.description);
    }
    const payload = jobs.length > 0 ? { jobs } : { html: document.body.innerHTML };
    fetch('${endpoint}', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(r => r.json())
      .then(res => alert('PET Scrapper v2 (Upwork): ' + (res.inserted || 0) + ' nova(s) de ' + (res.totalParsed || 0) + ' vagas enviadas!'))
      .catch(err => alert('Erro ao enviar para ${endpoint}: ' + err.message));
  })();`;
  return `javascript:${encodeURIComponent(code.replace(/\s+/g, " "))}`;
}

export function buildUpworkUserscript(serverOrigin: string): string {
  const endpoint = `${serverOrigin.replace(/\/$/, "")}/upwork-drop`;
  return `// ==UserScript==
// @name         PET Elétrica UFF - Upwork Auto Drop
// @namespace    https://peteletrica.uff.br
// @version      1.0.0
// @description  Captura automaticamente vagas visíveis no Upwork (/nx/search/jobs e /freelance-jobs) e envia para o 99-scrapper v2
// @match        https://www.upwork.com/nx/search/jobs*
// @match        https://www.upwork.com/freelance-jobs/*
// @grant        GM_xmlhttpRequest
// @connect      localhost
// @connect      127.0.0.1
// ==/UserScript==

(function () {
  'use strict';
  const ENDPOINT = '${endpoint}';
  let lastDigest = '';

  function collectAndSend() {
    const searchCards = Array.from(document.querySelectorAll('article.job-tile[data-test="JobTile"], article.job-tile'));
    const seoCards = searchCards.length ? [] : Array.from(document.querySelectorAll('section.job-tile[data-qa="job-tile"]'));
    let jobs = [];

    if (searchCards.length) {
      jobs = searchCards.map((card) => {
        const a = card.querySelector('h2.job-tile-title a[data-test*="job-tile-title-link"], h2.job-tile-title a.air3-link, h2 a');
        const desc = card.querySelector('div[data-test="UpCLineClamp JobDescription"] p, div[data-test*="JobDescription"]');
        const pub = card.querySelector('small[data-test="job-pubilshed-date"] span, small[data-test="job-published-date"] span');
        const jobType = card.querySelector('ul[data-test="JobInfo"] > li[data-test="job-type-label"] strong');
        const fixed = card.querySelector('ul[data-test="JobInfo"] > li[data-test="is-fixed-price"] strong');
        const lvl = card.querySelector('ul[data-test="JobInfo"] > li[data-test="experience-level"] strong');
        const skills = Array.from(card.querySelectorAll('div[data-test="TokenClamp JobAttrs"] button[data-test="token"] span, .air3-token span')).map(s => s.textContent.trim()).filter(Boolean);
        const bParts = [jobType ? jobType.textContent.trim() : '', fixed ? fixed.textContent.trim() : ''].filter(Boolean);
        return {
          id: card.getAttribute('data-ev-job-uid') || '',
          title: a ? a.textContent.trim() : '',
          url: a ? a.href : location.href,
          description: desc ? desc.innerText.trim() : '',
          budgetText: bParts.length ? bParts.join(' • ') : 'Aberto',
          level: lvl ? lvl.textContent.trim() : null,
          publishedAtText: pub ? pub.textContent.trim() : '',
          tags: skills
        };
      }).filter(j => j.title && j.description);
    } else if (seoCards.length) {
      jobs = seoCards.map((card) => {
        const a = card.querySelector('h2 a[data-qa="job-title"], h2 a');
        const desc = card.querySelector('p[data-qa="job-description"]');
        const smalls = Array.from(card.querySelectorAll('.mb-6x small.text-muted-on-inverse, small.text-muted-on-inverse')).map(s => s.textContent.trim());
        const lvl = card.querySelector('div[data-qa="expert-level"] strong[data-qa="value"]');
        const skills = Array.from(card.querySelectorAll('.skills-list span.air3-token')).map(s => s.textContent.trim()).filter(Boolean);
        return {
          title: a ? a.textContent.trim() : '',
          url: a ? a.href : location.href,
          description: desc ? desc.innerText.trim() : '',
          budgetText: smalls[0] || 'Aberto',
          publishedAtText: smalls[1] || '',
          level: lvl ? lvl.textContent.trim() : null,
          tags: skills
        };
      }).filter(j => j.title && j.description);
    }

    if (!jobs.length) return;
    const digest = jobs.map(j => j.title).join('|');
    if (digest === lastDigest) return;
    lastDigest = digest;

    GM_xmlhttpRequest({
      method: 'POST',
      url: ENDPOINT,
      headers: { 'Content-Type': 'application/json' },
      data: JSON.stringify({ jobs }),
      onload: (res) => console.log('[PET Upwork Sync]', res.responseText),
      onerror: (err) => console.warn('[PET Upwork Sync Error]', err)
    });
  }

  setTimeout(collectAndSend, 2500);
  setInterval(collectAndSend, 30000);
})();
`;
}
