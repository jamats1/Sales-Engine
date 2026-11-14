"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionContext } from "@/server/guard";
import { getRepository } from "@/server/db";

async function requireCatalogAdmin() {
  const ctx = await requireActionContext();
  if (ctx.brand.role !== "admin") throw new Error("Administrator role required.");
  return ctx;
}

const createSchema = z.object({
  label: z.string().trim().min(1, "Label is required.").max(80),
  url: z.string().trim().url("Enter a valid URL (including https://)."),
  industryTag: z.string().trim().max(80).optional(),
  isDefault: z.enum(["on"]).optional(),
});

export type CreateCatalogLinkResult = {
  error: string | null;
  link?: { id: string; label: string; url: string; industryTag: string | null; isDefault: boolean };
};

export async function createCatalogLinkAction(
  _prev: CreateCatalogLinkResult,
  formData: FormData,
): Promise<CreateCatalogLinkResult> {
  const ctx = await requireCatalogAdmin();
  const parsed = createSchema.safeParse({
    label: formData.get("label"), url: formData.get("url"),
    industryTag: formData.get("industryTag") || undefined, isDefault: formData.get("isDefault") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const isDefault = d.isDefault === "on";
  const industryTag = d.industryTag ?? null;

  const id = await getRepository().createCatalogLink({ brandId: ctx.brand.id, label: d.label, url: d.url, industryTag, isDefault });
  await getRepository().insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "catalog_link", entityId: id,
    action: "create", metadata: { label: d.label, industryTag, isDefault },
  });
  revalidatePath("/settings/catalogs");
  revalidatePath("/campaigns");
  return { error: null, link: { id, label: d.label, url: d.url, industryTag, isDefault } };
}

export async function deleteCatalogLinkAction(id: string): Promise<{ error: string | null }> {
  const ctx = await requireCatalogAdmin();
  await getRepository().deleteCatalogLink(ctx.brand.id, id);
  await getRepository().insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "catalog_link", entityId: id,
    action: "delete", metadata: {},
  });
  revalidatePath("/settings/catalogs");
  return { error: null };
}
