import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

// Sent threads use the same conversation view as Inbox
export default async function SentThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/inbox/${id}`);
}
