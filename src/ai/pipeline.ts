import { getGeminiApiKey } from "../config.ts";
import type { AppDatabase } from "../db/index.ts";
import { eventBus } from "../events.ts";
import type { JobRecord, MatchedProfile } from "../types.ts";
import { runStage1WithGemini, runStage2WithGemini } from "./gemini.ts";
import {
  buildHeuristicProposalPreview,
  evaluateGuardrails,
} from "./guardrails.ts";
import { computeRankingScore } from "./scoring.ts";

export interface PipelineHooks {
  onJobApproved?: (job: JobRecord) => Promise<void>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class AiPipelineManager {
  private isProcessing = false;
  private rerunRequested = false;

  constructor(
    private db: AppDatabase,
    private hooks: PipelineHooks = {},
  ) {}

  getStatus() {
    return {
      isProcessing: this.isProcessing,
      geminiConfigured: Boolean(getGeminiApiKey()),
    };
  }

  async analyzeSingleJob(
    jobId: number,
    options: { forceStage2?: boolean } = {},
  ): Promise<JobRecord | null> {
    const job = this.db.getJobById(jobId);
    if (!job) return null;

    const settings = this.db.getRuntimeSettings();
    const guardrails = evaluateGuardrails(job);

    // Stage 0: Deterministic hard guardrail (0 LLM tokens)
    if (guardrails.hardDiscard) {
      const updated = this.db.updateJobAnalysis(job.id, {
        status: "discarded",
        discard_flag: true,
        discard_reason: guardrails.discardReason,
        discard_source: "guardrail",
        matched_profile: "none",
        confidence: 0,
        proposal_text: null,
        estimated_min_brl: null,
        estimated_max_brl: null,
        estimated_days: null,
        technical_hook: null,
        questions: [],
        suggested_squad: [],
        ai_mode: "heuristic_fallback",
      });
      if (updated) eventBus.emit("job_updated", updated);
      return updated;
    }

    const hasGemini = Boolean(getGeminiApiKey());

    if (!hasGemini) {
      // Deterministic local heuristic fallback so UI works immediately without API key
      const shouldApprove =
        options.forceStage2 ||
        (guardrails.matchedHint !== "none" &&
          guardrails.heuristicConfidence >= settings.minConfidence);

      if (!shouldApprove) {
        const updated = this.db.updateJobAnalysis(job.id, {
          status: "discarded",
          discard_flag: true,
          discard_reason:
            guardrails.matchedHint === "none"
              ? "Sem aderência clara às stacks do coletivo (triagem local; configure GEMINI_API_KEY para análise semântica)."
              : `Confiança local (${Math.round(guardrails.heuristicConfidence * 100)}%) abaixo do mínimo (${Math.round(settings.minConfidence * 100)}%).`,
          discard_source: "heuristic",
          matched_profile: guardrails.matchedHint,
          confidence: guardrails.heuristicConfidence,
          proposal_text: null,
          estimated_min_brl: null,
          estimated_max_brl: null,
          estimated_days: null,
          technical_hook: null,
          questions: [],
          suggested_squad: [],
          ai_mode: "heuristic_fallback",
          rank_score: 0,
          fit_score: guardrails.heuristicFitScore,
          competition_score: 0,
          recency_score: 0,
          roi_score: 0,
          score_breakdown: null,
        });
        if (updated) eventBus.emit("job_updated", updated);
        return updated;
      }

      const preview = buildHeuristicProposalPreview(
        job,
        guardrails,
        settings.collectiveName,
      );
      const matchedProfile =
        guardrails.matchedHint === "none"
          ? "fullstack"
          : guardrails.matchedHint;
      const breakdown = computeRankingScore({
        platform: job.platform,
        matchedProfile,
        rawFitScore: guardrails.heuristicFitScore,
        rawRoiScore: guardrails.heuristicRoiScore,
        proposalsCount: job.proposals_count,
        interestedCount: job.interested_count,
        publishedAtMs: job.published_at_ms,
        isExclusive: job.is_exclusive,
        clientRating: job.client_rating,
      });

      const updated = this.db.updateJobAnalysis(job.id, {
        status: "approved",
        discard_flag: false,
        discard_reason: null,
        discard_source: null,
        matched_profile: matchedProfile,
        confidence: guardrails.heuristicConfidence,
        proposal_text: preview.proposalText,
        estimated_min_brl: preview.estimatedMinBRL,
        estimated_max_brl: preview.estimatedMaxBRL,
        estimated_days: preview.estimatedDays,
        technical_hook: preview.technicalHook,
        questions: preview.clarifyingQuestions,
        suggested_squad: preview.suggestedSquad,
        ai_mode: "heuristic_fallback",
        rank_score: breakdown.finalScore,
        fit_score: breakdown.fitScore,
        competition_score: breakdown.competitionScore,
        recency_score: breakdown.recencyScore,
        roi_score: breakdown.roiScore,
        score_breakdown: {
          ...breakdown,
          rawFitScore: guardrails.heuristicFitScore,
          rawRoiScore: guardrails.heuristicRoiScore,
        },
      });

      if (updated) {
        eventBus.emit("job_updated", updated);
        if (this.hooks.onJobApproved && !updated.discord_message_id) {
          await this.hooks.onJobApproved(updated).catch(() => {});
        }
      }
      return updated;
    }

    // Gemini Stage 1 (using ultra-fast flash-lite tier)
    let stage1 = await runStage1WithGemini(
      job,
      guardrails,
      settings.geminiStage1Model || settings.geminiModel,
    );

    if (options.forceStage2 && stage1.discard) {
      // User forced Sniper copy generation from the Web Panel despite Stage 1 score
      const forcedProfile: MatchedProfile =
        guardrails.matchedHint !== "none" ? guardrails.matchedHint : "fullstack";
      stage1 = {
        discard: false,
        reason: `Reanálise forçada pelo usuário (original: ${stage1.reason})`,
        matchedProfile: forcedProfile,
        confidence: Math.max(stage1.confidence, settings.minConfidence),
        fitScore: Math.max(stage1.fitScore, 0.65),
        roiScore: Math.max(stage1.roiScore, 0.6),
        vibeCodable: stage1.vibeCodable,
        isNicheProprietary: stage1.isNicheProprietary,
      };
    }

    if (stage1.discard || (!options.forceStage2 && stage1.confidence < settings.minConfidence)) {
      const reason = stage1.discard
        ? stage1.reason
        : `Confiança ${Math.round(stage1.confidence * 100)}% abaixo do mínimo (${Math.round(settings.minConfidence * 100)}%): ${stage1.reason}`;

      const updated = this.db.updateJobAnalysis(job.id, {
        status: "discarded",
        discard_flag: true,
        discard_reason: reason,
        discard_source: "gemini_stage1",
        matched_profile: "none",
        confidence: stage1.confidence,
        proposal_text: null,
        estimated_min_brl: null,
        estimated_max_brl: null,
        estimated_days: null,
        technical_hook: null,
        questions: [],
        suggested_squad: [],
        ai_mode: "gemini",
        rank_score: 0,
        fit_score: 0,
        competition_score: 0,
        recency_score: 0,
        roi_score: 0,
        score_breakdown: null,
      });
      if (updated) eventBus.emit("job_updated", updated);
      return updated;
    }

    // Gemini Stage 2: Sniper Copywriter
    const stage2 = await runStage2WithGemini(
      job,
      guardrails,
      stage1,
      settings.geminiModel,
    );

    const effectiveRawFit = stage1.isNicheProprietary
      ? Math.min(stage1.fitScore, 0.35)
      : stage1.fitScore;

    const breakdown = computeRankingScore({
      platform: job.platform,
      matchedProfile: stage1.matchedProfile,
      rawFitScore: effectiveRawFit,
      rawRoiScore: stage1.roiScore,
      proposalsCount: job.proposals_count,
      interestedCount: job.interested_count,
      publishedAtMs: job.published_at_ms,
      isExclusive: job.is_exclusive,
      clientRating: job.client_rating,
    });

    const updated = this.db.updateJobAnalysis(job.id, {
      status: "approved",
      discard_flag: false,
      discard_reason: null,
      discard_source: null,
      matched_profile: stage1.matchedProfile,
      confidence: stage1.confidence,
      proposal_text: stage2.proposalText,
      estimated_min_brl: stage2.estimatedMinBRL,
      estimated_max_brl: stage2.estimatedMaxBRL,
      estimated_days: stage2.estimatedDays,
      technical_hook: stage2.technicalHook,
      questions: stage2.clarifyingQuestions,
      suggested_squad: stage2.suggestedSquad,
      ai_mode: "gemini",
      rank_score: breakdown.finalScore,
      fit_score: breakdown.fitScore,
      competition_score: breakdown.competitionScore,
      recency_score: breakdown.recencyScore,
      roi_score: breakdown.roiScore,
      score_breakdown: {
        ...breakdown,
        rawFitScore: effectiveRawFit,
        rawRoiScore: stage1.roiScore,
      },
    });

    if (updated) {
      eventBus.emit("job_updated", updated);
      if (this.hooks.onJobApproved && !updated.discord_message_id) {
        await this.hooks.onJobApproved(updated).catch(() => {});
      }
    }

    return updated;
  }

  async processPendingQueue(options: { includeHeuristicFallback?: boolean } = {}) {
    if (this.isProcessing) {
      this.rerunRequested = true;
      return { queued: 0, alreadyRunning: true };
    }

    this.isProcessing = true;
    eventBus.emit("ai_status", { isProcessing: true });

    let processed = 0;

    try {
      do {
        this.rerunRequested = false;
        const pending = this.db.listPendingAiJobs(
          Boolean(options.includeHeuristicFallback && getGeminiApiKey()),
        );

        for (const job of pending) {
          try {
            await this.analyzeSingleJob(job.id);
            processed++;
          } catch (err) {
            console.error(`[AI Pipeline] Falha ao processar vaga #${job.id}:`, err);
          }
          if (getGeminiApiKey()) {
            await sleep(1400);
          }
        }
      } while (this.rerunRequested);

      eventBus.emit("stats_updated", this.db.getStats());
      return { queued: processed, alreadyRunning: false };
    } finally {
      this.isProcessing = false;
      eventBus.emit("ai_status", { isProcessing: false });
    }
  }
}
