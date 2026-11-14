import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * Attachment download. Requires a real session, same as every other page
 * in the app (requireAppContext redirects to /login otherwise) - never an
 * HMAC link like the unsubscribe route, since this serves content from
 * inside the app, not a one-click action from outside it. Scoped to the
 * viewer's currently active brand, matching every other brand-scoped read
 * in this app (getThread, getMailbox, ...) - the service-role repository
 * call itself doesn't filter by brand, this check is what does.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAppContext();
  const { id } = await params;
  const repo = getRepository();
  const file = await repo.getAttachmentData(id);
  if (!file) return new Response("Not found.", { status: 404 });
  const message = await repo.getMessage(file.messageId);
  if (!message || message.brandId !== ctx.brand.id) return new Response("Not found.", { status: 404 });

  return new Response(file.data as unknown as BodyInit, {
    headers: {
      "content-type": file.contentType,
      "content-disposition": `attachment; filename="${encodeURIComponent(file.filename)}"`,
      "content-length": String(file.data.length),
      "cache-control": "private, no-store",
    },
  });
}
