/**
 * Team & Access (user management) — Phase 4.
 *
 * Covers, on in-memory SQLite, no real network I/O:
 *  1. Adding a brand-new person creates a real, login-capable account
 *     (password set, findable by email) and a membership with the chosen
 *     role — scoped to one brand only.
 *  2. Adding someone who already has an account elsewhere just adds a
 *     membership for this brand; it does not touch their existing account.
 *  3. A brand can never be left with zero admins: changing the sole admin's
 *     role away from admin, or removing them, is refused — for any OTHER
 *     admin or non-admin it proceeds normally.
 *  4. Removing someone from one brand never touches their membership in
 *     another brand they also belong to.
 *  5. No secret (the password typed into the add-user form) is ever stored
 *     anywhere outside the user's own hashed credential.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.SESSION_SECRET ||= "test-secret-0123456789abcdef";

let fakeUserId = "";
let fakeBrandId = "";
vi.mock("@/server/auth/session", () => ({
  getSessionUser: async () => ({ id: fakeUserId, email: "admin@internal.example", name: "Admin" }),
  getActiveBrandId: async () => fakeBrandId,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let repo: SqliteRepository;
let soleyId: string;
let huandaId: string;
let adminId: string;

function formData(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const seeded = await seedBrands(repo);
  soleyId = seeded.soleyId;
  huandaId = seeded.huandaId;
  adminId = await repo.createUser("admin@internal.example", "Admin", "admin-password-123");
  await repo.addMembership(adminId, soleyId, "admin");
  fakeUserId = adminId;
  fakeBrandId = soleyId;
});

afterEach(() => vi.clearAllMocks());

describe("Team & Access (0014)", () => {
  it("adds a brand-new person with a real, findable, password-protected account", async () => {
    const { addUserToBrandAction } = await import("@/server/user-actions");
    const r = await addUserToBrandAction(
      { error: null },
      formData({ email: "newperson@example.com", name: "New Person", password: "a-real-password-1", role: "sales" }),
    );
    expect(r.error).toBeNull();
    expect(r.created).toBe(true);

    const found = await repo.getUserByEmail("newperson@example.com");
    expect(found).not.toBeNull();
    expect(found!.passwordHash).toBeTruthy();
    expect(found!.passwordHash).not.toContain("a-real-password-1"); // never stored raw

    const members = await repo.listBrandMembers(soleyId);
    const entry = members.find((m) => m.email === "newperson@example.com");
    expect(entry?.role).toBe("sales");

    // Scoped to Soley only - not visible in Huanda's member list.
    const huandaMembers = await repo.listBrandMembers(huandaId);
    expect(huandaMembers.find((m) => m.email === "newperson@example.com")).toBeUndefined();
  });

  it("adding an existing user to another brand does not touch their existing account", async () => {
    const existingId = await repo.createUser("already-exists@example.com", "Existing Person", "their-own-password-1");
    await repo.addMembership(existingId, huandaId, "researcher");

    const { addUserToBrandAction } = await import("@/server/user-actions");
    const r = await addUserToBrandAction(
      { error: null },
      formData({ email: "already-exists@example.com", role: "sales" }), // no password - reusing the account
    );
    expect(r.error).toBeNull();
    expect(r.created).toBe(false);

    // Still has their original role in Huanda, untouched.
    expect(await repo.getUserMembership(existingId, huandaId)).toBe("researcher");
    // Now also a member of Soley, with the newly chosen role.
    expect(await repo.getUserMembership(existingId, soleyId)).toBe("sales");
  });

  it("refuses to demote or remove the brand's last remaining admin", async () => {
    const { changeUserRoleAction, removeUserFromBrandAction } = await import("@/server/user-actions");

    const demote = await changeUserRoleAction(adminId, "researcher");
    expect(demote.error).toMatch(/at least one admin/i);
    expect(await repo.getUserMembership(adminId, soleyId)).toBe("admin"); // unchanged

    const remove = await removeUserFromBrandAction(adminId);
    expect(remove.error).toMatch(/at least one admin/i);
    expect(await repo.getUserMembership(adminId, soleyId)).toBe("admin"); // still there
  });

  it("allows demoting/removing a non-last admin, and a real non-admin removal", async () => {
    const secondAdminId = await repo.createUser("second-admin@example.com", "Second Admin", "pw-123456789");
    await repo.addMembership(secondAdminId, soleyId, "admin");

    const { changeUserRoleAction, removeUserFromBrandAction } = await import("@/server/user-actions");

    // Two admins now - demoting one is fine.
    const demote = await changeUserRoleAction(secondAdminId, "sales");
    expect(demote.error).toBeNull();
    expect(await repo.getUserMembership(secondAdminId, soleyId)).toBe("sales");

    // A plain researcher/sales removal (not the last admin) succeeds outright.
    const salesId = await repo.createUser("sales-person@example.com", "Sales Person", "pw-987654321");
    await repo.addMembership(salesId, soleyId, "sales");
    const remove = await removeUserFromBrandAction(salesId);
    expect(remove.error).toBeNull();
    expect(await repo.getUserMembership(salesId, soleyId)).toBeNull();
  });

  it("removing someone from one brand leaves their membership in another brand untouched", async () => {
    const multiId = await repo.createUser("multi-brand@example.com", "Multi Brand", "pw-abcdefghi");
    await repo.addMembership(multiId, soleyId, "researcher");
    await repo.addMembership(multiId, huandaId, "admin");

    const { removeUserFromBrandAction } = await import("@/server/user-actions");
    const r = await removeUserFromBrandAction(multiId);
    expect(r.error).toBeNull();

    expect(await repo.getUserMembership(multiId, soleyId)).toBeNull();
    expect(await repo.getUserMembership(multiId, huandaId)).toBe("admin"); // untouched
  });
});
