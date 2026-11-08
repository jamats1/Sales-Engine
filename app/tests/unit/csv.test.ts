import { describe, expect, it } from "vitest";
import { countryToCode, parseCompanyCsv } from "@/server/discovery/providers/csv";

const CSV = `name,website,country,industry,description,buyer_type,buying_signal,evidence_url
Acme Engineering,https://www.acme-eng.co.za,South Africa,Industrial equipment,"Makes pumps",technical distributor,"tender issued",https://directory.example/acme
Dunelm,dunelm.com,GB,Homeware retail,"UK homeware chain",retail chain,,https://example.com/dunelm
,https://noname.example.com,,,,,,`;

describe("parseCompanyCsv", () => {
  it("parses valid rows with flexible headers", () => {
    const { candidates, skipped } = parseCompanyCsv(CSV, "test.csv");
    expect(candidates).toHaveLength(2);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]!.reason).toContain("missing company name");
    expect(candidates[0]).toMatchObject({
      name: "Acme Engineering",
      website: "https://www.acme-eng.co.za",
      countryCode: "ZA",
      industry: "Industrial equipment",
      buyerType: "technical distributor",
      buyingSignal: "tender issued",
      sourceUrl: "https://directory.example/acme",
    });
    expect(candidates[1]!.countryCode).toBe("GB");
  });

  it("maps common country names to ISO codes", () => {
    expect(countryToCode("South Africa")).toBe("ZA");
    expect(countryToCode("United Kingdom")).toBe("GB");
    expect(countryToCode("gb")).toBe("GB");
    expect(countryToCode("Nigeria")).toBe("NG");
    expect(countryToCode("Atlantis")).toBeNull();
    expect(countryToCode("")).toBeNull();
  });

  it("handles empty content", () => {
    const { candidates } = parseCompanyCsv("", "empty.csv");
    expect(candidates).toHaveLength(0);
  });
});
