"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import type { BrandRole } from "@/server/db/types";

/**
 * Team & Access (user management) actions. Admin-only, like every other
 * workspace-configuration action. A brand must always keep at least one
 * admin — changeUserRoleAction and removeUserFromBrandAction both refuse to
 * leave a brand with zero admins, so nobody can accidentally lock everyone
 * (including themselves) out of a workspace.
 */

async function requireTeamAdmin() {
  const ctx = await requireActionContext();
  if (ctx.brand.role !== "admin") throw new Error("Administrator role required.");
  return ctx;
}

async function wouldRemoveLastAdmin(brandId: string, userId: string): Promise<boolean> {
  const members = await getRepository().listBrandMembers(brandId);
  const otherAdmins = members.filter((m) => m.role === "admin" && m.userId !== userId);
  const target = members.find((m) => m.userId === userId);
  return target?.role === "admin" && otherAdmins.length === 0;
}

const addUserSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  name: z.string().trim().max(100).optional(),
  password: z.string().min(8, "Password must be at least 8 characters.").optional(),
  role: z.enum(["admin", "researcher", "sales"]),
});

export type AddUserResult = {
  error: string | null; created?: boolean;
  member?: { userId: string; email: string; name: string | null; role: BrandRole };
};

export async function addUserToBrandAction(
  _prev: AddUserResult,
  formData: FormData,
): Promise<AddUserResult> {
  const ctx = await requireTeamAdmin();
  const parsed = addUserSchema.safeParse({
    email: formData.get("email"), name: formData.get("name") || undefined,
    password: formData.get("password") || undefined, role: formData.get("role"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const repo = getRepository();
  let user = await repo.getUserByEmail(d.email);
  let created = false;
  if (!user) {
    if (!d.password) return { error: "A password is required for a new user." };
    const id = await repo.createUser(d.email, d.name ?? null, d.password);
    user = { id, email: d.email, name: d.name ?? null, passwordHash: null };
    created = true;
  }
  const existingRole = await repo.getUserMembership(user.id, ctx.brand.id);
  if (existingRole) return { error: "This person already has access to this business." };

  await repo.addMembership(user.id, ctx.brand.id, d.role);
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "membership", entityId: user.id,
    action: created ? "add_user_and_invite" : "add_existing_user", metadata: { email: d.email, role: d.role },
  });

  revalidatePath("/settings/users");
  return { error: null, created, member: { userId: user.id, email: d.email, name: d.name ?? null, role: d.role } };
}

export async function changeUserRoleAction(userId: string, role: BrandRole): Promise<{ error: string | null }> {
  const ctx = await requireTeamAdmin();
  if (role === "admin") {
    await getRepository().updateMembershipRole(userId, ctx.brand.id, role);
  } else {
    if (await wouldRemoveLastAdmin(ctx.brand.id, userId)) {
      return { error: "This business must always have at least one admin — promote someone else first." };
    }
    await getRepository().updateMembershipRole(userId, ctx.brand.id, role);
  }
  await getRepository().insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "membership", entityId: userId,
    action: "change_role", metadata: { role },
  });
  revalidatePath("/settings/users");
  return { error: null };
}

export async function removeUserFromBrandAction(userId: string): Promise<{ error: string | null }> {
  const ctx = await requireTeamAdmin();
  if (await wouldRemoveLastAdmin(ctx.brand.id, userId)) {
    return { error: "This business must always have at least one admin — promote someone else first." };
  }
  await getRepository().removeMembership(userId, ctx.brand.id);
  await getRepository().insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "membership", entityId: userId,
    action: "remove_user", metadata: {},
  });
  revalidatePath("/settings/users");
  return { error: null };
}
