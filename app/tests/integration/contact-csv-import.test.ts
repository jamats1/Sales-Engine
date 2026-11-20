/**
 * Bulk contact-list import (PRD/master brief §6 Mode B): bringing in an
 * existing audience, not AI-discovered prospects. Covers flexible column
 * recognition, required-field + email-format validation (never silently
 * discarding a bad row), company resolve-or-create + dedupe (same domain,
 * same name+country), within-file and against-existing-data email dedupe,
 * and that imported contacts are always "pending" (human-gated, never
 * auto-approved) with a real traceable source.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { importContactsFromCsv } from "@/server/contacts/csv-import";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soleyId: string;

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId } = await seedBrands(repo));
});

afterAll(() => {
  setRepositoryForTesting(null);
  repo?.close();
});

describe("importContactsFromCsv", () => {
  it("imports valid rows, recognising flexible column names, and leaves them pending with a real source", async () => {
    const csv = [
      "Full Name,Email,Company,Website,Country,Role",
      "Amina Korir,amina@waterlab.example.com,Rift Valley Water Lab,ripple-waterlab.example,KE,Lab Manager",
    ].join("\n");
    const result = await importContactsFromCsv(repo, soleyId, csv, "test1.csv");
    expect(result.total).toBe(1);
    expect(result.created).toBe(1);
    expect(result.errors).toBe(0);

    const { items } = await repo.listContacts(soleyId, { limit: 10 });
    const created = items.find((c) => c.email === "amina@waterlab.example.com")!;
    expect(created).toBeTruthy();
    expect(created.reviewStatus).toBe("pending"); // never auto-approved
    expect(created.emailStatus).toBe("found");
    expect(created.role).toBe("Lab Manager");
    const source = await repo.findSourceByUrl("csv-import://test1.csv");
    expect(source).toBeTruthy();
    expect(source?.sourceType).toBe("csv_import"); // real, traceable
    expect(created.sourceId).toBe(source!.id);
  });

  it("a row missing a name or company is reported as an error, never silently dropped", async () => {
    const csv = [
      "name,email,company",
      ",noname@example.com,Some Co",
      "No Company Here,nocompany@example.com,",
    ].join("\n");
    const result = await importContactsFromCsv(repo, soleyId, csv, "test2.csv");
    expect(result.total).toBe(2);
    expect(result.created).toBe(0);
    expect(result.errors).toBe(2);
    expect(result.rows[0]!.reason).toMatch(/name/);
    expect(result.rows[1]!.reason).toMatch(/company/);
  });

  it("a malformed email is reported as an error, never silently blanked or imported as-is", async () => {
    const csv = ["name,email,company", "Bad Email Co Contact,not-an-email,Bad Email Co"].join("\n");
    const result = await importContactsFromCsv(repo, soleyId, csv, "test3.csv");
    expect(result.errors).toBe(1);
    expect(result.rows[0]!.reason).toContain("not-an-email");
  });

  it("a row with no email at all is valid - email is optional, not required", async () => {
    const csv = ["name,company", "No Email Person,No Email Co"].join("\n");
    const result = await importContactsFromCsv(repo, soleyId, csv, "test4.csv");
    expect(result.created).toBe(1);
    const { items } = await repo.listContacts(soleyId, { limit: 100 });
    const created = items.find((c) => c.fullName.includes("No Email Person"))!;
    expect(created.email).toBeNull();
    expect(created.emailStatus).toBe("unknown");
  });

  it("two rows at the same company (same domain) resolve to one company record, not two", async () => {
    const csv = [
      "name,email,company,website",
      "Person One,one@sharedco.example.com,Shared Co,shared.example",
      "Person Two,two@sharedco.example.com,Shared Co Ltd,shared.example",
    ].join("\n");
    const result = await importContactsFromCsv(repo, soleyId, csv, "test5.csv");
    expect(result.created).toBe(2);
    const { items } = await repo.listContacts(soleyId, { limit: 100 });
    const one = items.find((c) => c.email === "one@sharedco.example.com")!;
    const two = items.find((c) => c.email === "two@sharedco.example.com")!;
    expect(one.companyId).toBe(two.companyId);
  });

  it("an email that already exists for this brand is skipped as a duplicate, not re-created or erroring", async () => {
    const csv1 = ["name,email,company", "First Import,dup@dupco.example.com,Dup Co"].join("\n");
    await importContactsFromCsv(repo, soleyId, csv1, "test6a.csv");

    const csv2 = ["name,email,company", "Second Import Same Email,dup@dupco.example.com,Dup Co"].join("\n");
    const result2 = await importContactsFromCsv(repo, soleyId, csv2, "test6b.csv");
    expect(result2.created).toBe(0);
    expect(result2.duplicateSkipped).toBe(1);

    const { items } = await repo.listContacts(soleyId, { limit: 100 });
    expect(items.filter((c) => c.email === "dup@dupco.example.com").length).toBe(1); // still only one
  });

  it("two rows in the SAME file with the same email: the first is created, the second is skipped as a duplicate", async () => {
    const csv = [
      "name,email,company",
      "First Row,samefile@dupfile.example.com,Dup File Co",
      "Second Row,samefile@dupfile.example.com,Dup File Co",
    ].join("\n");
    const result = await importContactsFromCsv(repo, soleyId, csv, "test7.csv");
    expect(result.created).toBe(1);
    expect(result.duplicateSkipped).toBe(1);
  });
});
