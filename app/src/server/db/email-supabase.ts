/* eslint-disable @typescript-eslint/no-explicit-any --
 * PostgREST rows arrive as untyped records; row mappers coerce them into
 * typed entities, matching the conventions of the main driver files. */
/**
 * Email infrastructure (0013) — Supabase driver implementations.
 * Mixed into SupabaseRepository. Uses the service-role client; workspace
 * scoping is enforced by the caller's membership check AND by RLS.
 */
import type { Repository, ThreadListItem, LatestThreadMessage } from "./types";
import type {
  EmailAttachment, EmailCampaign, EmailEvent, EmailEventType, EmailMailbox, EmailMessage,
  EmailSequenceStep, EmailSuppression, EmailThread, EmailThreadNote,
  NewEmailAttachment, SuppressionReason, AiClassification,
  Conversation, NewConversation,
} from "@/server/email/types";

type Sb = { from: (t: string) => any };

function mailboxFromRow(r: any): EmailMailbox {
  return {
    id: r.id, brandId: r.brand_id, name: r.name, emailAddress: r.email_address,
    provider: r.provider, providerConfig: r.provider_config ?? {},
    sendingStatus: r.sending_status, authStatus: r.auth_status, health: r.health,
    dailyLimit: r.daily_limit, hourlyLimit: r.hourly_limit, timezone: r.timezone,
    lastSyncAt: r.last_sync_at ?? null, syncBacklog: r.sync_backlog ?? 0, bounceCount: r.bounce_count,
    complaintCount: r.complaint_count, createdAt: r.created_at,
  };
}

function campaignFromRow(r: any): EmailCampaign {
  return {
    id: r.id, brandId: r.brand_id, name: r.name, description: r.description ?? null,
    targetMarket: r.target_market ?? null, country: r.country ?? null,
    industry: r.industry ?? null, offering: r.offering ?? null,
    status: r.status, tone: r.tone, aiEnabled: !!r.ai_enabled,
    mailboxIds: r.mailbox_ids ?? [], dailyLimit: r.daily_limit,
    timezone: r.timezone, permittedDays: r.permitted_days ?? [1, 2, 3, 4, 5],
    windowStartHour: r.window_start_hour, windowEndHour: r.window_end_hour,
    scheduleAt: r.schedule_at ?? null, createdBy: r.created_by ?? null, createdAt: r.created_at,
    autoPausedAt: r.auto_paused_at ?? null, autoPauseReason: r.auto_pause_reason ?? null,
  };
}

function recipientFromRow(r: any) {
  return {
    id: r.id, campaignId: r.campaign_id, contactId: r.contact_id, status: r.status,
    currentStep: r.current_step, nextSendAt: r.next_send_at ?? null,
    sentCount: r.sent_count, token: r.token, lastEventAt: r.last_event_at ?? null,
    createdAt: r.created_at,
  };
}

function threadFromRow(r: any): ThreadListItem {
  return {
    id: r.id, brandId: r.brand_id, mailboxId: r.mailbox_id ?? null,
    contactId: r.contact_id ?? null, companyId: r.company_id ?? null,
    campaignId: r.campaign_id ?? null, recipientId: r.recipient_id ?? null,
    subject: r.subject, status: r.status, assignedTo: r.assigned_to ?? null,
    starred: !!r.starred, needsAttention: !!r.needs_attention, isRead: !!r.is_read,
    lastMessageAt: r.last_message_at ?? null, createdAt: r.created_at,
    conversationId: r.conversation_id ?? null,
    contactName: r.contacts?.full_name ?? null,
    contactEmail: r.contacts?.email ?? null,
    companyName: r.companies?.display_name ?? null,
  };
}

function conversationFromRow(r: any): Conversation {
  return {
    id: r.id, brandId: r.brand_id, channel: r.channel,
    contactId: r.contact_id ?? null, companyId: r.company_id ?? null,
    status: r.status, assignedTo: r.assigned_to ?? null,
    starred: !!r.starred, needsAttention: !!r.needs_attention,
    lastMessageAt: r.last_message_at ?? null, createdAt: r.created_at,
  };
}

function messageFromRow(r: any): EmailMessage {
  return {
    id: r.id, brandId: r.brand_id, mailboxId: r.mailbox_id ?? null, threadId: r.thread_id,
    campaignId: r.campaign_id ?? null, recipientId: r.recipient_id ?? null,
    direction: r.direction, fromAddress: r.from_address,
    toAddresses: r.to_addresses ?? [], ccAddresses: r.cc_addresses ?? [], bccAddresses: r.bcc_addresses ?? [],
    subject: r.subject, bodyText: r.body_text ?? "",
    rfcMessageId: r.rfc_message_id ?? null, inReplyTo: r.in_reply_to ?? null,
    referencesIds: r.references_ids ?? [],
    aiClassification: r.ai_classification ?? null, aiConfidence: r.ai_confidence ?? null,
    aiSummary: r.ai_summary ?? null, aiRecommendedAction: r.ai_recommended_action ?? null,
    classifiedAt: r.classified_at ?? null, createdAt: r.created_at,
  };
}

export const emailSupabaseMethods: Pick<Repository,
  | "listMailboxes" | "getMailbox" | "createMailbox" | "updateMailbox" | "deleteMailbox"
  | "setMailboxSecrets" | "getMailboxSecrets"
  | "listDomains" | "upsertDomain" | "updateDomain"
  | "createCampaign" | "getCampaign" | "listCampaigns" | "updateCampaign" | "getCampaignHealthStats"
  | "setSequenceSteps" | "listSequenceSteps"
  | "addCampaignRecipients" | "listCampaignRecipients" | "listDueRecipients"
  | "getRecipient" | "getRecipientByToken" | "updateRecipient"
  | "isSuppressed" | "addSuppression" | "listSuppressions" | "removeSuppression"
  | "createConversation" | "getConversation"
  | "createThread" | "getThread" | "updateThread" | "listThreads" | "countUnreadThreads" | "getLatestMessages"
  | "createMessage" | "listMessages" | "getMessage" | "getMessageByRfc" | "setMessageAi" | "updateMessageBodyText"
  | "addThreadNote" | "listThreadNotes"
  | "createAttachment" | "listAttachments" | "getAttachmentData"
  | "addEvent" | "countEvents" | "countMailboxEvents" | "getEmailStats"
  | "logWebhookEvent" | "markWebhookProcessed" | "getSyncCursor" | "setSyncCursor"
  | "getContactEmail" | "getContactBrief"> = {
  async listMailboxes(brandId: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_mailboxes").select("*").eq("brand_id", brandId).order("email_address");
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data ?? []).map(mailboxFromRow);
  },
  async getMailbox(id: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_mailboxes").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data ? mailboxFromRow(data) : null;
  },
  async createMailbox(m: Omit<EmailMailbox, "id" | "createdAt" | "lastSyncAt" | "bounceCount" | "complaintCount"> & { id?: string }) {
    const sb = (this as any).sb as Sb;
    const row = {
      id: m.id, brand_id: m.brandId, name: m.name, email_address: m.emailAddress.toLowerCase(),
      provider: m.provider, provider_config: m.providerConfig, sending_status: m.sendingStatus,
      auth_status: m.authStatus, health: m.health, daily_limit: m.dailyLimit,
      hourly_limit: m.hourlyLimit, timezone: m.timezone,
    };
    Object.keys(row).forEach((k) => (row as any)[k] === undefined && delete (row as any)[k]);
    const { data, error } = await sb.from("email_mailboxes").insert(row).select("id").single();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data.id as string;
  },
  async updateMailbox(id: string, patch: any) {
    const sb = (this as any).sb as Sb;
    const cols: Record<string, string> = {
      name: "name", providerConfig: "provider_config", sendingStatus: "sending_status",
      authStatus: "auth_status", health: "health", dailyLimit: "daily_limit",
      hourlyLimit: "hourly_limit", timezone: "timezone", lastSyncAt: "last_sync_at",
      syncBacklog: "sync_backlog",
    };
    const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
    for (const [k, col] of Object.entries(cols)) if (k in patch) row[col] = patch[k];
    const { error } = await sb.from("email_mailboxes").update(row).eq("id", id);
    if (error) throw new Error(`Supabase: ${error.message}`);
  },
  async deleteMailbox(id: string) {
    const sb = (this as any).sb as Sb;
    const { error } = await sb.from("email_mailboxes").delete().eq("id", id);
    if (error) throw new Error(`Supabase: ${error.message}`);
  },
  async setMailboxSecrets(id: string, enc: string) {
    const sb = (this as any).sb as Sb;
    const { data: existing } = await sb.from("email_mailbox_credentials").select("id").eq("mailbox_id", id).maybeSingle();
    if (existing) {
      const { error } = await sb.from("email_mailbox_credentials")
        .update({ credential_enc: enc, updated_at: new Date().toISOString() }).eq("mailbox_id", id);
      if (error) throw new Error(`Supabase: ${error.message}`);
    } else {
      const { error } = await sb.from("email_mailbox_credentials")
        .insert({ mailbox_id: id, credential_enc: enc });
      if (error) throw new Error(`Supabase: ${error.message}`);
    }
  },
  async getMailboxSecrets(id: string) {
    const sb = (this as any).sb as Sb;
    const { data } = await sb.from("email_mailbox_credentials").select("credential_enc").eq("mailbox_id", id).maybeSingle();
    return data ? (data.credential_enc as string) : null;
  },

  async listDomains(brandId: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_domains").select("*").eq("brand_id", brandId).order("domain");
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data ?? []).map((r: any) => ({
      id: r.id, brandId: r.brand_id, domain: r.domain, verified: !!r.verified,
      spfStatus: r.spf_status, dkimStatus: r.dkim_status, dmarcStatus: r.dmarc_status,
      checkedAt: r.checked_at ?? null, createdAt: r.created_at,
    }));
  },
  async upsertDomain(brandId: string, domain: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_domains")
      .upsert({ brand_id: brandId, domain }, { onConflict: "brand_id,domain" }).select("id").single();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data.id as string;
  },
  async updateDomain(id: string, patch: any) {
    const sb = (this as any).sb as Sb;
    const cols: Record<string, string> = {
      verified: "verified", spfStatus: "spf_status", dkimStatus: "dkim_status",
      dmarcStatus: "dmarc_status", checkedAt: "checked_at",
    };
    const row: Record<string, unknown> = {};
    for (const [k, col] of Object.entries(cols)) if (k in patch) row[col] = patch[k];
    const { error } = await sb.from("email_domains").update(row).eq("id", id);
    if (error) throw new Error(`Supabase: ${error.message}`);
  },

  async createCampaign(c: Omit<EmailCampaign, "id" | "createdAt"> & { id?: string }) {
    const sb = (this as any).sb as Sb;
    const row = {
      id: c.id, brand_id: c.brandId, name: c.name, description: c.description,
      target_market: c.targetMarket, country: c.country, industry: c.industry,
      offering: c.offering, status: c.status, tone: c.tone, ai_enabled: c.aiEnabled,
      mailbox_ids: c.mailboxIds, daily_limit: c.dailyLimit, timezone: c.timezone,
      permitted_days: c.permittedDays, window_start_hour: c.windowStartHour,
      window_end_hour: c.windowEndHour, schedule_at: c.scheduleAt, created_by: c.createdBy,
    };
    Object.keys(row).forEach((k) => (row as any)[k] === undefined && delete (row as any)[k]);
    const { data, error } = await sb.from("email_campaigns").insert(row).select("id").single();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data.id as string;
  },
  async getCampaign(id: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_campaigns").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data ? campaignFromRow(data) : null;
  },
  async listCampaigns(brandId: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_campaigns").select("*").eq("brand_id", brandId).order("created_at", { ascending: false });
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data ?? []).map(campaignFromRow);
  },
  async updateCampaign(id: string, patch: any) {
    const sb = (this as any).sb as Sb;
    const cols: Record<string, string> = {
      name: "name", description: "description", targetMarket: "target_market", country: "country",
      industry: "industry", offering: "offering", status: "status", tone: "tone",
      aiEnabled: "ai_enabled", mailboxIds: "mailbox_ids", dailyLimit: "daily_limit",
      timezone: "timezone", permittedDays: "permitted_days", windowStartHour: "window_start_hour",
      windowEndHour: "window_end_hour", scheduleAt: "schedule_at",
      autoPausedAt: "auto_paused_at", autoPauseReason: "auto_pause_reason",
    };
    const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
    for (const [k, col] of Object.entries(cols)) if (k in patch) row[col] = patch[k];
    const { error } = await sb.from("email_campaigns").update(row).eq("id", id);
    if (error) throw new Error(`Supabase: ${error.message}`);
  },
  async getCampaignHealthStats(campaignId: string) {
    const sb = (this as any).sb as Sb;
    const campaign = await (this as any).getCampaign(campaignId);
    if (!campaign) return { sent: 0, bouncedOrComplained: 0 };

    const { count: sent, error: sentErr } = await sb
      .from("email_events")
      .select("id, email_messages!inner(campaign_id)", { count: "exact", head: true })
      .eq("type", "sent")
      .eq("email_messages.campaign_id", campaignId);
    if (sentErr) throw new Error(`Supabase: ${sentErr.message}`);

    // email_suppressions has no campaign_id - the one table both the
    // DSN-bounce path and every provider webhook path reliably write to,
    // but keyed by email address, not recipient. Two queries + a JS
    // set-intersection, rather than a join Supabase's client can't express
    // across this many hops.
    const { data: recipients, error: recErr } = await sb
      .from("email_campaign_recipients")
      .select("id, contacts(email)")
      .eq("campaign_id", campaignId);
    if (recErr) throw new Error(`Supabase: ${recErr.message}`);
    const { data: suppressed, error: supErr } = await sb
      .from("email_suppressions")
      .select("email_address")
      .eq("brand_id", campaign.brandId)
      .in("reason", ["hard_bounce", "complaint"]);
    if (supErr) throw new Error(`Supabase: ${supErr.message}`);

    const suppressedEmails = new Set((suppressed ?? []).map((s: any) => String(s.email_address).toLowerCase()));
    const bouncedOrComplained = (recipients ?? []).filter((r: any) => {
      const email = r.contacts?.email as string | null | undefined;
      return email && suppressedEmails.has(email.toLowerCase());
    }).length;

    return { sent: sent ?? 0, bouncedOrComplained };
  },

  async setSequenceSteps(campaignId: string, steps: Omit<EmailSequenceStep, "id" | "campaignId">[]) {
    const sb = (this as any).sb as Sb;
    const { error: del } = await sb.from("email_sequence_steps").delete().eq("campaign_id", campaignId);
    if (del) throw new Error(`Supabase: ${del.message}`);
    if (steps.length) {
      const { error } = await sb.from("email_sequence_steps").insert(
        steps.map((s) => ({ campaign_id: campaignId, step_index: s.stepIndex, subject: s.subject, body: s.body, delay_days: s.delayDays })),
      );
      if (error) throw new Error(`Supabase: ${error.message}`);
    }
  },
  async listSequenceSteps(campaignId: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_sequence_steps").select("*").eq("campaign_id", campaignId).order("step_index");
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data ?? []).map((r: any): EmailSequenceStep => ({
      id: r.id, campaignId: r.campaign_id, stepIndex: r.step_index,
      subject: r.subject, body: r.body, delayDays: r.delay_days,
    }));
  },

  async addCampaignRecipients(campaignId: string, contactIds: string[]) {
    const sb = (this as any).sb as Sb;
    const camp = await (this as any).getCampaign(campaignId) as EmailCampaign | null;
    let added = 0, duplicates = 0, suppressed = 0;
    for (const contactId of contactIds) {
      const { data: exists } = await sb.from("email_campaign_recipients").select("id")
        .eq("campaign_id", campaignId).eq("contact_id", contactId).maybeSingle();
      if (exists) { duplicates++; continue; }
      const email = await (this as any).getContactEmail(contactId);
      if (email && camp && await (this as any).isSuppressed(camp.brandId, email)) { suppressed++; continue; }
      const { error } = await sb.from("email_campaign_recipients").insert({
        campaign_id: campaignId, contact_id: contactId,
        token: (globalThis as any).crypto.randomUUID().replace(/-/g, ""),
      });
      if (error) throw new Error(`Supabase: ${error.message}`);
      added++;
    }
    return { added, duplicates, suppressed };
  },
  async listCampaignRecipients(campaignId: string, opts: any = {}) {
    const sb = (this as any).sb as Sb;
    let q = sb.from("email_campaign_recipients").select("*", { count: "exact" }).eq("campaign_id", campaignId);
    if (opts.status) q = q.eq("status", opts.status);
    const { data, count, error } = await q.order("created_at", { ascending: false })
      .range(opts.offset ?? 0, (opts.offset ?? 0) + (opts.limit ?? 50) - 1);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return { items: (data ?? []).map(recipientFromRow), total: count ?? 0 };
  },
  async listDueRecipients(nowIso: string, limit: number) {
    const sb = (this as any).sb as Sb;
    // Two-step: active campaigns, then due recipients within them (PostgREST
    // can't join-filter on another table's columns in one go here). NULL
    // schedule_at / next_send_at means "not scheduled yet" and MUST be
    // treated as due — a plain .lte() would silently exclude NULLs (the
    // SQLite query uses explicit IS NULL OR ... for the same reason).
    const { data: campaigns, error: cErr } = await sb.from("email_campaigns")
      .select("id").eq("status", "active")
      .or(`schedule_at.lte.${nowIso},schedule_at.is.null`);
    if (cErr) throw new Error(`Supabase: ${cErr.message}`);
    const ids = (campaigns ?? []).map((c: any) => c.id);
    if (!ids.length) return [];
    const { data, error } = await sb.from("email_campaign_recipients").select("*")
      .in("campaign_id", ids).eq("status", "pending")
      .or(`next_send_at.lte.${nowIso},next_send_at.is.null`)
      .order("next_send_at", { ascending: true, nullsFirst: true }).limit(limit);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data ?? []).map(recipientFromRow);
  },
  async getRecipient(id: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_campaign_recipients").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data ? recipientFromRow(data) : null;
  },
  async getRecipientByToken(token: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_campaign_recipients").select("*").eq("token", token).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data ? recipientFromRow(data) : null;
  },
  async updateRecipient(id: string, patch: any) {
    const sb = (this as any).sb as Sb;
    const cols: Record<string, string> = {
      status: "status", currentStep: "current_step", nextSendAt: "next_send_at",
      sentCount: "sent_count", lastEventAt: "last_event_at",
    };
    const row: Record<string, unknown> = {};
    for (const [k, col] of Object.entries(cols)) if (k in patch) row[col] = patch[k];
    const { error } = await sb.from("email_campaign_recipients").update(row).eq("id", id);
    if (error) throw new Error(`Supabase: ${error.message}`);
  },

  async isSuppressed(brandId: string, email: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_suppressions").select("id")
      .eq("brand_id", brandId).ilike("email_address", email.trim().toLowerCase()).limit(1);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data ?? []).length > 0;
  },
  async addSuppression(s: { brandId: string; emailAddress: string; domain?: string | null; reason: SuppressionReason; source: string }) {
    const sb = (this as any).sb as Sb;
    const email = s.emailAddress.trim().toLowerCase();
    const { data: exists } = await sb.from("email_suppressions").select("id")
      .eq("brand_id", s.brandId).ilike("email_address", email).limit(1);
    if ((exists ?? []).length) return false;
    const { error } = await sb.from("email_suppressions").insert({
      brand_id: s.brandId, email_address: email,
      domain: s.domain ?? email.split("@")[1] ?? null, reason: s.reason, source: s.source,
    });
    if (error) throw new Error(`Supabase: ${error.message}`);
    return true;
  },
  async listSuppressions(brandId: string, opts: any = {}) {
    const sb = (this as any).sb as Sb;
    let q = sb.from("email_suppressions").select("*", { count: "exact" }).eq("brand_id", brandId);
    if (opts.q) q = q.or(`email_address.ilike.%${opts.q}%,domain.ilike.%${opts.q}%`);
    const { data, count, error } = await q.order("created_at", { ascending: false })
      .range(opts.offset ?? 0, (opts.offset ?? 0) + (opts.limit ?? 50) - 1);
    if (error) throw new Error(`Supabase: ${error.message}`);
    const items: EmailSuppression[] = (data ?? []).map((r: any) => ({
      id: r.id, brandId: r.brand_id, emailAddress: r.email_address, domain: r.domain ?? null,
      reason: r.reason, source: r.source, createdAt: r.created_at,
    }));
    return { items, total: count ?? 0 };
  },
  async removeSuppression(id: string, brandId: string) {
    const sb = (this as any).sb as Sb;
    const { error } = await sb.from("email_suppressions").delete().eq("id", id).eq("brand_id", brandId);
    if (error) throw new Error(`Supabase: ${error.message}`);
  },

  async createConversation(c: NewConversation) {
    const sb = (this as any).sb as Sb;
    const row = {
      id: c.id, brand_id: c.brandId, channel: c.channel, contact_id: c.contactId,
      company_id: c.companyId, status: c.status, assigned_to: c.assignedTo,
      starred: c.starred, needs_attention: c.needsAttention, last_message_at: c.lastMessageAt,
    };
    Object.keys(row).forEach((k) => (row as any)[k] === undefined && delete (row as any)[k]);
    const { data, error } = await sb.from("conversations").insert(row).select("id").single();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data.id as string;
  },
  async getConversation(id: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("conversations").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data ? conversationFromRow(data) : null;
  },

  async createThread(t: Omit<EmailThread, "id" | "createdAt" | "conversationId"> & { id?: string; conversationId?: string | null }) {
    const sb = (this as any).sb as Sb;
    const now = t.lastMessageAt ?? new Date().toISOString();
    // Roadmap P1 #7: every new email thread also gets a channel-neutral
    // conversation row — the abstraction is exercised by email itself,
    // not left as dead schema until WhatsApp exists.
    const conversationId = await (this as any).createConversation({
      brandId: t.brandId, channel: "email", contactId: t.contactId ?? null,
      companyId: t.companyId ?? null, status: t.status, assignedTo: t.assignedTo ?? null,
      starred: t.starred, needsAttention: t.needsAttention, lastMessageAt: now,
    });
    const row = {
      id: t.id, brand_id: t.brandId, mailbox_id: t.mailboxId, contact_id: t.contactId,
      company_id: t.companyId, campaign_id: t.campaignId, recipient_id: t.recipientId,
      subject: t.subject, status: t.status, assigned_to: t.assignedTo,
      starred: t.starred, needs_attention: t.needsAttention, is_read: t.isRead,
      last_message_at: now, conversation_id: conversationId,
    };
    Object.keys(row).forEach((k) => (row as any)[k] === undefined && delete (row as any)[k]);
    const { data, error } = await sb.from("email_threads").insert(row).select("id").single();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data.id as string;
  },
  async getThread(id: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_threads").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    if (!data) return null;
    const { contactName: _c, contactEmail: _e, companyName: _co, ...t } = threadFromRow({ ...data, contacts: null, companies: null });
    return t as EmailThread;
  },
  async updateThread(id: string, patch: any) {
    const sb = (this as any).sb as Sb;
    const cols: Record<string, string> = {
      subject: "subject", status: "status", assignedTo: "assigned_to", starred: "starred",
      needsAttention: "needs_attention", isRead: "is_read", contactId: "contact_id", companyId: "company_id",
      campaignId: "campaign_id", recipientId: "recipient_id", lastMessageAt: "last_message_at",
      mailboxId: "mailbox_id",
    };
    const row: Record<string, unknown> = {};
    for (const [k, col] of Object.entries(cols)) if (k in patch) row[col] = patch[k];
    const { error } = await sb.from("email_threads").update(row).eq("id", id);
    if (error) throw new Error(`Supabase: ${error.message}`);
  },
  async listThreads(brandId: string, opts: any = {}) {
    const sb = (this as any).sb as Sb;
    // PostgREST's .or() cannot reference columns of an embedded/joined
    // resource (contacts.full_name) the way the previous version tried —
    // every search ever run against Supabase threw "failed to parse logic
    // tree", for any non-empty query, with or without other filters. Found
    // during the production acceptance audit; the sqlite driver's plain SQL
    // JOIN was never affected, which is why this went uncaught until now.
    // Fix: resolve matching contacts and companies first, then OR against
    // plain local columns on email_threads itself (subject, contact_id,
    // company_id) — all three real, local columns, which .or() supports
    // natively. The UI promises "search by name, company or email" — the
    // first fix (contacts only) covered name + email but silently missed
    // company, found during a follow-up verification pass.
    let matchingContactIds: string[] = [];
    let matchingCompanyIds: string[] = [];
    if (opts.q) {
      const escaped = String(opts.q).replace(/[%,()]/g, "");
      const [{ data: contactRows, error: contactErr }, { data: companyRows, error: companyErr }] = await Promise.all([
        sb.from("contacts").select("id").eq("brand_id", brandId)
          .or(`full_name.ilike.%${escaped}%,email.ilike.%${escaped}%`),
        // companies has no brand_id of its own (brand scoping is via
        // brand_companies) — searching it unscoped is safe here because
        // the outer email_threads query below is already .eq("brand_id", ...),
        // so a company belonging to another brand can never surface a row.
        sb.from("companies").select("id").ilike("display_name", `%${escaped}%`),
      ]);
      if (contactErr) throw new Error(`Supabase: ${contactErr.message}`);
      if (companyErr) throw new Error(`Supabase: ${companyErr.message}`);
      matchingContactIds = (contactRows ?? []).map((c: { id: string }) => c.id);
      matchingCompanyIds = (companyRows ?? []).map((c: { id: string }) => c.id);
    }

    let q = sb.from("email_threads")
      .select("*, contacts(full_name, email), companies(display_name)", { count: "exact" })
      .eq("brand_id", brandId);
    if (opts.status) q = q.eq("status", opts.status);
    if (opts.starred) q = q.eq("starred", true);
    if (opts.campaignId) q = q.eq("campaign_id", opts.campaignId);
    if (opts.q) {
      const escaped = String(opts.q).replace(/[%,()]/g, "");
      const NONE = "00000000-0000-0000-0000-000000000000";
      const contactIdList = matchingContactIds.length ? matchingContactIds.join(",") : NONE;
      const companyIdList = matchingCompanyIds.length ? matchingCompanyIds.join(",") : NONE;
      q = q.or(`subject.ilike.%${escaped}%,contact_id.in.(${contactIdList}),company_id.in.(${companyIdList})`);
    }
    const { data, count, error } = await q
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .range(opts.offset ?? 0, (opts.offset ?? 0) + (opts.limit ?? 30) - 1);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return { items: (data ?? []).map(threadFromRow), total: count ?? 0 };
  },
  async countUnreadThreads(brandId: string) {
    const sb = (this as any).sb as Sb;
    const { count, error } = await sb.from("email_threads").select("id", { count: "exact", head: true })
      .eq("brand_id", brandId).eq("status", "open").eq("is_read", false);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return count ?? 0;
  },
  async getLatestMessages(threadIds: string[]) {
    if (!threadIds.length) return [];
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_messages").select("thread_id, from_address, body_text, direction, created_at")
      .in("thread_id", threadIds).order("created_at", { ascending: false });
    if (error) throw new Error(`Supabase: ${error.message}`);
    const seen = new Set<string>();
    const out: LatestThreadMessage[] = [];
    for (const r of data ?? []) {
      if (seen.has(r.thread_id)) continue;
      seen.add(r.thread_id);
      out.push({
        threadId: r.thread_id, fromAddress: r.from_address,
        preview: (r.body_text ?? "").replace(/\s+/g, " ").slice(0, 120),
        direction: r.direction, createdAt: r.created_at,
      });
    }
    return out;
  },

  async createMessage(m: Omit<EmailMessage, "id" | "createdAt">) {
    const sb = (this as any).sb as Sb;
    const row = {
      brand_id: m.brandId, mailbox_id: m.mailboxId, thread_id: m.threadId,
      campaign_id: m.campaignId, recipient_id: m.recipientId, direction: m.direction,
      from_address: m.fromAddress, to_addresses: m.toAddresses,
      cc_addresses: m.ccAddresses ?? [], bcc_addresses: m.bccAddresses ?? [], subject: m.subject,
      body_text: m.bodyText, rfc_message_id: m.rfcMessageId, in_reply_to: m.inReplyTo,
      references_ids: m.referencesIds,
    };
    Object.keys(row).forEach((k) => (row as any)[k] === undefined && delete (row as any)[k]);
    const { data, error } = await sb.from("email_messages").insert(row).select("id").single();
    if (error) {
      if (m.mailboxId && m.rfcMessageId && /duplicate key/i.test(error.message)) {
        const { data: dup } = await sb.from("email_messages").select("id")
          .eq("mailbox_id", m.mailboxId).eq("rfc_message_id", m.rfcMessageId).maybeSingle();
        if (dup) return { id: dup.id as string, duplicate: true };
      }
      throw new Error(`Supabase: ${error.message}`);
    }
    return { id: data.id as string, duplicate: false };
  },
  async listMessages(threadId: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_messages").select("*").eq("thread_id", threadId).order("created_at");
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data ?? []).map(messageFromRow);
  },
  async getMessage(id: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_messages").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data ? messageFromRow(data) : null;
  },
  async getMessageByRfc(mailboxId: string, rfcMessageId: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_messages").select("*")
      .eq("mailbox_id", mailboxId).eq("rfc_message_id", rfcMessageId).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data ? messageFromRow(data) : null;
  },
  async updateMessageBodyText(id: string, bodyText: string) {
    const sb = (this as any).sb as Sb;
    const { error } = await sb.from("email_messages").update({ body_text: bodyText }).eq("id", id);
    if (error) throw new Error(`Supabase: ${error.message}`);
  },
  async setMessageAi(id: string, ai: { aiClassification: AiClassification; aiConfidence: number; aiSummary: string; aiRecommendedAction: string; classifiedAt: string }) {
    const sb = (this as any).sb as Sb;
    const { error } = await sb.from("email_messages").update({
      ai_classification: ai.aiClassification, ai_confidence: ai.aiConfidence,
      ai_summary: ai.aiSummary, ai_recommended_action: ai.aiRecommendedAction,
      classified_at: ai.classifiedAt,
    }).eq("id", id);
    if (error) throw new Error(`Supabase: ${error.message}`);
  },

  async addThreadNote(n: Omit<EmailThreadNote, "id" | "createdAt">) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_thread_notes")
      .insert({ thread_id: n.threadId, author_id: n.authorId, body: n.body }).select("id").single();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data.id as string;
  },
  async listThreadNotes(threadId: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_thread_notes").select("*").eq("thread_id", threadId).order("created_at");
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data ?? []).map((r: any): EmailThreadNote => ({
      id: r.id, threadId: r.thread_id, authorId: r.author_id ?? null, body: r.body, createdAt: r.created_at,
    }));
  },

  async createAttachment(a: NewEmailAttachment) {
    const sb = (this as any).sb as any;
    const id = crypto.randomUUID();
    const path = `${a.messageId}/${id}-${a.filename}`;
    const { error: uploadErr } = await sb.storage.from("email-attachments").upload(path, a.data, {
      contentType: a.contentType, upsert: false,
    });
    if (uploadErr) throw new Error(`Supabase Storage: ${uploadErr.message}`);
    const { error } = await sb.from("email_attachments").insert({
      id, message_id: a.messageId, filename: a.filename, content_type: a.contentType,
      size_bytes: a.sizeBytes, storage_path: path,
    });
    if (error) throw new Error(`Supabase: ${error.message}`);
    return id;
  },
  async listAttachments(messageId: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_attachments")
      .select("id, message_id, filename, content_type, size_bytes, created_at")
      .eq("message_id", messageId).order("created_at");
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data ?? []).map((r: any): EmailAttachment => ({
      id: r.id, messageId: r.message_id, filename: r.filename, contentType: r.content_type,
      sizeBytes: r.size_bytes, createdAt: r.created_at,
    }));
  },
  async getAttachmentData(id: string) {
    const sb = (this as any).sb as any;
    const { data: row, error } = await sb.from("email_attachments").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    if (!row) return null;
    const { data: file, error: dlErr } = await sb.storage.from("email-attachments").download(row.storage_path);
    if (dlErr) throw new Error(`Supabase Storage: ${dlErr.message}`);
    const data = Buffer.from(await file.arrayBuffer());
    return { data, filename: row.filename, contentType: row.content_type, messageId: row.message_id };
  },

  async addEvent(e: Omit<EmailEvent, "id" | "createdAt">) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("email_events")
      .insert({ brand_id: e.brandId, message_id: e.messageId, type: e.type, provider: e.provider, payload: e.payload })
      .select("id").single();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data.id as string;
  },
  async countEvents(brandId: string, type: EmailEventType, sinceIso?: string) {
    const sb = (this as any).sb as Sb;
    let q = sb.from("email_events").select("id", { count: "exact", head: true }).eq("brand_id", brandId).eq("type", type);
    if (sinceIso) q = q.gte("created_at", sinceIso);
    const { count, error } = await q;
    if (error) throw new Error(`Supabase: ${error.message}`);
    return count ?? 0;
  },
  async countMailboxEvents(mailboxId: string, type: EmailEventType, sinceIso: string) {
    const sb = (this as any).sb as Sb;
    // Events join messages for mailbox scoping.
    const { data: msgs, error: mErr } = await sb.from("email_messages").select("id").eq("mailbox_id", mailboxId);
    if (mErr) throw new Error(`Supabase: ${mErr.message}`);
    const ids = (msgs ?? []).map((m: any) => m.id);
    if (!ids.length) return 0;
    const { count, error } = await sb.from("email_events").select("id", { count: "exact", head: true })
      .in("message_id", ids).eq("type", type).gte("created_at", sinceIso);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return count ?? 0;
  },
  async getEmailStats(brandId: string) {
    const sb = (this as any).sb as Sb;
    const [sent, delivered, opened, bounced, complaints, replies] = await Promise.all([
      (this as any).countEvents(brandId, "sent") as Promise<number>,
      (this as any).countEvents(brandId, "delivered") as Promise<number>,
      (this as any).countEvents(brandId, "opened") as Promise<number>,
      (this as any).countEvents(brandId, "bounced") as Promise<number>,
      (this as any).countEvents(brandId, "complaint") as Promise<number>,
      (this as any).countEvents(brandId, "replied") as Promise<number>,
    ]);
    const { count: total } = await sb.from("email_campaigns").select("id", { count: "exact", head: true }).eq("brand_id", brandId);
    const { count: active } = await sb.from("email_campaigns").select("id", { count: "exact", head: true }).eq("brand_id", brandId).eq("status", "active");
    return {
      sent, delivered, opened, bounced, complaints, replies,
      totalCampaigns: total ?? 0, activeCampaigns: active ?? 0,
    };
  },

  async logWebhookEvent(provider: string, providerEventId: string, payload: Record<string, unknown>, brandId: string | null) {
    const sb = (this as any).sb as Sb;
    const { error } = await sb.from("email_webhook_events")
      .insert({ provider, provider_event_id: providerEventId, payload, brand_id: brandId });
    if (error) {
      if (/duplicate key/i.test(error.message)) return "duplicate";
      throw new Error(`Supabase: ${error.message}`);
    }
    return "inserted";
  },
  async markWebhookProcessed(id: string) {
    const sb = (this as any).sb as Sb;
    await sb.from("email_webhook_events").update({ processed: true }).eq("id", id);
  },
  async getSyncCursor(mailboxId: string) {
    const sb = (this as any).sb as Sb;
    const { data } = await sb.from("email_sync_cursors").select("cursor").eq("mailbox_id", mailboxId).maybeSingle();
    return data ? (data.cursor as string) : null;
  },
  async setSyncCursor(mailboxId: string, cursor: string) {
    const sb = (this as any).sb as Sb;
    const { error } = await sb.from("email_sync_cursors")
      .upsert({ mailbox_id: mailboxId, cursor, updated_at: new Date().toISOString() });
    if (error) throw new Error(`Supabase: ${error.message}`);
  },

  async getContactEmail(contactId: string) {
    const sb = (this as any).sb as Sb;
    const { data, error } = await sb.from("contacts").select("email").eq("id", contactId).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data?.email ? (data.email as string).trim().toLowerCase() : null;
  },
  async getContactBrief(contactId: string) {
    const sb = (this as any).sb as Sb;
    // contacts has no direct FK to companies (composite FK via
    // brand_companies), so embedding companies here is unresolvable for
    // PostgREST — resolve the company in a second query instead.
    const { data, error } = await sb.from("contacts")
      .select("email, full_name, role, company_id, email_status")
      .eq("id", contactId).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    if (!data) return null;
    let company: any = null;
    if (data.company_id) {
      const res = await sb.from("companies")
        .select("display_name, industry, country_code, website")
        .eq("id", data.company_id).maybeSingle();
      if (!res.error) company = res.data;
    }
    return {
      email: data.email ?? null, fullName: data.full_name ?? null, title: data.role ?? null,
      companyId: data.company_id ?? null, companyName: company?.display_name ?? null, industry: company?.industry ?? null,
      country: company?.country_code ?? null, website: company?.website ?? null,
      emailStatus: data.email_status ?? "unknown",
    };
  },
};
