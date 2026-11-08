import type { DiscoveryFilters } from "@/server/db/types";

/**
 * Discovery provider abstraction (PRD §9). Providers are swappable without
 * touching business logic. A provider must be honest about configuration:
 * isConfigured()/setupHint() drive the UI's "setup required" state.
 */

export interface RawCandidate {
  name: string;
  website: string | null;
  countryCode: string | null;
  industry: string | null;
  description: string | null;
  buyerType: string | null;
  buyingSignal: string | null;
  sourceUrl: string | null; // where this candidate was found (evidence)
  sourceTitle: string | null;
}

export interface SearchContext {
  jobId: string;
  filters: DiscoveryFilters;
  limit: number;
  /** Record provider API usage for cost dashboards. */
  recordUsage: (provider: string, calls: number) => Promise<void>;
}

export interface SearchProvider {
  readonly name: string;
  readonly label: string;
  isConfigured(): boolean;
  /** Human-readable setup requirement when not configured. */
  setupHint(): string | null;
  search(ctx: SearchContext): Promise<RawCandidate[]>;
}

export class ProviderNotConfiguredError extends Error {
  constructor(
    public readonly provider: string,
    public readonly hint: string,
  ) {
    super(`Provider "${provider}" is not configured: ${hint}`);
    this.name = "ProviderNotConfiguredError";
  }
}
