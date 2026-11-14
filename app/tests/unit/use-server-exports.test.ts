/**
 * A real, pre-existing production bug found while testing the targeting-
 * sync fix: business-actions.ts had `export { BUSINESS_MODELS };` at its
 * bottom - re-exporting a plain array from a "use server" file. Next.js
 * requires every export of such a file to be an async function; this
 * broke EVERY action in the file (confirmed: createBusinessAction,
 * updateBusinessBasicsAction, updateBusinessProfileAction all 500'd on a
 * real browser submission, on the unmodified production code, nothing to
 * do with anything built today) with a generic bundler error that gave
 * no indication which file or line was the actual cause.
 *
 * This can't be caught by a real request-level test (the repo's actual
 * `tests/e2e/http.e2e.test.ts` pattern runs through vitest/tsx directly,
 * which never performs Next's "use server" build-time export validation
 * at all) - it's a static, source-level contract. So this test enforces
 * it directly: every export of every "use server" file must be a
 * function. Cheap insurance against this exact class of bug recurring,
 * here or in any other "use server" file added later.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as ts from "typescript";

const SRC = path.resolve(__dirname, "../../src/server");

function findUseServerFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...findUseServerFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".ts")) {
      const content = readFileSync(full, "utf8");
      if (/^\s*["']use server["'];?\s*$/m.test(content.split("\n").slice(0, 3).join("\n"))) out.push(full);
    }
  }
  return out;
}

function exportedNonFunctionNames(filePath: string): string[] {
  const content = readFileSync(filePath, "utf8");
  const source = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const bad: string[] = [];
  source.forEachChild((node) => {
    // `export { X };` re-export lists - never allowed in a "use server" file.
    if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause)) {
      for (const spec of node.exportClause.elements) bad.push(spec.name.text);
    }
    // `export const x = ...` / `export function x() {}` - only an async
    // function declaration is allowed.
    if (ts.isVariableStatement(node) && node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
      for (const decl of node.declarationList.declarations) {
        const isAsyncArrow = decl.initializer
          && (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))
          && decl.initializer.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
        if (!isAsyncArrow && ts.isIdentifier(decl.name)) bad.push(decl.name.text);
      }
    }
    if (ts.isFunctionDeclaration(node) && node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
      const isAsync = node.modifiers.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
      if (!isAsync && node.name) bad.push(node.name.text);
    }
  });
  return bad;
}

describe("every \"use server\" file exports only async functions (0022)", () => {
  const files = findUseServerFiles(SRC);

  it("found at least one \"use server\" file to check (sanity check the scan itself works)", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`${path.relative(SRC, file)} has no non-async-function exports`, () => {
      expect(exportedNonFunctionNames(file)).toEqual([]);
    });
  }
});
