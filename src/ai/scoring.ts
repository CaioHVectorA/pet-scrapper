import type {
  MatchedProfile,
  Platform,
  PricingMetrics,
  PricingStrategy,
  ScoreBreakdown,
} from "../types.ts";

export interface RankingInput {
  platform: Platform;
  matchedProfile: MatchedProfile;
  rawFitScore: number;
  rawRoiScore: number;
  proposalsCount: number;
  interestedCount: number;
  publishedAtMs: number;
  isExclusive: boolean;
  clientRating: number | null;
  budgetText?: string | null;
  description?: string;
  aiEstimatedBudgetBRL?: number | null;
  aiMarketMinBRL?: number | null;
  aiMarketMaxBRL?: number | null;
  estimatedDays?: number | null;
  vibeCodable?: boolean;
  nowMs?: number;
}

const FX_TO_BRL: Record<string, number> = {
  BRL: 1,
  USD: 5.8,
  EUR: 6.3,
  GBP: 7.4,
  INR: 0.068,
};

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

export function isEngineeringProfile(profile: MatchedProfile): boolean {
  return (
    profile === "iot_hardware" ||
    profile === "multi_squad"
  );
}

export function parseLocalizedNumber(raw: string): number | null {
  const s = raw.trim().replace(/\s+/g, "");
  if (!s) return null;

  // 1.500,00 (BR/EU with comma decimal)
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(s)) {
    return Number(s.replace(/\./g, "").replace(",", "."));
  }
  // 1,500.00 (US with comma thousands and dot decimal)
  if (/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(s)) {
    return Number(s.replace(/,/g, ""));
  }
  // 1.800 (BR thousands without decimals)
  if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) {
    return Number(s.replace(/\./g, ""));
  }
  // 1,800 (US thousands without decimals)
  if (/^\d{1,3}(?:,\d{3})+$/.test(s)) {
    return Number(s.replace(/,/g, ""));
  }
  // 1200,50
  if (/^\d+,\d{1,2}$/.test(s)) {
    return Number(s.replace(",", "."));
  }

  const parsed = Number(s.replace(/,/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function detectCurrencyMultiplier(snippet: string): number {
  const upper = snippet.toUpperCase();
  if (upper.includes("R$") || upper.includes("BRL")) return FX_TO_BRL.BRL!;
  if (upper.includes("€") || upper.includes("EUR")) return FX_TO_BRL.EUR!;
  if (upper.includes("£") || upper.includes("GBP")) return FX_TO_BRL.GBP!;
  if (upper.includes("₹") || upper.includes("INR")) return FX_TO_BRL.INR!;
  if (upper.includes("USD") || upper.includes("US$") || upper.includes("$")) {
    return FX_TO_BRL.USD!;
  }
  return 1;
}

export function parsePayToBRL(text: string | null | undefined): number | null {
  if (!text) return null;
  const clean = text.trim();
  if (!clean || /^aberto$/i.test(clean)) return null;

  const lessThanMatch = clean.match(
    /(?:menos\s+de|less\s+than)\s+(R\$|US\$|USD|EUR|€|£|GBP|\$)\s*([\d.,]+)/i,
  );
  if (lessThanMatch?.[2]) {
    const val = parseLocalizedNumber(lessThanMatch[2]);
    if (val) {
      const mult = detectCurrencyMultiplier(lessThanMatch[1] || "");
      return Math.round(val * 0.7 * mult);
    }
  }

  const currencyRangeRe =
    /(R\$|US\$|USD|EUR|GBP|INR|€|£|₹|\$)\s*([\d.,]+)(?:\s*(?:-|–|—|a|até|to)\s*(?:R\$|US\$|USD|EUR|GBP|INR|€|£|₹|\$)?\s*([\d.,]+))?(?:\s*([A-Z]{3}))?(\s*\/\s*(?:h|hr|hora|hour))?/i;
  const m = clean.match(currencyRangeRe);
  if (!m?.[2]) return null;

  const n1 = parseLocalizedNumber(m[2]);
  if (!n1 || n1 <= 0) return null;

  const n2 = m[3] ? parseLocalizedNumber(m[3]) : null;
  const baseVal = n2 && n2 >= n1 ? (n1 + n2) / 2 : n1;
  const currencyToken = `${m[1] || ""} ${m[4] || ""}`;
  const mult = detectCurrencyMultiplier(currencyToken);
  const isHourly = Boolean(m[5]) || /\/\s*(?:h|hr|hora|hour)\b/i.test(clean);
  const projectVal = isHourly ? baseVal * 20 : baseVal;

  return Math.max(10, Math.round(projectVal * mult));
}

export function computePayScore(brl: number | null | undefined): number {
  if (brl === null || brl === undefined || !Number.isFinite(brl) || brl <= 0) {
    return 0.5; // Neutral when budget is unknown
  }
  const score = Math.log(Math.max(50, brl) / 80) / Math.log(5000 / 80);
  return roundTo(Math.max(0.05, Math.min(1, score)), 3);
}

export function computeClientTrust(clientRating: number | null | undefined): number {
  if (clientRating === null || clientRating === undefined || !Number.isFinite(clientRating)) {
    return 0.6;
  }
  if (clientRating >= 4.7) return 1.0;
  if (clientRating >= 4.0) return 0.8;
  if (clientRating >= 3.5) return 0.55;
  return 0.25;
}

const PROFILE_MARKET_BASELINE_BRL: Record<MatchedProfile, number> = {
  multi_squad: 1400,
  iot_hardware: 1100,
  ai_automation: 900,
  fullstack: 850,
  cad_3d: 450,
  none: 700,
};

function roundNiceBRL(val: number): number {
  if (!Number.isFinite(val) || val <= 0) return 50;
  if (val >= 400) return Math.round(val / 50) * 50;
  return Math.max(50, Math.round(val / 10) * 10);
}

export interface CompetitivePricingInput {
  platform: Platform;
  matchedProfile: MatchedProfile;
  proposalsCount: number;
  interestedCount: number;
  isExclusive: boolean;
  explicitPayBRL: number | null;
  aiEstimatedBudgetBRL?: number | null;
  aiMarketMinBRL?: number | null;
  aiMarketMaxBRL?: number | null;
  estimatedDays?: number | null;
  vibeCodable?: boolean;
  effectiveCompetition: number | null;
}

export function computeCompetitivePricing(
  input: CompetitivePricingInput,
): PricingMetrics {
  const hasExplicit =
    typeof input.explicitPayBRL === "number" && input.explicitPayBRL > 0;
  const hasStage2 =
    typeof input.aiMarketMinBRL === "number" &&
    input.aiMarketMinBRL > 0 &&
    typeof input.aiMarketMaxBRL === "number" &&
    input.aiMarketMaxBRL > 0;
  const hasStage1 =
    typeof input.aiEstimatedBudgetBRL === "number" &&
    input.aiEstimatedBudgetBRL > 0;

  let fairMarketBRL: number;
  let fairMarketSource: PricingMetrics["fairMarketSource"];

  if (hasStage2) {
    const aiMid = Math.round(
      ((input.aiMarketMinBRL as number) + (input.aiMarketMaxBRL as number)) / 2,
    );
    if (hasExplicit) {
      fairMarketBRL = Math.round(
        0.65 * (input.explicitPayBRL as number) + 0.35 * aiMid,
      );
      fairMarketSource = "explicit_and_ai";
    } else {
      fairMarketBRL = aiMid;
      fairMarketSource = "ai_stage2";
    }
  } else if (hasExplicit) {
    fairMarketBRL = Math.round(input.explicitPayBRL as number);
    fairMarketSource = "explicit";
  } else if (hasStage1) {
    fairMarketBRL = Math.round(input.aiEstimatedBudgetBRL as number);
    fairMarketSource = "ai_stage1";
  } else {
    fairMarketBRL = PROFILE_MARKET_BASELINE_BRL[input.matchedProfile] ?? 850;
    fairMarketSource = "profile_baseline";
  }

  fairMarketBRL = Math.max(50, fairMarketBRL);

  let estimatedDays: number;
  if (typeof input.estimatedDays === "number" && input.estimatedDays > 0) {
    estimatedDays = Math.max(1, Math.round(input.estimatedDays));
  } else if (input.matchedProfile === "cad_3d") {
    estimatedDays = Math.max(2, Math.min(10, Math.round(fairMarketBRL / 200)));
  } else if (isEngineeringProfile(input.matchedProfile)) {
    estimatedDays = Math.max(3, Math.min(25, Math.round(fairMarketBRL / 260)));
  } else {
    estimatedDays = Math.max(2, Math.min(20, Math.round(fairMarketBRL / 280)));
  }

  const comp = input.effectiveCompetition ?? 8;
  let multiplier = 0.66 + 0.34 / (1 + Math.pow(comp / 11, 1.2));
  if (input.isExclusive) {
    multiplier = Math.min(1.0, multiplier + 0.05);
  }
  if (
    input.vibeCodable &&
    (input.matchedProfile === "fullstack" ||
      input.matchedProfile === "ai_automation") &&
    comp >= 6
  ) {
    multiplier = Math.max(0.64, multiplier - 0.03);
  }
  multiplier = roundTo(multiplier, 3);

  const absFloor =
    input.matchedProfile === "cad_3d"
      ? 150
      : isEngineeringProfile(input.matchedProfile)
        ? 350
        : 250;
  const dailyFloor =
    input.matchedProfile === "cad_3d"
      ? 80
      : isEngineeringProfile(input.matchedProfile)
        ? 140
        : 110;

  const idealFloor = Math.max(absFloor, Math.round(estimatedDays * dailyFloor));
  const belowFloorWarning = fairMarketBRL < absFloor;
  const floorBRL = belowFloorWarning
    ? Math.max(50, Math.round(fairMarketBRL * 0.75))
    : Math.min(fairMarketBRL, idealFloor);

  const rawBid = Math.max(floorBRL, fairMarketBRL * multiplier);
  const recommendedBidBRL = Math.max(
    floorBRL,
    Math.min(fairMarketBRL, roundNiceBRL(rawBid)),
  );
  const competitiveMinBRL = Math.max(
    floorBRL,
    Math.min(recommendedBidBRL, roundNiceBRL(recommendedBidBRL * 0.9)),
  );
  const competitiveMaxBRL = Math.max(
    recommendedBidBRL,
    Math.min(
      fairMarketBRL,
      roundNiceBRL(Math.max(recommendedBidBRL * 1.1, recommendedBidBRL + 50)),
    ),
  );

  const discountPct = Math.max(
    0,
    Math.round((1 - recommendedBidBRL / Math.max(1, fairMarketBRL)) * 100),
  );
  const dailyRateBRL = Math.round(
    recommendedBidBRL / Math.max(1, estimatedDays),
  );

  let strategy: PricingStrategy;
  let strategyLabel: string;
  if (comp <= 4) {
    strategy = "full_margin";
    strategyLabel = "Margem Cheia (Baixa Disputa)";
  } else if (comp <= 12) {
    strategy = "competitive_sniper";
    strategyLabel = "Sniper Competitivo";
  } else if (comp <= 25) {
    strategy = "aggressive";
    strategyLabel = "Agressivo (Alta Disputa)";
  } else {
    strategy = "saturated_caution";
    strategyLabel = "Saturado (Margem Apertada)";
  }

  const rationale = `Justo ~R$ ${fairMarketBRL} • ajuste -${discountPct}% (${input.proposalsCount} prop. / ${input.interestedCount} int.) → lance alvo R$ ${recommendedBidBRL} (~R$ ${dailyRateBRL}/dia em ${estimatedDays}d)`;

  return {
    fairMarketBRL,
    fairMarketSource,
    recommendedBidBRL,
    competitiveMinBRL,
    competitiveMaxBRL,
    floorBRL,
    belowFloorWarning,
    competitionMultiplier: multiplier,
    discountPct,
    estimatedDays,
    dailyRateBRL,
    strategy,
    strategyLabel,
    rationale,
  };
}

export function computeRankingScore(input: RankingInput): ScoreBreakdown {
  const nowMs = input.nowMs ?? Date.now();
  const baseFit = clamp01(input.rawFitScore);

  // Priority by strategic fit:
  // - Engineering / IoT / Multi-Squad: +0.08 boost
  // - Full-Stack / IA: neutral
  // - Standalone 3D Printing/CAD: -0.12 (lower priority than Eng & Dev)
  let fitScore = baseFit;
  if (isEngineeringProfile(input.matchedProfile) && baseFit >= 0.4) {
    fitScore = clamp01(baseFit + 0.08);
  } else if (input.matchedProfile === "cad_3d") {
    fitScore = clamp01(baseFit - 0.12);
  }

  // Competition curve: proposals weigh 4x extra interested users
  let effectiveCompetition: number | null = null;
  let competitionScore = 0.55; // neutral when platform hides bids (e.g., Upwork public search)

  if (input.platform !== "upwork") {
    const p = Math.max(0, Number(input.proposalsCount || 0));
    const i = Math.max(p, Number(input.interestedCount || 0));
    effectiveCompetition = roundTo(p + 0.25 * Math.max(0, i - p), 2);
    competitionScore = 1 / (1 + Math.pow(effectiveCompetition / 14, 1.6));
  }

  // Adaptive exponential decay half-life: 36h IoT/Multi-Squad, 24h 3D Printing, 12h Software/IA
  const ageHours = Math.max(0, (nowMs - input.publishedAtMs) / 3_600_000);
  const halfLifeHours = isEngineeringProfile(input.matchedProfile)
    ? 36
    : input.matchedProfile === "cad_3d"
      ? 24
      : 12;
  const recencyScore = Math.pow(2, -ageHours / halfLifeHours);

  // Pay detection: explicit platform/description budget first, else Gemini Stage 1 estimate
  const explicitPay =
    parsePayToBRL(input.budgetText) ?? parsePayToBRL(input.description);
  let detectedPayBRL: number | null = null;
  let paySource: ScoreBreakdown["paySource"] = "unknown";

  if (explicitPay && explicitPay > 0) {
    detectedPayBRL = explicitPay;
    paySource = "explicit";
  } else if (
    typeof input.aiEstimatedBudgetBRL === "number" &&
    input.aiEstimatedBudgetBRL > 0
  ) {
    detectedPayBRL = Math.round(input.aiEstimatedBudgetBRL);
    paySource = "ai_estimate";
  }

  const payScore = computePayScore(detectedPayBRL);

  // ROI + client trust
  const clientTrust = computeClientTrust(input.clientRating);
  const roiScore = clamp01(0.75 * clamp01(input.rawRoiScore) + 0.25 * clientTrust);

  // 5-factor Sniper de Conversão: 28% Fit + 25% Competition + 8% Recency + 17% Pay + 22% ROI
  const weightedBase =
    100 *
    (0.28 * fitScore +
      0.25 * competitionScore +
      0.08 * recencyScore +
      0.17 * payScore +
      0.22 * roiScore);

  // Anti-noise damping so fresh low-fit projects don't outrank strong engineering matches
  const damped =
    fitScore < 0.5 ? weightedBase * (0.5 + fitScore) : weightedBase;

  // +6 pts bonus for 99Freelas Exclusive Pro (less early competition in first 24h)
  const exclusiveBonus =
    input.platform === "99freelas" && input.isExclusive && fitScore >= 0.5
      ? 6
      : 0;

  const finalScore = Math.max(
    0,
    Math.min(100, roundTo(damped + exclusiveBonus, 1)),
  );

  const pricing = computeCompetitivePricing({
    platform: input.platform,
    matchedProfile: input.matchedProfile,
    proposalsCount: Number(input.proposalsCount || 0),
    interestedCount: Number(input.interestedCount || 0),
    isExclusive: input.isExclusive,
    explicitPayBRL: explicitPay,
    aiEstimatedBudgetBRL: input.aiEstimatedBudgetBRL,
    aiMarketMinBRL: input.aiMarketMinBRL,
    aiMarketMaxBRL: input.aiMarketMaxBRL,
    estimatedDays: input.estimatedDays,
    vibeCodable: input.vibeCodable,
    effectiveCompetition,
  });

  return {
    finalScore,
    fitScore: roundTo(fitScore, 3),
    competitionScore: roundTo(competitionScore, 3),
    recencyScore: roundTo(recencyScore, 3),
    payScore: roundTo(payScore, 3),
    roiScore: roundTo(roiScore, 3),
    detectedPayBRL,
    paySource,
    exclusiveBonus,
    halfLifeHours,
    effectiveCompetition,
    ageHours: roundTo(ageHours, 2),
    pricing,
  };
}
