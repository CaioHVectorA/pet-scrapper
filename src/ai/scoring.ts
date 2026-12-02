import type {
  MatchedProfile,
  Platform,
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
  nowMs?: number;
}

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
    profile === "cad_3d" ||
    profile === "multi_squad"
  );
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

export function computeRankingScore(input: RankingInput): ScoreBreakdown {
  const nowMs = input.nowMs ?? Date.now();
  const baseFit = clamp01(input.rawFitScore);

  // Engineering motivation & practical experience boost (+0.08 when reasonably aligned)
  const fitScore =
    isEngineeringProfile(input.matchedProfile) && baseFit >= 0.4
      ? clamp01(baseFit + 0.08)
      : baseFit;

  // Competition curve: proposals weigh 4x extra interested users
  let effectiveCompetition: number | null = null;
  let competitionScore = 0.55; // neutral when platform hides bids (e.g., Upwork public search)

  if (input.platform !== "upwork") {
    const p = Math.max(0, Number(input.proposalsCount || 0));
    const i = Math.max(p, Number(input.interestedCount || 0));
    effectiveCompetition = roundTo(p + 0.25 * Math.max(0, i - p), 2);
    competitionScore = 1 / (1 + Math.pow(effectiveCompetition / 14, 1.6));
  }

  // Adaptive exponential decay half-life: 12h software/IA vs 36h engineering/IoT/3D
  const ageHours = Math.max(0, (nowMs - input.publishedAtMs) / 3_600_000);
  const halfLifeHours = isEngineeringProfile(input.matchedProfile) ? 36 : 12;
  const recencyScore = Math.pow(2, -ageHours / halfLifeHours);

  // ROI + client trust
  const clientTrust = computeClientTrust(input.clientRating);
  const roiScore = clamp01(0.75 * clamp01(input.rawRoiScore) + 0.25 * clientTrust);

  // Sniper de Conversão weights: 30% Fit + 30% Competition + 25% Recency + 15% ROI
  const weightedBase =
    100 *
    (0.3 * fitScore +
      0.3 * competitionScore +
      0.25 * recencyScore +
      0.15 * roiScore);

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

  return {
    finalScore,
    fitScore: roundTo(fitScore, 3),
    competitionScore: roundTo(competitionScore, 3),
    recencyScore: roundTo(recencyScore, 3),
    roiScore: roundTo(roiScore, 3),
    exclusiveBonus,
    halfLifeHours,
    effectiveCompetition,
    ageHours: roundTo(ageHours, 2),
  };
}
