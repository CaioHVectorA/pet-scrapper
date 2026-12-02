import * as cheerio from "cheerio";
import type { ScrapedJobInput } from "../types.ts";

export interface WorkanaJsonItem {
  externalId?: string;
  id?: string;
  title?: string;
  description?: string;
  url?: string;
  category?: string;
  budgetText?: string;
  budget?: string;
  tags?: string[];
  skills?: string[];
  proposalsCount?: number;
  bids?: number | string;
  publishedAtText?: string;
  publishedAtMs?: number;
  clientRating?: number | null;
}

export function parseRelativePtDateToMs(
  text: string | undefined | null,
  nowMs: number = Date.now(),
): number {
  if (!text) return nowMs;
  const clean = text.toLowerCase().replace(/^publicado:\s*/i, "").trim();
  if (!clean) return nowMs;

  if (clean.includes("agora") || clean.includes("instante")) return nowMs;
  if (clean.includes("ontem")) return nowMs - 24 * 60 * 60_000;

  const numMatch = clean.match(/(\d+)/);
  const qty = numMatch ? Number(numMatch[1]) : 1;

  if (clean.includes("min")) return nowMs - qty * 60_000;
  if (clean.includes("hora")) return nowMs - qty * 60 * 60_000;
  if (clean.includes("dia")) return nowMs - qty * 24 * 60 * 60_000;
  if (clean.includes("semana")) return nowMs - qty * 7 * 24 * 60 * 60_000;
  if (clean.includes("mês") || clean.includes("mes")) {
    return nowMs - qty * 30 * 24 * 60 * 60_000;
  }

  return nowMs;
}

function stableHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `wk_${(hash >>> 0).toString(16)}`;
}

function normalizeWorkanaUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "https://www.workana.com/jobs";
  if (trimmed.startsWith("http")) return trimmed.split("#")[0] || trimmed;
  return `https://www.workana.com${trimmed.startsWith("/") ? "" : "/"}${trimmed}`.split("#")[0]!;
}

function extractWorkanaId(url: string, title: string, explicitId?: string): string {
  if (explicitId && explicitId.trim()) return explicitId.trim();
  const slugMatch = url.match(/\/job\/([^/?#]+)/i);
  if (slugMatch?.[1]) return slugMatch[1].slice(0, 120);
  return stableHash(`${title}|${url}`);
}

function normalizeJsonItem(item: WorkanaJsonItem): ScrapedJobInput | null {
  const title = (item.title || "").trim();
  const description = (item.description || "").trim();
  if (!title || !description) return null;

  const url = normalizeWorkanaUrl(item.url || "");
  const externalId = extractWorkanaId(url, title, item.externalId || item.id);

  let proposalsCount = 0;
  if (typeof item.proposalsCount === "number") {
    proposalsCount = item.proposalsCount;
  } else if (typeof item.bids === "number") {
    proposalsCount = item.bids;
  } else if (typeof item.bids === "string") {
    const m = item.bids.match(/\d+/);
    proposalsCount = m ? Number(m[0]) : 0;
  }

  const tags = Array.isArray(item.tags)
    ? item.tags.map((t) => String(t).trim()).filter(Boolean)
    : Array.isArray(item.skills)
      ? item.skills.map((t) => String(t).trim()).filter(Boolean)
      : [];

  return {
    platform: "workana",
    externalId,
    title,
    description,
    url,
    bidUrl: url,
    category: (item.category || "Workana").trim(),
    level: null,
    tags,
    budgetText: (item.budgetText || item.budget || "Aberto").trim(),
    publishedAtMs:
      typeof item.publishedAtMs === "number" && item.publishedAtMs > 0
        ? item.publishedAtMs
        : parseRelativePtDateToMs(item.publishedAtText),
    expiresAtMs: null,
    proposalsCount,
    interestedCount: proposalsCount,
    isExclusive: false,
    clientRating:
      typeof item.clientRating === "number" ? item.clientRating : null,
    clientReviews: null,
  };
}

export function parseWorkanaHtml(html: string): ScrapedJobInput[] {
  const $ = cheerio.load(html);
  const items: ScrapedJobInput[] = [];
  const seen = new Set<string>();

  const cardSelectors = [
    "#projects > .project-item.js-project",
    ".project-item.js-project",
    ".project-item",
    ".js-project",
    "[data-project-id]",
    "article.project",
  ].join(", ");

  const $cards = $(cardSelectors);
  $cards.each((_, elem) => {
    const $card = $(elem);
    const $link = $card
      .find("h2.project-title a, h2 a, h3 a, .project-title a, a[href*='/job/']")
      .first();
    const titleAttr = $link.find("span[title]").first().attr("title");
    const title = (titleAttr || $link.text()).replace(/\s+/g, " ").trim();
    const rawHref = $link.attr("href") || "";
    const url = normalizeWorkanaUrl(rawHref);

    const descHtml =
      $card
        .find(
          ".html-desc.project-details .text-expander-content, .html-desc, .project-details, .project-description, .expander",
        )
        .first()
        .html() ||
      $card.find("p").first().html() ||
      "";
    const description = cheerio
      .load(`<div>${descHtml.replace(/<br\s*\/?>/gi, "\n")}</div>`)("div")
      .text()
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    if (!title || !description) return;

    const explicitId =
      $card.attr("data-project-id") || $card.attr("data-id") || undefined;
    const externalId = extractWorkanaId(url, title, explicitId);
    if (seen.has(externalId)) return;
    seen.add(externalId);

    const budgetText =
      $card
        .find(".project-actions .budget .values > span, p.budget .values, .values, .budget, .project-budget")
        .first()
        .text()
        .replace(/\s+/g, " ")
        .trim() || "Aberto";

    const bidsText = $card.find(".project-main-details .bids, .bids").first().text();
    const bidsMatch = bidsText.match(/(\d+)/);
    const proposalsCount = bidsMatch ? Number(bidsMatch[1]) : 0;

    const dateText =
      $card
        .find(".project-main-details .date, p.date.visible-xs strong")
        .first()
        .text()
        .trim() || "";

    const h3Tags = $card
      .find(".skills a.skill.label.label-info h3")
      .map((_, el) => $(el).text().trim())
      .get()
      .filter(Boolean);
    const tags =
      h3Tags.length > 0
        ? h3Tags
        : $card
            .find(".skills a.skill, .skills a, .skill, .tag")
            .map((_, a) => $(a).text().trim())
            .get()
            .filter(Boolean);

    items.push({
      platform: "workana",
      externalId,
      title,
      description,
      url,
      bidUrl: url,
      category: "Workana",
      level: null,
      tags,
      budgetText,
      publishedAtMs: parseRelativePtDateToMs(dateText),
      expiresAtMs: null,
      proposalsCount,
      interestedCount: proposalsCount,
      isExclusive: false,
      clientRating: null,
      clientReviews: null,
    });
  });

  return items;
}

export function parseWorkanaDrop(payload: unknown): ScrapedJobInput[] {
  if (typeof payload === "string") {
    const trimmed = payload.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return parseWorkanaDrop(JSON.parse(trimmed));
      } catch {
        return parseWorkanaHtml(trimmed);
      }
    }
    return parseWorkanaHtml(trimmed);
  }

  if (Array.isArray(payload)) {
    return payload
      .map((entry) => normalizeJsonItem(entry as WorkanaJsonItem))
      .filter((x): x is ScrapedJobInput => x !== null);
  }

  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.jobs)) {
      return obj.jobs
        .map((entry) => normalizeJsonItem(entry as WorkanaJsonItem))
        .filter((x): x is ScrapedJobInput => x !== null);
    }
    if (typeof obj.html === "string" && obj.html.trim().length > 0) {
      return parseWorkanaHtml(obj.html);
    }
    const single = normalizeJsonItem(obj as WorkanaJsonItem);
    return single ? [single] : [];
  }

  return [];
}

export function buildWorkanaBookmarklet(serverOrigin: string): string {
  const endpoint = `${serverOrigin.replace(/\/$/, "")}/workana-drop`;
  const code = `(() => {
    const cards = Array.from(document.querySelectorAll('#projects > .project-item.js-project, .project-item, .js-project, [data-project-id], article.project'));
    const jobs = cards.map((card) => {
      const a = card.querySelector('h2.project-title a, h2 a, h3 a, .project-title a, a[href*="/job/"]');
      const titleSpan = a ? a.querySelector('span[title]') : null;
      const desc = card.querySelector('.html-desc.project-details .text-expander-content, .html-desc, .project-details, .project-description, p');
      const budget = card.querySelector('.project-actions .budget .values > span, p.budget .values, .values, .budget');
      const bids = card.querySelector('.project-main-details .bids, .bids');
      const dateEl = card.querySelector('.project-main-details .date, p.date.visible-xs strong');
      const h3Skills = Array.from(card.querySelectorAll('.skills a.skill.label.label-info h3')).map(s => s.textContent.trim()).filter(Boolean);
      const skills = h3Skills.length ? h3Skills : Array.from(card.querySelectorAll('.skills a, .skill, .tag')).map(s => s.textContent.trim()).filter(Boolean);
      return {
        id: card.getAttribute('data-project-id') || card.getAttribute('data-id') || '',
        title: titleSpan ? titleSpan.getAttribute('title').trim() : (a ? a.textContent.trim() : ''),
        url: a ? a.href : location.href,
        description: desc ? desc.innerText.trim() : '',
        budgetText: budget ? budget.textContent.replace(/\\s+/g, ' ').trim() : 'Aberto',
        bids: bids ? bids.textContent : '0',
        publishedAtText: dateEl ? dateEl.textContent.trim() : '',
        tags: skills
      };
    }).filter(j => j.title && j.description);
    const payload = jobs.length > 0 ? { jobs } : { html: document.body.innerHTML };
    fetch('${endpoint}', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(r => r.json())
      .then(res => alert('PET Scrapper v2 (Workana): ' + (res.inserted || 0) + ' nova(s) de ' + (res.totalParsed || 0) + ' vagas enviadas!'))
      .catch(err => alert('Erro ao enviar para ${endpoint}: ' + err.message));
  })();`;
  return `javascript:${encodeURIComponent(code.replace(/\s+/g, " "))}`;
}

export function buildWorkanaUserscript(serverOrigin: string): string {
  const endpoint = `${serverOrigin.replace(/\/$/, "")}/workana-drop`;
  return `// ==UserScript==
// @name         PET Elétrica UFF - Workana Auto Drop
// @namespace    https://peteletrica.uff.br
// @version      1.1.0
// @description  Captura automaticamente as vagas visíveis no Workana e envia para o 99-scrapper v2
// @match        https://www.workana.com/jobs*
// @match        https://www.workana.com/pt/jobs*
// @grant        GM_xmlhttpRequest
// @connect      localhost
// @connect      127.0.0.1
// ==/UserScript==

(function () {
  'use strict';
  const ENDPOINT = '${endpoint}';
  let lastDigest = '';

  function collectAndSend() {
    const cards = Array.from(document.querySelectorAll('#projects > .project-item.js-project, .project-item, .js-project, [data-project-id], article.project'));
    if (!cards.length) return;

    const jobs = cards.map((card) => {
      const a = card.querySelector('h2.project-title a, h2 a, h3 a, .project-title a, a[href*="/job/"]');
      const titleSpan = a ? a.querySelector('span[title]') : null;
      const desc = card.querySelector('.html-desc.project-details .text-expander-content, .html-desc, .project-details, .project-description, p');
      const budget = card.querySelector('.project-actions .budget .values > span, p.budget .values, .values, .budget');
      const bids = card.querySelector('.project-main-details .bids, .bids');
      const dateEl = card.querySelector('.project-main-details .date, p.date.visible-xs strong');
      const h3Skills = Array.from(card.querySelectorAll('.skills a.skill.label.label-info h3')).map(s => s.textContent.trim()).filter(Boolean);
      const skills = h3Skills.length ? h3Skills : Array.from(card.querySelectorAll('.skills a, .skill, .tag')).map(s => s.textContent.trim()).filter(Boolean);
      return {
        id: card.getAttribute('data-project-id') || card.getAttribute('data-id') || '',
        title: titleSpan ? titleSpan.getAttribute('title').trim() : (a ? a.textContent.trim() : ''),
        url: a ? a.href : location.href,
        description: desc ? desc.innerText.trim() : '',
        budgetText: budget ? budget.textContent.replace(/\\s+/g, ' ').trim() : 'Aberto',
        bids: bids ? bids.textContent : '0',
        publishedAtText: dateEl ? dateEl.textContent.trim() : '',
        tags: skills
      };
    }).filter(j => j.title && j.description);

    if (!jobs.length) return;
    const digest = jobs.map(j => j.title).join('|');
    if (digest === lastDigest) return;
    lastDigest = digest;

    GM_xmlhttpRequest({
      method: 'POST',
      url: ENDPOINT,
      headers: { 'Content-Type': 'application/json' },
      data: JSON.stringify({ jobs }),
      onload: (res) => console.log('[PET Workana Sync]', res.responseText),
      onerror: (err) => console.warn('[PET Workana Sync Error]', err)
    });
  }

  setTimeout(collectAndSend, 2000);
  setInterval(collectAndSend, 30000);
})();
`;
}

export function build99FreelasPrefillBookmarklet(): string {
  const code = `(async () => {
    const text = await navigator.clipboard.readText().catch(() => '');
    const ta = document.querySelector('textarea[name*="proposta" i], textarea[id*="proposta" i], textarea');
    if (!ta) {
      alert('Abra a página de envio de proposta do 99Freelas primeiro.');
      return;
    }
    if (!text) {
      alert('Copie a proposta no painel do PET Scrapper v2 clicando em [Assumir & Copiar] antes!');
      return;
    }
    ta.focus();
    ta.value = text;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.dispatchEvent(new Event('change', { bubbles: true }));
    ta.scrollIntoView({ behavior: 'smooth', block: 'center' });
  })();`;
  return `javascript:${encodeURIComponent(code.replace(/\s+/g, " "))}`;
}
