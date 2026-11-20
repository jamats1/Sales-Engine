/**
 * Excel (.xlsx) contact-list import - master brief §6 explicitly asks for
 * "CSV and Excel imports". Shares all validation/dedupe/company-resolve
 * logic with the CSV path (tested in contact-csv-import.test.ts); these
 * tests cover only what's different: real xlsx parsing via exceljs,
 * including blank cells and a fully-blank trailing row (common in a
 * real-world exported spreadsheet).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { importContactsFromXlsx } from "@/server/contacts/csv-import";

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

async function makeWorkbook(headers: string[], rows: (string | null)[][]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Contacts");
  sheet.addRow(headers);
  for (const row of rows) sheet.addRow(row.map((v) => v ?? ""));
  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

describe("importContactsFromXlsx", () => {
  it("imports a real .xlsx workbook, recognising the same flexible headers as CSV", async () => {
    const buf = await makeWorkbook(
      ["Full Name", "Email", "Company", "Role"],
      [["Wanjiru Kamau", "wanjiru@xlsxtest.example.com", "Xlsx Test Labs", "Buyer"]],
    );
    const result = await importContactsFromXlsx(repo, soleyId, buf, "leads.xlsx");
    expect(result.created).toBe(1);
    const { items } = await repo.listContacts(soleyId, { limit: 50 });
    const created = items.find((c) => c.email === "wanjiru@xlsxtest.example.com")!;
    expect(created.role).toBe("Buyer");
    expect(created.reviewStatus).toBe("pending");
    expect(created.discoveredBy).toBe("xlsx_import");
  });

  it("a blank trailing row (common when exporting from Excel) is skipped, not reported as an error", async () => {
    const buf = await makeWorkbook(
      ["name", "email", "company"],
      [
        ["Real Person", "real@blankrowtest.example.com", "Blank Row Co"],
        [null, null, null], // fully blank row - must not count as a row at all
      ],
    );
    const result = await importContactsFromXlsx(repo, soleyId, buf, "blankrow.xlsx");
    expect(result.total).toBe(1); // NOT 2
    expect(result.created).toBe(1);
  });

  it("a blank cell within an otherwise real row is treated the same as a missing CSV field", async () => {
    const buf = await makeWorkbook(
      ["name", "email", "company"],
      [[null, "noname-xlsx@example.com", "Some Co"]],
    );
    const result = await importContactsFromXlsx(repo, soleyId, buf, "blankcell.xlsx");
    expect(result.errors).toBe(1);
    expect(result.rows[0]!.reason).toMatch(/name/);
  });

  it("an empty workbook (header row only) imports zero rows cleanly, no error thrown", async () => {
    const buf = await makeWorkbook(["name", "email", "company"], []);
    const result = await importContactsFromXlsx(repo, soleyId, buf, "empty.xlsx");
    expect(result.total).toBe(0);
  });
});
