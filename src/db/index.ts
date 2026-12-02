import { Database } from "bun:sqlite";
import { computeRankingScore } from "../ai/scoring.ts";
import { DB_PATH, getEnvDefaults, getGeminiApiKey, setRuntimeGeminiApiKey } from "../config.ts";
import type {
  AiMode,
  DashboardStats,
  DiscardSource,
  JobFilter,
  JobRecord,
  JobStatus,
  MatchedProfile,
  Platform,
  RuntimeSettings,
  ScoreBreakdown,
  ScrapedJobInput,
  ScrapeRunRecord,
} from "../types.ts";

interface RawJobRow {
  id: number;
  platform: Platform;
  external_id: string;
  title: string;
  description: string;
  url: string;
  bid_url: string | null;
  category: string | null;
  level: string | null;
  tags_json: string;
  budget_text: string | null;
  published_at_ms: number;
  expires_at_ms: number | null;
  proposals_count: number;
  interested_count: number;
  is_exclusive: number;
  client_rating: number | null;
  client_reviews: number | null;
  status: JobStatus;
  discard_flag: number;
  discard_reason: string | null;
  discard_source: DiscardSource | null;
  matched_profile: MatchedProfile;
  confidence: number;
  proposal_text: string | null;
  estimated_min_brl: number | null;
  estimated_max_brl: number | null;
  estimated_days: number | null;
  technical_hook: string | null;
  questions_json: string;
  suggested_squad_json: string;
  ai_mode: AiMode | null;
  rank_score: number;
  fit_score: number;
  competition_score: number;
  recency_score: number;
  pay_score: number;
  roi_score: number;
  detected_pay_brl: number | null;
  score_breakdown_json: string;
  locked_by: string | null;
  locked_at: string | null;
  discord_message_id: string | null;
  created_at: string;
  updated_at: string;
}

function safeParseJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function safeParseBreakdown(raw: string | null | undefined): ScoreBreakdown | null {
  if (!raw || raw === "{}") return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ScoreBreakdown>;
    if (typeof parsed.finalScore !== "number") return null;
    return parsed as ScoreBreakdown;
  } catch {
    return null;
  }
}

function mapJobRow(row: RawJobRow): JobRecord {
  return {
    id: row.id,
    platform: row.platform,
    external_id: row.external_id,
    title: row.title,
    description: row.description,
    url: row.url,
    bid_url: row.bid_url,
    category: row.category,
    level: row.level,
    tags: safeParseJsonArray(row.tags_json),
    budget_text: row.budget_text,
    published_at_ms: row.published_at_ms,
    expires_at_ms: row.expires_at_ms,
    proposals_count: row.proposals_count,
    interested_count: row.interested_count,
    is_exclusive: Boolean(row.is_exclusive),
    client_rating: row.client_rating,
    client_reviews: row.client_reviews,
    status: row.status,
    discard_flag: Boolean(row.discard_flag),
    discard_reason: row.discard_reason,
    discard_source: row.discard_source,
    matched_profile: row.matched_profile,
    confidence: row.confidence,
    proposal_text: row.proposal_text,
    estimated_min_brl: row.estimated_min_brl,
    estimated_max_brl: row.estimated_max_brl,
    estimated_days: row.estimated_days,
    technical_hook: row.technical_hook,
    questions: safeParseJsonArray(row.questions_json),
    suggested_squad: safeParseJsonArray(row.suggested_squad_json),
    ai_mode: row.ai_mode,
    rank_score: Number(row.rank_score || 0),
    fit_score: Number(row.fit_score || 0),
    competition_score: Number(row.competition_score || 0),
    recency_score: Number(row.recency_score || 0),
    pay_score: Number(row.pay_score || 0),
    roi_score: Number(row.roi_score || 0),
    detected_pay_brl: row.detected_pay_brl ?? null,
    score_breakdown: safeParseBreakdown(row.score_breakdown_json),
    locked_by: row.locked_by,
    locked_at: row.locked_at,
    discord_message_id: row.discord_message_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function createAppDatabase(dbPath: string = DB_PATH) {
  const db = new Database(dbPath, { create: true });

  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL,
      external_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      url TEXT NOT NULL,
      bid_url TEXT,
      category TEXT,
      level TEXT,
      tags_json TEXT NOT NULL DEFAULT '[]',
      budget_text TEXT,
      published_at_ms INTEGER NOT NULL,
      expires_at_ms INTEGER,
      proposals_count INTEGER NOT NULL DEFAULT 0,
      interested_count INTEGER NOT NULL DEFAULT 0,
      is_exclusive INTEGER NOT NULL DEFAULT 0,
      client_rating REAL,
      client_reviews INTEGER,
      status TEXT NOT NULL DEFAULT 'pending_ai',
      discard_flag INTEGER NOT NULL DEFAULT 0,
      discard_reason TEXT,
      discard_source TEXT,
      matched_profile TEXT NOT NULL DEFAULT 'none',
      confidence REAL NOT NULL DEFAULT 0,
      proposal_text TEXT,
      estimated_min_brl INTEGER,
      estimated_max_brl INTEGER,
      estimated_days INTEGER,
      technical_hook TEXT,
      questions_json TEXT NOT NULL DEFAULT '[]',
      suggested_squad_json TEXT NOT NULL DEFAULT '[]',
      ai_mode TEXT,
      rank_score REAL NOT NULL DEFAULT 0,
      fit_score REAL NOT NULL DEFAULT 0,
      competition_score REAL NOT NULL DEFAULT 0,
      recency_score REAL NOT NULL DEFAULT 0,
      pay_score REAL NOT NULL DEFAULT 0,
      roi_score REAL NOT NULL DEFAULT 0,
      detected_pay_brl INTEGER,
      score_breakdown_json TEXT NOT NULL DEFAULT '{}',
      locked_by TEXT,
      locked_at TEXT,
      discord_message_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(platform, external_id)
    );

    CREATE INDEX IF NOT EXISTS idx_jobs_status_pub ON jobs(status, published_at_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_jobs_platform ON jobs(platform);
    CREATE INDEX IF NOT EXISTS idx_jobs_profile ON jobs(matched_profile);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scrape_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      finished_at TEXT,
      fetched_count INTEGER NOT NULL DEFAULT 0,
      inserted_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'running',
      error TEXT
    );
  `);

  // Safe idempotent migrations for pre-existing SQLite databases
  const existingCols = new Set(
    db
      .query<{ name: string }, []>("PRAGMA table_info(jobs)")
      .all()
      .map((c) => c.name),
  );
  const migrations: Array<[string, string]> = [
    ["rank_score", "ALTER TABLE jobs ADD COLUMN rank_score REAL NOT NULL DEFAULT 0"],
    ["fit_score", "ALTER TABLE jobs ADD COLUMN fit_score REAL NOT NULL DEFAULT 0"],
    ["competition_score", "ALTER TABLE jobs ADD COLUMN competition_score REAL NOT NULL DEFAULT 0"],
    ["recency_score", "ALTER TABLE jobs ADD COLUMN recency_score REAL NOT NULL DEFAULT 0"],
    ["pay_score", "ALTER TABLE jobs ADD COLUMN pay_score REAL NOT NULL DEFAULT 0"],
    ["roi_score", "ALTER TABLE jobs ADD COLUMN roi_score REAL NOT NULL DEFAULT 0"],
    ["detected_pay_brl", "ALTER TABLE jobs ADD COLUMN detected_pay_brl INTEGER"],
    ["score_breakdown_json", "ALTER TABLE jobs ADD COLUMN score_breakdown_json TEXT NOT NULL DEFAULT '{}'"],
  ];
  for (const [col, sql] of migrations) {
    if (!existingCols.has(col)) {
      db.exec(sql);
    }
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_jobs_rank ON jobs(status, rank_score DESC, published_at_ms DESC);");

  // Auto-upgrade legacy retired model setting if stored from initial boot
  db.query(
    "UPDATE settings SET value = 'gemini-3.5-flash' WHERE key = 'geminiModel' AND value IN ('gemini-2.5-flash', 'gemini-2.5-flash-lite')",
  ).run();

  const storedKeyRow = db
    .query<{ value: string }, []>("SELECT value FROM settings WHERE key = 'gemini_api_key'")
    .get();
  if (storedKeyRow?.value && !getGeminiApiKey()) {
    setRuntimeGeminiApiKey(storedKeyRow.value);
  }

  function getJobById(id: number): JobRecord | null {
    const row = db
      .query<RawJobRow, [number]>("SELECT * FROM jobs WHERE id = ?")
      .get(id);
    return row ? mapJobRow(row) : null;
  }

  function getJobByExternal(platform: Platform, externalId: string): JobRecord | null {
    const row = db
      .query<RawJobRow, [string, string]>(
        "SELECT * FROM jobs WHERE platform = ? AND external_id = ?",
      )
      .get(platform, externalId);
    return row ? mapJobRow(row) : null;
  }

  function upsertScrapedJob(input: ScrapedJobInput): {
    job: JobRecord;
    inserted: boolean;
  } {
    const existing = getJobByExternal(input.platform, input.externalId);
    if (!existing) {
      const result = db
        .query<
          { id: number },
          [
            string,
            string,
            string,
            string,
            string,
            string | null,
            string | null,
            string | null,
            string,
            string | null,
            number,
            number | null,
            number,
            number,
            number,
            number | null,
            number | null,
          ]
        >(
          `INSERT INTO jobs (
            platform, external_id, title, description, url, bid_url,
            category, level, tags_json, budget_text, published_at_ms, expires_at_ms,
            proposals_count, interested_count, is_exclusive, client_rating, client_reviews
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          RETURNING id`,
        )
        .get(
          input.platform,
          input.externalId,
          input.title,
          input.description,
          input.url,
          input.bidUrl ?? null,
          input.category ?? null,
          input.level ?? null,
          JSON.stringify(input.tags ?? []),
          input.budgetText ?? null,
          input.publishedAtMs,
          input.expiresAtMs ?? null,
          input.proposalsCount,
          input.interestedCount,
          input.isExclusive ? 1 : 0,
          input.clientRating ?? null,
          input.clientReviews ?? null,
        );

      const job = getJobById(result!.id)!;
      return { job, inserted: true };
    }

    // Update live mutable metrics without overwriting AI decisions or human locks
    db.query(
      `UPDATE jobs SET
        proposals_count = ?,
        interested_count = ?,
        is_exclusive = ?,
        expires_at_ms = COALESCE(?, expires_at_ms),
        budget_text = COALESCE(?, budget_text),
        bid_url = COALESCE(?, bid_url),
        updated_at = datetime('now')
       WHERE id = ?`,
    ).run(
      input.proposalsCount,
      input.interestedCount,
      input.isExclusive ? 1 : 0,
      input.expiresAtMs ?? null,
      input.budgetText ?? null,
      input.bidUrl ?? null,
      existing.id,
    );

    const updated = recalculateJobScore(existing.id) ?? getJobById(existing.id)!;
    return { job: updated, inserted: false };
  }

  function recalculateJobScore(id: number, nowMs: number = Date.now()): JobRecord | null {
    const row = db
      .query<RawJobRow, [number]>("SELECT * FROM jobs WHERE id = ?")
      .get(id);
    if (!row) return null;
    if (row.status === "discarded" || row.status === "pending_ai") {
      return mapJobRow(row);
    }

    const prev = safeParseBreakdown(row.score_breakdown_json);
    const rawFitScore =
      typeof prev?.rawFitScore === "number"
        ? prev.rawFitScore
        : row.confidence > 0
          ? row.confidence
          : 0.65;
    const rawRoiScore =
      typeof prev?.rawRoiScore === "number"
        ? prev.rawRoiScore
        : row.estimated_min_brl && row.estimated_min_brl >= 1200
          ? 0.8
          : 0.68;

    const fallbackAiPay =
      row.detected_pay_brl ??
      (prev?.paySource === "ai_estimate" ? prev.detectedPayBRL : null) ??
      (row.estimated_min_brl && row.estimated_max_brl
        ? Math.round((row.estimated_min_brl + row.estimated_max_brl) / 2)
        : row.estimated_min_brl ?? null);

    const vibeCodable =
      typeof prev?.vibeCodable === "boolean"
        ? prev.vibeCodable
        : row.matched_profile === "fullstack" ||
          row.matched_profile === "ai_automation";

    const breakdown = computeRankingScore({
      platform: row.platform,
      matchedProfile: row.matched_profile,
      rawFitScore,
      rawRoiScore,
      proposalsCount: row.proposals_count,
      interestedCount: row.interested_count,
      publishedAtMs: row.published_at_ms,
      isExclusive: Boolean(row.is_exclusive),
      clientRating: row.client_rating,
      budgetText: row.budget_text,
      description: row.description,
      aiEstimatedBudgetBRL: fallbackAiPay,
      aiMarketMinBRL: prev?.aiMarketMinBRL ?? null,
      aiMarketMaxBRL: prev?.aiMarketMaxBRL ?? null,
      estimatedDays: row.estimated_days ?? null,
      vibeCodable,
      nowMs,
    });

    const storedBreakdown: ScoreBreakdown = {
      ...breakdown,
      rawFitScore,
      rawRoiScore,
      aiMarketMinBRL: prev?.aiMarketMinBRL ?? null,
      aiMarketMaxBRL: prev?.aiMarketMaxBRL ?? null,
      vibeCodable,
    };

    db.query(
      `UPDATE jobs SET
        rank_score = ?,
        fit_score = ?,
        competition_score = ?,
        recency_score = ?,
        pay_score = ?,
        roi_score = ?,
        detected_pay_brl = ?,
        estimated_min_brl = ?,
        estimated_max_brl = ?,
        estimated_days = ?,
        score_breakdown_json = ?,
        updated_at = datetime('now')
       WHERE id = ?`,
    ).run(
      breakdown.finalScore,
      breakdown.fitScore,
      breakdown.competitionScore,
      breakdown.recencyScore,
      breakdown.payScore,
      breakdown.roiScore,
      breakdown.detectedPayBRL,
      breakdown.pricing?.competitiveMinBRL ?? row.estimated_min_brl,
      breakdown.pricing?.competitiveMaxBRL ?? row.estimated_max_brl,
      breakdown.pricing?.estimatedDays ?? row.estimated_days,
      JSON.stringify(storedBreakdown),
      id,
    );

    return getJobById(id);
  }

  function recalculateActiveScores(nowMs: number = Date.now()): number {
    const rows = db
      .query<{ id: number }, []>(
        "SELECT id FROM jobs WHERE status NOT IN ('discarded', 'pending_ai')",
      )
      .all();
    for (const r of rows) {
      recalculateJobScore(r.id, nowMs);
    }
    return rows.length;
  }

  function updateJobAnalysis(
    id: number,
    payload: {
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
      ai_mode: AiMode;
      rank_score?: number;
      fit_score?: number;
      competition_score?: number;
      recency_score?: number;
      pay_score?: number;
      roi_score?: number;
      detected_pay_brl?: number | null;
      score_breakdown?: ScoreBreakdown | null;
    },
  ): JobRecord | null {
    db.query(
      `UPDATE jobs SET
        status = ?,
        discard_flag = ?,
        discard_reason = ?,
        discard_source = ?,
        matched_profile = ?,
        confidence = ?,
        proposal_text = ?,
        estimated_min_brl = ?,
        estimated_max_brl = ?,
        estimated_days = ?,
        technical_hook = ?,
        questions_json = ?,
        suggested_squad_json = ?,
        ai_mode = ?,
        rank_score = ?,
        fit_score = ?,
        competition_score = ?,
        recency_score = ?,
        pay_score = ?,
        roi_score = ?,
        detected_pay_brl = ?,
        score_breakdown_json = ?,
        updated_at = datetime('now')
       WHERE id = ?`,
    ).run(
      payload.status,
      payload.discard_flag ? 1 : 0,
      payload.discard_reason,
      payload.discard_source,
      payload.matched_profile,
      payload.confidence,
      payload.proposal_text,
      payload.estimated_min_brl,
      payload.estimated_max_brl,
      payload.estimated_days,
      payload.technical_hook,
      JSON.stringify(payload.questions ?? []),
      JSON.stringify(payload.suggested_squad ?? []),
      payload.ai_mode,
      payload.rank_score ?? 0,
      payload.fit_score ?? 0,
      payload.competition_score ?? 0,
      payload.recency_score ?? 0,
      payload.pay_score ?? 0,
      payload.roi_score ?? 0,
      payload.detected_pay_brl ?? null,
      JSON.stringify(payload.score_breakdown ?? {}),
      id,
    );
    return getJobById(id);
  }

  function claimJob(
    id: number,
    lockedBy: string,
    editedProposalText?: string,
  ): { ok: boolean; reason?: string; job: JobRecord | null } {
    const current = getJobById(id);
    if (!current) return { ok: false, reason: "Vaga não encontrada", job: null };

    if (
      current.status === "locked_by_user" &&
      current.locked_by &&
      current.locked_by.toLowerCase() !== lockedBy.trim().toLowerCase()
    ) {
      return {
        ok: false,
        reason: `Vaga já assumida por ${current.locked_by}`,
        job: current,
      };
    }

    db.query(
      `UPDATE jobs SET
        status = 'locked_by_user',
        locked_by = ?,
        locked_at = datetime('now'),
        proposal_text = COALESCE(?, proposal_text),
        updated_at = datetime('now')
       WHERE id = ?`,
    ).run(lockedBy.trim() || "Membro", editedProposalText ?? null, id);

    return { ok: true, job: getJobById(id) };
  }

  function updateJobStatus(
    id: number,
    status: JobStatus,
    options?: {
      discardReason?: string;
      discardSource?: DiscardSource;
      proposalText?: string;
    },
  ): JobRecord | null {
    const current = getJobById(id);
    if (!current) return null;

    const isDiscard = status === "discarded";
    db.query(
      `UPDATE jobs SET
        status = ?,
        discard_flag = ?,
        discard_reason = CASE WHEN ? = 1 THEN COALESCE(?, discard_reason) ELSE NULL END,
        discard_source = CASE WHEN ? = 1 THEN COALESCE(?, discard_source) ELSE NULL END,
        locked_by = CASE WHEN ? IN ('approved', 'discarded', 'pending_ai') THEN NULL ELSE locked_by END,
        locked_at = CASE WHEN ? IN ('approved', 'discarded', 'pending_ai') THEN NULL ELSE locked_at END,
        proposal_text = COALESCE(?, proposal_text),
        updated_at = datetime('now')
       WHERE id = ?`,
    ).run(
      status,
      isDiscard ? 1 : 0,
      isDiscard ? 1 : 0,
      options?.discardReason ?? null,
      isDiscard ? 1 : 0,
      options?.discardSource ?? null,
      status,
      status,
      options?.proposalText ?? null,
      id,
    );

    return getJobById(id);
  }

  function setDiscordMessageId(id: number, messageId: string): void {
    db.query(
      "UPDATE jobs SET discord_message_id = ?, updated_at = datetime('now') WHERE id = ?",
    ).run(messageId, id);
  }

  function listJobs(filter: JobFilter = {}): JobRecord[] {
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (filter.status && filter.status !== "all") {
      clauses.push("status = ?");
      params.push(filter.status);
    }
    if (filter.profile && filter.profile !== "all") {
      clauses.push("matched_profile = ?");
      params.push(filter.profile);
    }
    if (filter.platform && filter.platform !== "all") {
      clauses.push("platform = ?");
      params.push(filter.platform);
    }
    if (typeof filter.minConfidence === "number" && filter.minConfidence > 0) {
      clauses.push("confidence >= ?");
      params.push(filter.minConfidence);
    }
    if (filter.q && filter.q.trim()) {
      clauses.push("(title LIKE ? OR description LIKE ? OR tags_json LIKE ?)");
      const term = `%${filter.q.trim()}%`;
      params.push(term, term, term);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = Math.max(1, Math.min(200, filter.limit ?? 100));
    const orderBy =
      filter.sort === "recent"
        ? "ORDER BY published_at_ms DESC, id DESC"
        : "ORDER BY rank_score DESC, published_at_ms DESC, id DESC";

    const sql = `
      SELECT * FROM jobs
      ${whereSql}
      ${orderBy}
      LIMIT ?
    `;

    const rows = db.query<RawJobRow, (string | number)[]>(sql).all(...params, limit);
    return rows.map(mapJobRow);
  }

  function listPendingAiJobs(includeHeuristicFallback = false): JobRecord[] {
    const sql = includeHeuristicFallback
      ? `SELECT * FROM jobs
         WHERE status = 'pending_ai'
            OR (ai_mode = 'heuristic_fallback' AND status = 'approved')
            OR (ai_mode = 'heuristic_fallback' AND status = 'discarded' AND discard_source != 'guardrail')
         ORDER BY published_at_ms DESC`
      : `SELECT * FROM jobs WHERE status = 'pending_ai' ORDER BY published_at_ms DESC`;
    return db.query<RawJobRow, []>(sql).all().map(mapJobRow);
  }

  function startScrapeRun(platform: Platform): number {
    const row = db
      .query<{ id: number }, [string]>(
        "INSERT INTO scrape_runs (platform, status) VALUES (?, 'running') RETURNING id",
      )
      .get(platform);
    return row!.id;
  }

  function finishScrapeRun(
    id: number,
    data: {
      fetchedCount: number;
      insertedCount: number;
      status: "success" | "error";
      error?: string;
    },
  ): void {
    db.query(
      `UPDATE scrape_runs SET
        finished_at = datetime('now'),
        fetched_count = ?,
        inserted_count = ?,
        status = ?,
        error = ?
       WHERE id = ?`,
    ).run(
      data.fetchedCount,
      data.insertedCount,
      data.status,
      data.error ?? null,
      id,
    );
  }

  function getStats(): DashboardStats {
    const statusRows = db
      .query<{ status: JobStatus; cnt: number }, []>(
        "SELECT status, COUNT(*) as cnt FROM jobs GROUP BY status",
      )
      .all();

    const platformRows = db
      .query<{ platform: Platform; cnt: number }, []>(
        "SELECT platform, COUNT(*) as cnt FROM jobs GROUP BY platform",
      )
      .all();

    const profileRows = db
      .query<{ matched_profile: string; cnt: number }, []>(
        "SELECT matched_profile, COUNT(*) as cnt FROM jobs WHERE status != 'discarded' GROUP BY matched_profile",
      )
      .all();

    const runs = db
      .query<ScrapeRunRecord, []>(
        "SELECT * FROM scrape_runs ORDER BY id DESC LIMIT 6",
      )
      .all();

    const counts: Record<JobStatus, number> = {
      pending_ai: 0,
      approved: 0,
      discarded: 0,
      locked_by_user: 0,
      sent: 0,
    };

    let total = 0;
    for (const row of statusRows) {
      counts[row.status] = row.cnt;
      total += row.cnt;
    }

    const byPlatform: Record<Platform, number> = {
      "99freelas": 0,
      freelancer: 0,
      workana: 0,
      upwork: 0,
    };
    for (const row of platformRows) {
      byPlatform[row.platform] = row.cnt;
    }

    const byProfile: Record<string, number> = {};
    for (const row of profileRows) {
      byProfile[row.matched_profile] = row.cnt;
    }

    return {
      total,
      pending_ai: counts.pending_ai,
      approved: counts.approved,
      locked_by_user: counts.locked_by_user,
      sent: counts.sent,
      discarded: counts.discarded,
      by_platform: byPlatform,
      by_profile: byProfile,
      last_runs: runs,
    };
  }

  function getRuntimeSettings(): RuntimeSettings {
    const defaults = getEnvDefaults();
    const rows = db
      .query<{ key: string; value: string }, []>("SELECT key, value FROM settings")
      .all();
    const map = new Map(rows.map((r) => [r.key, r.value]));

    const parseJson = <T>(key: string, fallback: T): T => {
      const raw = map.get(key);
      if (!raw) return fallback;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return fallback;
      }
    };

    return {
      collectiveName: map.get("collectiveName") || defaults.collectiveName,
      geminiModel: map.get("geminiModel") || defaults.geminiModel,
      geminiStage1Model:
        map.get("geminiStage1Model") || defaults.geminiStage1Model,
      geminiApiKeyConfigured: Boolean(getGeminiApiKey()),
      pollIntervalMinutes: Number(
        map.get("pollIntervalMinutes") || defaults.pollIntervalMinutes,
      ),
      pollPagesPerCategory: Number(
        map.get("pollPagesPerCategory") || defaults.pollPagesPerCategory,
      ),
      freelas99Categories: parseJson(
        "freelas99Categories",
        defaults.freelas99Categories,
      ),
      freelancerEnabled:
        map.has("freelancerEnabled")
          ? map.get("freelancerEnabled") === "true"
          : defaults.freelancerEnabled,
      freelancerQueries: parseJson(
        "freelancerQueries",
        defaults.freelancerQueries,
      ),
      freelancerLanguages: parseJson(
        "freelancerLanguages",
        defaults.freelancerLanguages,
      ),
      minConfidence: Number(map.get("minConfidence") ?? defaults.minConfidence),
      autoPollEnabled:
        map.has("autoPollEnabled")
          ? map.get("autoPollEnabled") === "true"
          : defaults.autoPollEnabled,
    };
  }

  function saveRuntimeSettings(
    patch: Partial<Omit<RuntimeSettings, "geminiApiKeyConfigured">> & {
      geminiApiKey?: string;
    },
  ): RuntimeSettings {
    const stmt = db.query(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    );

    if (patch.collectiveName !== undefined) {
      stmt.run("collectiveName", patch.collectiveName.trim() || "PET Elétrica UFF");
    }
    if (patch.geminiModel !== undefined) {
      stmt.run("geminiModel", patch.geminiModel.trim() || "gemini-3.5-flash");
    }
    if (patch.geminiStage1Model !== undefined) {
      stmt.run(
        "geminiStage1Model",
        patch.geminiStage1Model.trim() || "gemini-3.5-flash-lite",
      );
    }
    if (patch.pollIntervalMinutes !== undefined) {
      stmt.run(
        "pollIntervalMinutes",
        String(Math.max(1, Math.min(60, Number(patch.pollIntervalMinutes) || 5))),
      );
    }
    if (patch.pollPagesPerCategory !== undefined) {
      stmt.run(
        "pollPagesPerCategory",
        String(Math.max(1, Math.min(5, Number(patch.pollPagesPerCategory) || 2))),
      );
    }
    if (patch.freelas99Categories !== undefined && patch.freelas99Categories.length > 0) {
      stmt.run("freelas99Categories", JSON.stringify(patch.freelas99Categories));
    }
    if (patch.freelancerEnabled !== undefined) {
      stmt.run("freelancerEnabled", String(Boolean(patch.freelancerEnabled)));
    }
    if (patch.freelancerQueries !== undefined && patch.freelancerQueries.length > 0) {
      stmt.run("freelancerQueries", JSON.stringify(patch.freelancerQueries));
    }
    if (patch.freelancerLanguages !== undefined && patch.freelancerLanguages.length > 0) {
      stmt.run("freelancerLanguages", JSON.stringify(patch.freelancerLanguages));
    }
    if (patch.minConfidence !== undefined) {
      stmt.run(
        "minConfidence",
        String(Math.max(0, Math.min(1, Number(patch.minConfidence)))),
      );
    }
    if (patch.autoPollEnabled !== undefined) {
      stmt.run("autoPollEnabled", String(Boolean(patch.autoPollEnabled)));
    }
    if (patch.geminiApiKey !== undefined && patch.geminiApiKey.trim().length > 0) {
      const cleanKey = patch.geminiApiKey.trim();
      stmt.run("gemini_api_key", cleanKey);
      setRuntimeGeminiApiKey(cleanKey);
    }

    return getRuntimeSettings();
  }

  function close(): void {
    db.close();
  }

  const needsRecalc = db
    .query<{ cnt: number }, []>(
      `SELECT COUNT(*) as cnt FROM jobs
       WHERE status NOT IN ('discarded', 'pending_ai')
         AND (rank_score = 0 OR pay_score = 0 OR score_breakdown_json NOT LIKE '%"pricing":%')`,
    )
    .get();
  if ((needsRecalc?.cnt ?? 0) > 0) {
    recalculateActiveScores();
  }

  return {
    db,
    getJobById,
    getJobByExternal,
    upsertScrapedJob,
    updateJobAnalysis,
    claimJob,
    updateJobStatus,
    setDiscordMessageId,
    listJobs,
    listPendingAiJobs,
    startScrapeRun,
    finishScrapeRun,
    getStats,
    recalculateJobScore,
    recalculateActiveScores,
    getRuntimeSettings,
    saveRuntimeSettings,
    close,
  };
}

export type AppDatabase = ReturnType<typeof createAppDatabase>;

export const appDb = createAppDatabase();
