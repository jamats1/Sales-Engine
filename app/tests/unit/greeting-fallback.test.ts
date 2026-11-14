/**
 * Caught live while previewing Huanda's first real campaign: 11 of 15
 * real approved contacts are generic department inboxes the team_page
 * scraper discovered (trade@, suppliers@, dpo@, and non-English ones like
 * kundservice@/foretagskund@/vieprivee@), not real people - but
 * {{first_name}} was naively taking the first word of whatever string
 * landed in `fullName`, producing "Hi Trade," / "Hi Kundservice," on a
 * real send. Fixed by resolveFirstName(): a real person's name always
 * has two+ words; a role-address-derived one never does, regardless of
 * language - no English-keyword list to maintain or miss entries from.
 */
import { describe, expect, it } from "vitest";
import { resolveFirstName } from "@/server/email/send";

describe("resolveFirstName - real names vs role-address-derived ones (0021)", () => {
  it("uses the real first name for an actual two-word person name", () => {
    expect(resolveFirstName("Aaron Taylor")).toBe("Aaron");
    expect(resolveFirstName("Julie Elizabeth Richards")).toBe("Julie");
  });

  it("falls back to 'there' for a single-token name derived from an email local part, in any language", () => {
    expect(resolveFirstName("Trade")).toBe("there");
    expect(resolveFirstName("Dpo")).toBe("there");
    expect(resolveFirstName("Suppliers")).toBe("there");
    expect(resolveFirstName("B2b-dk")).toBe("there");
    expect(resolveFirstName("Foretagskund")).toBe("there"); // Swedish "corporate customer"
    expect(resolveFirstName("Kundservice")).toBe("there"); // Swedish "customer service"
    expect(resolveFirstName("Vieprivee")).toBe("there"); // French "private sale"
  });

  it("falls back to 'there' for team-page.ts's own explicitly-tagged role addresses", () => {
    expect(resolveFirstName("Enquiries (role address)")).toBe("there");
    expect(resolveFirstName("Info (role address)")).toBe("there");
    expect(resolveFirstName("Sales (role address)")).toBe("there");
  });

  it("never fabricates a name when there is none at all", () => {
    expect(resolveFirstName(null)).toBe(null);
    expect(resolveFirstName("")).toBe(null);
  });
});
