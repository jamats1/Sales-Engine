import { describe, expect, it } from "vitest";
import { assessOpportunity } from "@/server/tenders/qualify";
import { classifyArticle, parseGdeltDate } from "@/server/signals/gdelt";

const NOW = new Date("2026-11-09T00:00:00Z");
const inDays = (n: number) => new Date(NOW.getTime() + n * 86400000).toISOString();

const base = {
  status: "published", closingAt: inDays(20), publishedAt: inDays(-2),
  estimatedValue: null, countryCode: "ZA", procuringEntity: "City of Cape Town",
  companyId: null, contactEmail: null, contactPhone: null, contactName: null, tenderUrl: null,
};

describe("assessOpportunity", () => {
  it("a live tender in an exact category scores active purchasing high", () => {
    const a = assessOpportunity(base, { relevance: "high" }, { now: NOW, brandCountries: ["ZA"] });
    expect(a.activePurchasing).toBe("high");
    expect(a.productRelevance).toBe("high");
    expect(a.geography).toBe("high");
    expect(a.deadline).toBe("medium"); // 20 days out
  });

  it("unknown information stays NULL, never imputed", () => {
    const a = assessOpportunity(base, null, { now: NOW });
    expect(a.productRelevance).toBeNull();
    expect(a.commercialPotential).toBeNull(); // no published value
  });

  it("expired closing → low purchasing + low deadline", () => {
    const a = assessOpportunity({ ...base, closingAt: inDays(-3) }, { relevance: "medium" }, { now: NOW });
    expect(a.activePurchasing).toBe("low");
    expect(a.deadline).toBe("low");
  });

  it("awarded tenders are historical, not active purchasing", () => {
    const a = assessOpportunity({ ...base, status: "awarded" }, { relevance: "high" }, { now: NOW });
    expect(a.activePurchasing).toBe("low");
  });

  it("closing within 7 days → high deadline urgency", () => {
    const a = assessOpportunity({ ...base, closingAt: inDays(5) }, null, { now: NOW });
    expect(a.deadline).toBe("high");
  });

  it("published contact details raise supplier accessibility", () => {
    const withContact = assessOpportunity(
      { ...base, contactEmail: "buyer@example.gov.za", tenderUrl: "https://tenders.go.ke/tenders/1" },
      null, { now: NOW },
    );
    expect(withContact.supplierAccessibility).toBe("high");
    const without = assessOpportunity(base, null, { now: NOW });
    expect(without.supplierAccessibility).toBe("low");
  });

  it("matched company strengthens buyer identity; unknown issuer leaves it null", () => {
    const matched = assessOpportunity({ ...base, companyId: "abc" }, null, { now: NOW });
    expect(matched.buyerIdentity).toBe("high");
    const unknown = assessOpportunity({ ...base, procuringEntity: "Unknown procuring entity" }, null, { now: NOW });
    expect(unknown.buyerIdentity).toBeNull();
  });
});

describe("GDELT helpers", () => {
  it("classifies expansion and tender articles", () => {
    expect(classifyArticle("Cement Co opens new factory in Limpopo")).toBe("factory_construction");
    expect(classifyArticle("City issues tender for road upgrades")).toBe("government_tender");
    expect(classifyArticle("Retailer opens new store in Nairobi")).toBe("retail_expansion");
    expect(classifyArticle("Weather forecast for the weekend")).toBeNull();
  });

  it("parses GDELT seendate into ISO", () => {
    expect(parseGdeltDate("20261109T103000Z")).toBe("2026-11-09T10:30:00Z");
    expect(parseGdeltDate("garbage")).toBeNull();
    expect(parseGdeltDate(undefined)).toBeNull();
  });
});
