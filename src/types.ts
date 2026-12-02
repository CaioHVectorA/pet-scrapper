export type Platform = "99freelas" | "freelancer" | "workana" | "upwork";

export type JobStatus =
  | "pending_ai"
  | "approved"
  | "discarded"
  | "locked_by_user"
  | "sent";

export type MatchedProfile =
  | "fullstack"
  | "ai_automation"
  | "iot_hardware"
  | "cad_3d"
  | "multi_squad"
  | "none";

export type DiscardSource =
  | "guardrail"
  | "heuristic"
  | "gemini_stage1"
  | "manual";

export type AiMode = "gemini" | "heuristic_fallback";

export interface ScrapedJobInput {
  platform: Platform;
  externalId: string;
  title: string;
  description: string;
  url: string;
  bidUrl?: string | null;
  category?: string | null;
  level?: string | null;
  tags: string[];
  budgetText?: string | null;
  publishedAtMs: number;
  expiresAtMs?: number | null;
  proposalsCount: number;
  interestedCount: number;
  isExclusive: boolean;
  clientRating?: number | null;
  clientReviews?: number | null;
}

export type PricingStrategy =
  | "full_margin"
  | "competitive_sniper"
  | "aggressive"
  | "saturated_caution";

export interface PricingMetrics {
  fairMarketBRL: number;
  fairMarketSource:
    | "explicit_and_ai"
    | "explicit"
    | "ai_stage2"
    | "ai_stage1"
    | "profile_baseline";
  recommendedBidBRL: number;
  competitiveMinBRL: number;
  competitiveMaxBRL: number;
  floorBRL: number;
  belowFloorWarning: boolean;
  competitionMultiplier: number;
  discountPct: number;
  estimatedDays: number;
  dailyRateBRL: number;
  strategy: PricingStrategy;
  strategyLabel: string;
  rationale: string;
}

export interface ScoreBreakdown {
  finalScore: number;
  fitScore: number;
  competitionScore: number;
  recencyScore: number;
  payScore: number;
  roiScore: number;
  detectedPayBRL: number | null;
  paySource: "explicit" | "ai_estimate" | "unknown";
  exclusiveBonus: number;
  halfLifeHours: number;
  effectiveCompetition: number | null;
  ageHours: number;
  pricing?: PricingMetrics;
  rawFitScore?: number;
  rawRoiScore?: number;
  aiMarketMinBRL?: number | null;
  aiMarketMaxBRL?: number | null;
  vibeCodable?: boolean;
}

export interface JobRecord {
  id: number;
  platform: Platform;
  external_id: string;
  title: string;
  description: string;
  url: string;
  bid_url: string | null;
  category: string | null;
  level: string | null;
  tags: string[];
  budget_text: string | null;
  published_at_ms: number;
  expires_at_ms: number | null;
  proposals_count: number;
  interested_count: number;
  is_exclusive: boolean;
  client_rating: number | null;
  client_reviews: number | null;
  status: JobStatus;
  discard_flag: boolean;
  discard_reason: string | null;
  discard_source: DiscardSource | null;
  matched_profile: MatchedProfile;
  confidence: number;
  proposal_text: string | null;
  estimated_min_brl: number | null;
  estimated_max_brl: number | null;
  estimated_days: number | null;
  technical_hook: string | null;
  questions: string[];
  suggested_squad: string[];
  ai_mode: AiMode | null;
  rank_score: number;
  fit_score: number;
  competition_score: number;
  recency_score: number;
  pay_score: number;
  roi_score: number;
  detected_pay_brl: number | null;
  score_breakdown: ScoreBreakdown | null;
  locked_by: string | null;
  locked_at: string | null;
  discord_message_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Stage1Result {
  discard: boolean;
  reason: string;
  matchedProfile: MatchedProfile;
  confidence: number;
  fitScore: number;
  roiScore: number;
  estimatedBudgetBRL: number | null;
  vibeCodable: boolean;
  isNicheProprietary: boolean;
}

export interface Stage2Result {
  proposalText: string;
  estimatedMinBRL: number;
  estimatedMaxBRL: number;
  estimatedDays: number;
  suggestedSquad: string[];
  technicalHook: string;
  clarifyingQuestions: string[];
}

export interface GuardrailEvaluation {
  hardDiscard: boolean;
  discardReason: string | null;
  matchedHint: MatchedProfile;
  heuristicConfidence: number;
  heuristicFitScore: number;
  heuristicRoiScore: number;
  isObscureProprietary: boolean;
  detectedKeywords: string[];
  ageMinutes: number;
  competitionBand: "low" | "medium" | "high";
  extractedBudgetBRL: number | null;
}

export interface RuntimeSettings {
  collectiveName: string;
  geminiModel: string;
  geminiStage1Model: string;
  geminiApiKeyConfigured: boolean;
  pollIntervalMinutes: number;
  pollPagesPerCategory: number;
  freelas99Categories: string[];
  freelancerEnabled: boolean;
  freelancerQueries: string[];
  freelancerLanguages: string[];
  minConfidence: number;
  autoPollEnabled: boolean;
}

export interface JobFilter {
  status?: JobStatus | "all";
  profile?: MatchedProfile | "all";
  platform?: Platform | "all";
  q?: string;
  minConfidence?: number;
  sort?: "score" | "recent";
  limit?: number;
}

export interface ScrapeRunRecord {
  id: number;
  platform: Platform;
  started_at: string;
  finished_at: string | null;
  fetched_count: number;
  inserted_count: number;
  status: "running" | "success" | "error";
  error: string | null;
}

export interface DashboardStats {
  total: number;
  pending_ai: number;
  approved: number;
  locked_by_user: number;
  sent: number;
  discarded: number;
  by_platform: Record<Platform, number>;
  by_profile: Record<string, number>;
  last_runs: ScrapeRunRecord[];
}
