import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { RuntimeSettings } from "./types.ts";

export const SYSTEM_MD_PATH = resolve(process.cwd(), "system.md");
export const DB_PATH = resolve(
  process.cwd(),
  process.env.SQLITE_DB_PATH || "scrapper-v2.sqlite",
);

export const PORT = Number(process.env.PORT || 3000);
export const HOST = process.env.HOST || "0.0.0.0";

export const DISCORD_BOT_TOKEN = (process.env.DISCORD_BOT_TOKEN || "").trim();
export const DISCORD_CHANNEL_ID = (process.env.DISCORD_CHANNEL_ID || "").trim();

let runtimeGeminiKey = (process.env.GEMINI_API_KEY || "").trim();

export const DEFAULT_FREELAS99_CATEGORIES = [
  "web-mobile-e-software",
  "engenharia-e-arquitetura",
  "design-e-criacao",
];

export const DEFAULT_FREELANCER_QUERIES = [
  "esp32",
  "3d modeling",
  "pcb design",
  "react typescript",
  "ai automation",
];

export const DEFAULT_FREELANCER_LANGUAGES = ["pt", "en"];

export function parseCsvList(value: string | undefined, fallback: string[]): string[] {
  if (!value) return fallback;
  const items = value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length > 0 ? items : fallback;
}

export function getEnvDefaults(): Omit<RuntimeSettings, "geminiApiKeyConfigured"> {
  return {
    collectiveName: (process.env.COLLECTIVE_NAME || "PET Elétrica UFF").trim(),
    geminiModel: (process.env.GEMINI_MODEL || "gemini-3.5-flash").trim(),
    geminiStage1Model: (
      process.env.GEMINI_STAGE1_MODEL || "gemini-3.5-flash-lite"
    ).trim(),
    pollIntervalMinutes: Math.max(1, Number(process.env.POLL_INTERVAL_MINUTES || 5)),
    pollPagesPerCategory: Math.max(
      1,
      Math.min(5, Number(process.env.POLL_PAGES_PER_CATEGORY || 2)),
    ),
    freelas99Categories: parseCsvList(
      process.env.FREELAS99_CATEGORIES,
      DEFAULT_FREELAS99_CATEGORIES,
    ),
    freelancerEnabled: process.env.FREELANCER_ENABLED !== "false",
    freelancerQueries: parseCsvList(
      process.env.FREELANCER_QUERIES,
      DEFAULT_FREELANCER_QUERIES,
    ),
    freelancerLanguages: parseCsvList(
      process.env.FREELANCER_LANGUAGES,
      DEFAULT_FREELANCER_LANGUAGES,
    ),
    minConfidence: Math.max(
      0,
      Math.min(1, Number(process.env.MIN_CONFIDENCE || 0.62)),
    ),
    autoPollEnabled: process.env.AUTO_POLL_ENABLED !== "false",
  };
}

export function getGeminiApiKey(): string {
  return runtimeGeminiKey;
}

export function setRuntimeGeminiApiKey(key: string): void {
  runtimeGeminiKey = key.trim();
}

export function readSystemBio(): string {
  if (!existsSync(SYSTEM_MD_PATH)) {
    return "Nós somos a equipe do PET Elétrica UFF (Engenharia Elétrica UFF - Niterói), atuando com desenvolvimento full-stack, IA, modelagem 3D/CAD e prototipagem IoT.";
  }
  return readFileSync(SYSTEM_MD_PATH, "utf-8");
}

export function writeSystemBio(content: string): void {
  writeFileSync(SYSTEM_MD_PATH, content, "utf-8");
}
