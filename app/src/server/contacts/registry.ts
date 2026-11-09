import type { ContactProvider } from "./types";
import { TeamPageProvider } from "./providers/team-page";
import { GoogleCseContactProvider } from "./providers/google-cse-contact";
import { HunterProvider } from "./providers/hunter";

/**
 * Registry of contact providers (Phase D). Free providers first — they are
 * the permanent foundation. Paid adapters are optional upgrades; the router
 * decides eligibility from provider_settings + budget_settings, not from
 * this list. Add new adapters here only.
 */
export function getContactProviders(): ContactProvider[] {
  return [new TeamPageProvider(), new GoogleCseContactProvider(), new HunterProvider()];
}
