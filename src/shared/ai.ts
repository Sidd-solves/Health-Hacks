/**
 * The ONE Claude client and model map for CareThread (shared by the engine and
 * Sidd's user-facing AI in src/ai). Server-only: never import from a client
 * component. Changes go through a PR the other owner approves.
 *
 * Model choice (CLAUDE.md): claude-sonnet-5-5 for extraction steps,
 * claude-opus-5-5 for hard reasoning steps. Every AIRun records the exact model.
 */
import "server-only";
import Anthropic from "@anthropic-ai/sdk";

/** Every step runs on Claude Sonnet 5.5 (Sidd's choice for the live AI run, 2026-11-28). */
export const MODELS = {
  /** Default for extraction steps. */
  extraction: "claude-sonnet-5-5",
  /** Hard reasoning: completion review, result context, escalation. */
  reasoning: "claude-sonnet-5-5",
  /** Cheap, fast checks (e.g. the model-based injection screen). */
  fast: "claude-sonnet-5-5",
} as const;

export type ModelId = (typeof MODELS)[keyof typeof MODELS];

let client: Anthropic | null = null;

/** True when an Anthropic credential is configured for live model calls. */
export function hasClaudeCredentials(): boolean {
  // The public Vercel demo is replay-only unless CARETHREAD_ALLOW_LIVE=1 (see engine/pipeline/llm.ts).
  if (process.env.VERCEL && process.env.CARETHREAD_ALLOW_LIVE !== "1") return false;
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

/**
 * Lazily constructed shared client. The base URL is pinned to the public API
 * unless CARETHREAD_ANTHROPIC_BASE_URL is set, so a stray ANTHROPIC_BASE_URL in
 * a developer's shell can't silently reroute patient-shaped data.
 */
export function getClaude(): Anthropic {
  if (!client) {
    client = new Anthropic({
      baseURL: process.env.CARETHREAD_ANTHROPIC_BASE_URL || "https://api.anthropic.com",
      maxRetries: 2,
      timeout: 120_000,
    });
  }
  return client;
}
