import { CsvProvider } from "./providers/csv";
import { GoogleCseProvider } from "./providers/google-cse";
import { TavilyProvider } from "./providers/tavily";
import { WikidataProvider } from "./providers/wikidata";
import type { SearchProvider } from "./types";

/** Registry of discovery providers. Add new adapters here only. */
export function getSearchProviders(): SearchProvider[] {
  return [new CsvProvider(), new TavilyProvider(), new WikidataProvider(), new GoogleCseProvider()];
}

export function getSearchProvider(name: string): SearchProvider | null {
  return getSearchProviders().find((p) => p.name === name) ?? null;
}
