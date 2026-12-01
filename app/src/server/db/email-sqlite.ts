/* eslint-disable @typescript-eslint/no-explicit-any --
 * SQL rows arrive as untyped driver records; mapping functions coerce them
 * into typed entities, matching the conventions of sqlite.ts/supabase.ts. */
/**
 * Email infrastructure (0013) — SQLite driver implementations.
 * Mixed into SqliteRepository; uses the same q()/parseJson helpers and
 * JSON-as-TEXT conventions as the rest of the driver.
 */
import { randomUUID } from "node:crypto";
import type { Repository, ThreadListItem, LatestThreadMessage } from "./types";
import type {
  EmailAttachment, EmailCampaign, EmailCampaignRecipient, EmailDomain, EmailEvent, EmailEventType,
  EmailMailbox, EmailMessage, EmailSequenceStep, EmailSuppression, EmailThread,
  EmailThreadNote, NewEmailAttachment, RecipientStatus, SuppressionReason, AiClassification,
  Conversation, NewConversation,
} from "@/server/email/types";

function parseJson<T>(v: unknown, fallback: T): T {
  if (v == null) return fallback;
  try {
    return JSON.parse(String(v)) as T;
  } catch {
    return fallback;
  }
}

function mailboxFromRow(r: any): EmailMailbox {
  return {
    id: r.id, brandId: r.brand_id, name: r.name, emailAddress: r.email_address,
    provider: r.provider, providerConfig: parseJson(r.provider_config, {}),
    sendingStatus: r.sending_status, authStatus: r.auth_status, health: r.health,
    dailyLimit: r.daily_limit, hourlyLimit: r.hourly_limit, timezone: r.timezone,
    lastSyncAt: r.last_sync_at ?? null, syncBacklog: r.sync_backlog ?? 0, bounceCount: r.bounce_count,
    complaintCount: r.complaint_count, createdAt: r.created_at,
  };
}

function domainFromRow(r: any): EmailDomain {
  return {
    id: r.id, brandId: r.brand_id, domain: r.domain, verified: !!r.verified,
    spfStatus: r.spf_status, dkimStatus: r.dkim_status, dmarcStatus: r.dmarc_status,
    checkedAt: r.checked_at ?? null, createdAt: r.created_at,
  };
}

function campaignFromRow(r: any): EmailCampaign {
  return {
    id: r.id, brandId: r.brand_id, name: r.name, description: r.description ?? null,
    targetMarket: r.target_market ?? null, country: r.country ?? null,
    industry: r.industry ?? null, offering: r.offering ?? null,
    status: r.status, tone: r.tone, aiEnabled: !!r.ai_enabled,
    mailboxIds: parseJson(r.mailbox_ids, []), dailyLimit: r.daily_limit,
    timezone: r.timezone, permittedDays: parseJson(r.permitted_days, [1, 2, 3, 4, 5]),
    windowStartHour: r.window_start_hour, windowEndHour: r.window_end_hour,
    scheduleAt: r.schedule_at ?? null, createdBy: r.created_by ?? null, createdAt: r.created_at,
    autoPausedAt: r.auto_paused_at ?? null, autoPauseReason: r.auto_pause_reason ?? null,
  };
}

function stepFromRow(r: any): EmailSequenceStep {
  return {
    id: r.id, campaignId: r.campaign_id, stepIndex: r.step_index,
    subject: r.subject, body: r.body, delayDays: r.delay_days,
  };
}

function recipientFromRow(r: any): EmailCampaignRecipient {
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
    contactName: r.contact_name ?? null, contactEmail: r.contact_email ?? null,
    companyName: r.company_name ?? null,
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
    toAddresses: parseJson(r.to_addresses, []), ccAddresses: parseJson(r.cc_addresses, []),
    bccAddresses: parseJson(r.bcc_addresses, []), subject: r.subject, bodyText: r.body_text,
    rfcMessageId: r.rfc_message_id ?? null, inReplyTo: r.in_reply_to ?? null,
    referencesIds: parseJson(r.references_ids, []),
    aiClassification: r.ai_classification ?? null,
    aiConfidence: r.ai_confidence ?? null, aiSummary: r.ai_summary ?? null,
    aiRecommendedAction: r.ai_recommended_action ?? null,
    classifiedAt: r.classified_at ?? null, createdAt: r.created_at,
  };
}

function suppressionFromRow(r: any): EmailSuppression {
  return {
    id: r.id, brandId: r.brand_id, emailAddress: r.email_address, domain: r.domain ?? null,
    reason: r.reason, source: r.source, createdAt: r.created_at,
  };
}

function eventFromRow(r: any): EmailEvent {
  return {
    id: r.id, brandId: r.brand_id, messageId: r.message_id ?? null,
    type: r.type, provider: r.provider, payload: parseJson(r.payload, {}),
    createdAt: r.created_at,
  };
}

const TS = `(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;

export const emailSqliteMethods: Pick<Repository,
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
  listMailboxes(brandId: string) {
    const rows = (this as any).q("SELECT * FROM email_mailboxes WHERE brand_id = ? ORDER BY email_address").all(brandId) as any[];
    return Promise.resolve(rows.map(mailboxFromRow));
  },
  getMailbox(id: string) {
    const r = (this as any).q("SELECT * FROM email_mailboxes WHERE id = ?").get(id) as any;
    return Promise.resolve(r ? mailboxFromRow(r) : null);
  },
  createMailbox(m) {
    const id = m.id ?? randomUUID();
    (this as any).q(
      `INSERT INTO email_mailboxes (id, brand_id, name, email_address, provider, provider_config,
        sending_status, auth_status, health, daily_limit, hourly_limit, timezone, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${TS}, ${TS})`,
    ).run(id, m.brandId, m.name, m.emailAddress.toLowerCase(), m.provider,
      JSON.stringify(m.providerConfig), m.sendingStatus, m.authStatus, m.health,
      m.dailyLimit, m.hourlyLimit, m.timezone);
    return Promise.resolve(id);
  },
  updateMailbox(id: string, patch: any) {
    const cols: Record<string, string> = {
      name: "name", providerConfig: "provider_config", sendingStatus: "sending_status",
      authStatus: "auth_status", health: "health", dailyLimit: "daily_limit",
      hourlyLimit: "hourly_limit", timezone: "timezone", lastSyncAt: "last_sync_at",
      syncBacklog: "sync_backlog",
    };
    const sets: string[] = []; const vals: unknown[] = [];
    for (const [k, col] of Object.entries(cols)) {
      if (k in patch) { sets.push(`${col} = ?`); vals.push(k === "providerConfig" ? JSON.stringify(patch[k]) : patch[k]); }
    }
    if (!sets.length) return Promise.resolve();
    vals.push(id);
    (this as any).q(`UPDATE email_mailboxes SET ${sets.join(", ")}, updated_at = ${TS} WHERE id = ?`).run(...vals);
    return Promise.resolve();
  },
  deleteMailbox(id: string) {
    (this as any).q("DELETE FROM email_mailboxes WHERE id = ?").run(id);
    return Promise.resolve();
  },
  setMailboxSecrets(id: string, enc: string) {
    const existing = (this as any).q("SELECT id FROM email_mailbox_credentials WHERE mailbox_id = ?").get(id) as any;
    if (existing) {
      (this as any).q("UPDATE email_mailbox_credentials SET credential_enc = ?, updated_at = ? WHERE mailbox_id = ?").run(enc, new Date().toISOString(), id);
    } else {
      (this as any).q("INSERT INTO email_mailbox_credentials (id, mailbox_id, credential_enc, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
        .run(randomUUID(), id, enc, new Date().toISOString(), new Date().toISOString());
    }
    return Promise.resolve();
  },
  getMailboxSecrets(id: string) {
    const r = (this as any).q("SELECT credential_enc FROM email_mailbox_credentials WHERE mailbox_id = ?").get(id) as any;
    return Promise.resolve(r ? (r.credential_enc as string) : null);
  },

  listDomains(brandId: string) {
    const rows = (this as any).q("SELECT * FROM email_domains WHERE brand_id = ? ORDER BY domain").all(brandId) as any[];
    return Promise.resolve(rows.map(domainFromRow));
  },
  upsertDomain(brandId: string, domain: string) {
    const existing = (this as any).q("SELECT id FROM email_domains WHERE brand_id = ? AND domain = ?").get(brandId, domain) as any;
    if (existing) return Promise.resolve(existing.id as string);
    const id = randomUUID();
    (this as any).q("INSERT INTO email_domains (id, brand_id, domain, created_at) VALUES (?, ?, ?, ?)").run(id, brandId, domain, new Date().toISOString());
    return Promise.resolve(id);
  },
  updateDomain(id: string, patch: any) {
    const cols: Record<string, string> = {
      verified: "verified", spfStatus: "spf_status", dkimStatus: "dkim_status",
      dmarcStatus: "dmarc_status", checkedAt: "checked_at",
    };
    const sets: string[] = []; const vals: unknown[] = [];
    for (const [k, col] of Object.entries(cols)) {
      if (k in patch) { sets.push(`${col} = ?`); vals.push(k === "verified" ? (patch[k] ? 1 : 0) : patch[k]); }
    }
    if (!sets.length) return Promise.resolve();
    vals.push(id);
    (this as any).q(`UPDATE email_domains SET ${sets.join(", ")} WHERE id = ?`).run(...vals);
    return Promise.resolve();
  },

  createCampaign(c) {
    const id = c.id ?? randomUUID();
    (this as any).q(
      `INSERT INTO email_campaigns (id, brand_id, name, description, target_market, country, industry, offering,
        status, tone, ai_enabled, mailbox_ids, daily_limit, timezone, permitted_days,
        window_start_hour, window_end_hour, schedule_at, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${TS}, ${TS})`,
    ).run(id, c.brandId, c.name, c.description ?? null, c.targetMarket ?? null, c.country ?? null,
      c.industry ?? null, c.offering ?? null, c.status, c.tone, c.aiEnabled ? 1 : 0,
      JSON.stringify(c.mailboxIds), c.dailyLimit, c.timezone, JSON.stringify(c.permittedDays),
      c.windowStartHour, c.windowEndHour, c.scheduleAt ?? null, c.createdBy ?? null);
    return Promise.resolve(id);
  },
  getCampaign(id: string) {
    const r = (this as any).q("SELECT * FROM email_campaigns WHERE id = ?").get(id) as any;
    return Promise.resolve(r ? campaignFromRow(r) : null);
  },
  listCampaigns(brandId: string) {
    const rows = (this as any).q("SELECT * FROM email_campaigns WHERE brand_id = ? ORDER BY created_at DESC").all(brandId) as any[];
    return Promise.resolve(rows.map(campaignFromRow));
  },
  updateCampaign(id: string, patch: any) {
    const cols: Record<string, string> = {
      name: "name", description: "description", targetMarket: "target_market", country: "country",
      industry: "industry", offering: "offering", status: "status", tone: "tone",
      aiEnabled: "ai_enabled", mailboxIds: "mailbox_ids", dailyLimit: "daily_limit",
      timezone: "timezone", permittedDays: "permitted_days", windowStartHour: "window_start_hour",
      windowEndHour: "window_end_hour", scheduleAt: "schedule_at",
      autoPausedAt: "auto_paused_at", autoPauseReason: "auto_pause_reason",
    };
    const sets: string[] = []; const vals: unknown[] = [];
    for (const [k, col] of Object.entries(cols)) {
      if (k in patch) {
        sets.push(`${col} = ?`);
        const v = patch[k];
        vals.push(k === "aiEnabled" ? (v ? 1 : 0) : (k === "mailboxIds" || k === "permittedDays") ? JSON.stringify(v) : v);
      }
    }
    if (!sets.length) return Promise.resolve();
    vals.push(id);
    (this as any).q(`UPDATE email_campaigns SET ${sets.join(", ")}, updated_at = ${TS} WHERE id = ?`).run(...vals);
    return Promise.resolve();
  },

  getCampaignHealthStats(campaignId: string) {
    const sent = ((this as any).q(
      `SELECT COUNT(*) AS n FROM email_events e JOIN email_messages m ON m.id = e.message_id
       WHERE m.campaign_id = ? AND e.type = 'sent'`,
    ).get(campaignId) as any)?.n ?? 0;
    const bouncedOrComplained = ((this as any).q(
      `SELECT COUNT(DISTINCT r.id) AS n FROM email_campaign_recipients r
       JOIN contacts c ON c.id = r.contact_id
       JOIN email_campaigns camp ON camp.id = r.campaign_id
       JOIN email_suppressions s ON lower(s.email_address) = lower(c.email) AND s.brand_id = camp.brand_id
       WHERE r.campaign_id = ? AND s.reason IN ('hard_bounce', 'complaint')`,
    ).get(campaignId) as any)?.n ?? 0;
    return Promise.resolve({ sent, bouncedOrComplained });
  },

  setSequenceSteps(campaignId: string, steps: any[]) {
    (this as any).q("DELETE FROM email_sequence_steps WHERE campaign_id = ?").run(campaignId);
    for (const s of steps) {
      (this as any).q("INSERT INTO email_sequence_steps (id, campaign_id, step_index, subject, body, delay_days) VALUES (?, ?, ?, ?, ?, ?)")
        .run(randomUUID(), campaignId, s.stepIndex, s.subject, s.body, s.delayDays);
    }
    return Promise.resolve();
  },
  listSequenceSteps(campaignId: string) {
    const rows = (this as any).q("SELECT * FROM email_sequence_steps WHERE campaign_id = ? ORDER BY step_index").all(campaignId) as any[];
    return Promise.resolve(rows.map(stepFromRow));
  },

  async addCampaignRecipients(campaignId: string, contactIds: string[]) {
    let added = 0, duplicates = 0, suppressed = 0;
    const camp = ((await (this as any).getCampaign(campaignId)) as EmailCampaign | null);
    for (const contactId of contactIds) {
      const exists = (this as any).q("SELECT id FROM email_campaign_recipients WHERE campaign_id = ? AND contact_id = ?").get(campaignId, contactId) as any;
      if (exists) { duplicates++; continue; }
      const email = await (this as any).getContactEmail(contactId);
      if (email && camp && await (this as any).isSuppressed(camp.brandId, email)) { suppressed++; continue; }
      (this as any).q(
        `INSERT INTO email_campaign_recipients (id, campaign_id, contact_id, status, current_step, sent_count, token, created_at)
         VALUES (?, ?, ?, 'pending', 0, 0, ?, ?)`,
      ).run(randomUUID(), campaignId, contactId, randomUUID().replace(/-/g, ""), new Date().toISOString());
      added++;
    }
    return { added, duplicates, suppressed };
  },
  listCampaignRecipients(campaignId: string, opts: any = {}) {
    const limit = opts.limit ?? 50; const offset = opts.offset ?? 0;
    let where = "WHERE r.campaign_id = ?"; const args: unknown[] = [campaignId];
    if (opts.status) { where += " AND r.status = ?"; args.push(opts.status); }
    const total = ((this as any).q(`SELECT COUNT(*) AS n FROM email_campaign_recipients r ${where}`).get(...args) as any).n as number;
    const rows = (this as any).q(`SELECT r.* FROM email_campaign_recipients r ${where} ORDER BY r.created_at LIMIT ? OFFSET ?`).all(...args, limit, offset) as any[];
    return Promise.resolve({ items: rows.map(recipientFromRow), total });
  },
  listDueRecipients(nowIso: string, limit: number) {
    const rows = (this as any).q(
      `SELECT r.* FROM email_campaign_recipients r
       JOIN email_campaigns c ON c.id = r.campaign_id
       WHERE r.status = 'pending' AND c.status = 'active'
         AND (r.next_send_at IS NULL OR r.next_send_at <= ?)
         AND (c.schedule_at IS NULL OR c.schedule_at <= ?)
       ORDER BY r.next_send_at ASC LIMIT ?`,
    ).all(nowIso, nowIso, limit) as any[];
    return Promise.resolve(rows.map(recipientFromRow));
  },
  getRecipient(id: string) {
    const r = (this as any).q("SELECT * FROM email_campaign_recipients WHERE id = ?").get(id) as any;
    return Promise.resolve(r ? recipientFromRow(r) : null);
  },
  getRecipientByToken(token: string) {
    const r = (this as any).q("SELECT * FROM email_campaign_recipients WHERE token = ?").get(token) as any;
    return Promise.resolve(r ? recipientFromRow(r) : null);
  },
  updateRecipient(id: string, patch: any) {
    const cols: Record<string, string> = {
      status: "status", currentStep: "current_step", nextSendAt: "next_send_at",
      sentCount: "sent_count", lastEventAt: "last_event_at",
    };
    const sets: string[] = []; const vals: unknown[] = [];
    for (const [k, col] of Object.entries(cols)) {
      if (k in patch) { sets.push(`${col} = ?`); vals.push(patch[k]); }
    }
    if (!sets.length) return Promise.resolve();
    vals.push(id);
    (this as any).q(`UPDATE email_campaign_recipients SET ${sets.join(", ")} WHERE id = ?`).run(...vals);
    return Promise.resolve();
  },

  isSuppressed(brandId: string, email: string) {
    const r = (this as any).q("SELECT id FROM email_suppressions WHERE brand_id = ? AND email_address = ?").get(brandId, email.trim().toLowerCase()) as any;
    return Promise.resolve(!!r);
  },
  addSuppression(s: { brandId: string; emailAddress: string; domain?: string | null; reason: SuppressionReason; source: string }) {
    const email = s.emailAddress.trim().toLowerCase();
    const exists = (this as any).q("SELECT id FROM email_suppressions WHERE brand_id = ? AND email_address = ?").get(s.brandId, email) as any;
    if (exists) return Promise.resolve(false);
    (this as any).q("INSERT INTO email_suppressions (id, brand_id, email_address, domain, reason, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(randomUUID(), s.brandId, email, s.domain ?? email.split("@")[1] ?? null, s.reason, s.source, new Date().toISOString());
    return Promise.resolve(true);
  },
  listSuppressions(brandId: string, opts: any = {}) {
    const limit = opts.limit ?? 50; const offset = opts.offset ?? 0;
    let where = "WHERE brand_id = ?"; const args: unknown[] = [brandId];
    if (opts.q) { where += " AND (email_address LIKE ? OR domain LIKE ?)"; args.push(`%${opts.q}%`, `%${opts.q}%`); }
    const total = ((this as any).q(`SELECT COUNT(*) AS n FROM email_suppressions ${where}`).get(...args) as any).n as number;
    const rows = (this as any).q(`SELECT * FROM email_suppressions ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...args, limit, offset) as any[];
    return Promise.resolve({ items: rows.map(suppressionFromRow), total });
  },
  removeSuppression(id: string, brandId: string) {
    (this as any).q("DELETE FROM email_suppressions WHERE id = ? AND brand_id = ?").run(id, brandId);
    return Promise.resolve();
  },

  createConversation(c: NewConversation) {
    const id = c.id ?? randomUUID();
    (this as any).q(
      `INSERT INTO conversations (id, brand_id, channel, contact_id, company_id, status, assigned_to,
        starred, needs_attention, last_message_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, c.brandId, c.channel, c.contactId ?? null, c.companyId ?? null, c.status,
      c.assignedTo ?? null, c.starred ? 1 : 0, c.needsAttention ? 1 : 0, c.lastMessageAt ?? null);
    return Promise.resolve(id);
  },
  getConversation(id: string) {
    const r = (this as any).q("SELECT * FROM conversations WHERE id = ?").get(id) as any;
    return Promise.resolve(r ? conversationFromRow(r) : null);
  },

  createThread(t) {
    const id = t.id ?? randomUUID();
    const now = t.lastMessageAt ?? new Date().toISOString();
    // Roadmap P1 #7: every new email thread also gets a channel-neutral
    // conversation row — the abstraction is exercised by email itself,
    // not left as dead schema until WhatsApp exists. Inlined (not via
    // createConversation) to stay synchronous like the rest of this file.
    const conversationId = randomUUID();
    (this as any).q(
      `INSERT INTO conversations (id, brand_id, channel, contact_id, company_id, status, assigned_to,
        starred, needs_attention, last_message_at)
       VALUES (?, ?, 'email', ?, ?, ?, ?, ?, ?, ?)`,
    ).run(conversationId, t.brandId, t.contactId ?? null, t.companyId ?? null, t.status,
      t.assignedTo ?? null, t.starred ? 1 : 0, t.needsAttention ? 1 : 0, now);
    (this as any).q(
      `INSERT INTO email_threads (id, brand_id, mailbox_id, contact_id, company_id, campaign_id, recipient_id,
        subject, status, assigned_to, starred, needs_attention, is_read, last_message_at, conversation_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${TS})`,
    ).run(id, t.brandId, t.mailboxId ?? null, t.contactId ?? null, t.companyId ?? null,
      t.campaignId ?? null, t.recipientId ?? null, t.subject, t.status,
      t.assignedTo ?? null, t.starred ? 1 : 0, t.needsAttention ? 1 : 0, t.isRead ? 1 : 0, now, conversationId);
    return Promise.resolve(id);
  },
  getThread(id: string) {
    const r = (this as any).q("SELECT * FROM email_threads WHERE id = ?").get(id) as any;
    if (!r) return Promise.resolve(null);
    const { contactName: _cn, contactEmail: _ce, companyName: _cmp, ...t } = threadFromRow(r);
    return Promise.resolve(t as EmailThread);
  },
  updateThread(id: string, patch: any) {
    const cols: Record<string, string> = {
      subject: "subject", status: "status", assignedTo: "assigned_to", starred: "starred",
      needsAttention: "needs_attention", isRead: "is_read", contactId: "contact_id", companyId: "company_id",
      campaignId: "campaign_id", recipientId: "recipient_id", lastMessageAt: "last_message_at",
      mailboxId: "mailbox_id",
    };
    const boolCols = new Set(["starred", "needsAttention", "isRead"]);
    const sets: string[] = []; const vals: unknown[] = [];
    for (const [k, col] of Object.entries(cols)) {
      if (k in patch) { sets.push(`${col} = ?`); vals.push(boolCols.has(k) ? (patch[k] ? 1 : 0) : patch[k]); }
    }
    if (!sets.length) return Promise.resolve();
    vals.push(id);
    (this as any).q(`UPDATE email_threads SET ${sets.join(", ")} WHERE id = ?`).run(...vals);
    return Promise.resolve();
  },
  listThreads(brandId: string, opts: any = {}) {
    const limit = opts.limit ?? 30; const offset = opts.offset ?? 0;
    let where = "WHERE t.brand_id = ?"; const args: unknown[] = [brandId];
    if (opts.status) { where += " AND t.status = ?"; args.push(opts.status); }
    if (opts.starred) { where += " AND t.starred = 1"; }
    if (opts.campaignId) { where += " AND t.campaign_id = ?"; args.push(opts.campaignId); }
    if (opts.q) { where += " AND (t.subject LIKE ? OR c.full_name LIKE ? OR c.email LIKE ? OR co.display_name LIKE ?)"; args.push(`%${opts.q}%`, `%${opts.q}%`, `%${opts.q}%`, `%${opts.q}%`); }
    const base = `FROM email_threads t
      LEFT JOIN contacts c ON c.id = t.contact_id
      LEFT JOIN companies co ON co.id = t.company_id ${where}`;
    const total = ((this as any).q(`SELECT COUNT(*) AS n ${base}`).get(...args) as any).n as number;
    const rows = (this as any).q(
      `SELECT t.*, c.full_name AS contact_name, c.email AS contact_email, co.display_name AS company_name
       ${base} ORDER BY COALESCE(t.last_message_at, t.created_at) DESC LIMIT ? OFFSET ?`,
    ).all(...args, limit, offset) as any[];
    return Promise.resolve({ items: rows.map(threadFromRow), total });
  },
  countUnreadThreads(brandId: string) {
    const r = (this as any).q(
      "SELECT COUNT(*) AS n FROM email_threads WHERE brand_id = ? AND status = 'open' AND is_read = 0",
    ).get(brandId) as any;
    return Promise.resolve(r.n as number);
  },
  getLatestMessages(threadIds: string[]) {
    if (!threadIds.length) return Promise.resolve([]);
    const placeholders = threadIds.map(() => "?").join(",");
    const rows = (this as any).q(
      `SELECT m.thread_id, m.from_address, m.body_text, m.direction, m.created_at
       FROM email_messages m
       JOIN (SELECT thread_id, MAX(created_at) AS mx FROM email_messages WHERE thread_id IN (${placeholders}) GROUP BY thread_id) latest
         ON latest.thread_id = m.thread_id AND latest.mx = m.created_at`,
    ).all(...threadIds) as any[];
    return Promise.resolve(rows.map((r: any): LatestThreadMessage => ({
      threadId: r.thread_id, fromAddress: r.from_address,
      preview: (r.body_text ?? "").replace(/\s+/g, " ").slice(0, 120),
      direction: r.direction, createdAt: r.created_at,
    })));
  },

  createMessage(m: Omit<EmailMessage, "id" | "createdAt">) {
    if (m.mailboxId && m.rfcMessageId) {
      const dup = (this as any).q("SELECT id FROM email_messages WHERE mailbox_id = ? AND rfc_message_id = ?").get(m.mailboxId, m.rfcMessageId) as any;
      if (dup) return Promise.resolve({ id: dup.id as string, duplicate: true });
    }
    const id = randomUUID();
    (this as any).q(
      `INSERT INTO email_messages (id, brand_id, mailbox_id, thread_id, campaign_id, recipient_id, direction,
        from_address, to_addresses, cc_addresses, bcc_addresses, subject, body_text, rfc_message_id, in_reply_to, references_ids, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${TS})`,
    ).run(id, m.brandId, m.mailboxId ?? null, m.threadId, m.campaignId ?? null, m.recipientId ?? null,
      m.direction, m.fromAddress, JSON.stringify(m.toAddresses), JSON.stringify(m.ccAddresses ?? []),
      JSON.stringify(m.bccAddresses ?? []), m.subject, m.bodyText,
      m.rfcMessageId ?? null, m.inReplyTo ?? null, JSON.stringify(m.referencesIds));
    return Promise.resolve({ id, duplicate: false });
  },
  listMessages(threadId: string) {
    const rows = (this as any).q("SELECT * FROM email_messages WHERE thread_id = ? ORDER BY created_at ASC").all(threadId) as any[];
    return Promise.resolve(rows.map(messageFromRow));
  },
  getMessage(id: string) {
    const r = (this as any).q("SELECT * FROM email_messages WHERE id = ?").get(id) as any;
    return Promise.resolve(r ? messageFromRow(r) : null);
  },
  getMessageByRfc(mailboxId: string, rfcMessageId: string) {
    const r = (this as any).q("SELECT * FROM email_messages WHERE mailbox_id = ? AND rfc_message_id = ?").get(mailboxId, rfcMessageId) as any;
    return Promise.resolve(r ? messageFromRow(r) : null);
  },
  updateMessageBodyText(id: string, bodyText: string) {
    (this as any).q("UPDATE email_messages SET body_text = ? WHERE id = ?").run(bodyText, id);
    return Promise.resolve();
  },
  setMessageAi(id: string, ai: { aiClassification: AiClassification; aiConfidence: number; aiSummary: string; aiRecommendedAction: string; classifiedAt: string }) {
    (this as any).q(
      "UPDATE email_messages SET ai_classification = ?, ai_confidence = ?, ai_summary = ?, ai_recommended_action = ?, classified_at = ? WHERE id = ?",
    ).run(ai.aiClassification, ai.aiConfidence, ai.aiSummary, ai.aiRecommendedAction, ai.classifiedAt, id);
    return Promise.resolve();
  },

  addThreadNote(n: Omit<EmailThreadNote, "id" | "createdAt">) {
    const id = randomUUID();
    (this as any).q("INSERT INTO email_thread_notes (id, thread_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, n.threadId, n.authorId ?? null, n.body, new Date().toISOString());
    return Promise.resolve(id);
  },
  listThreadNotes(threadId: string) {
    const rows = (this as any).q("SELECT * FROM email_thread_notes WHERE thread_id = ? ORDER BY created_at ASC").all(threadId) as any[];
    return Promise.resolve(rows.map((r: any): EmailThreadNote => ({
      id: r.id, threadId: r.thread_id, authorId: r.author_id ?? null, body: r.body, createdAt: r.created_at,
    })));
  },

  createAttachment(a: NewEmailAttachment) {
    const id = randomUUID();
    (this as any).q(
      "INSERT INTO email_attachments (id, message_id, filename, content_type, size_bytes, data_base64) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(id, a.messageId, a.filename, a.contentType, a.sizeBytes, a.data.toString("base64"));
    return Promise.resolve(id);
  },
  listAttachments(messageId: string) {
    const rows = (this as any).q(
      "SELECT id, message_id, filename, content_type, size_bytes, created_at FROM email_attachments WHERE message_id = ? ORDER BY created_at ASC",
    ).all(messageId) as any[];
    return Promise.resolve(rows.map((r: any): EmailAttachment => ({
      id: r.id, messageId: r.message_id, filename: r.filename, contentType: r.content_type,
      sizeBytes: r.size_bytes, createdAt: r.created_at,
    })));
  },
  getAttachmentData(id: string) {
    const r = (this as any).q("SELECT * FROM email_attachments WHERE id = ?").get(id) as any;
    if (!r) return Promise.resolve(null);
    return Promise.resolve({
      data: Buffer.from(r.data_base64, "base64"), filename: r.filename,
      contentType: r.content_type, messageId: r.message_id,
    });
  },

  addEvent(e: Omit<EmailEvent, "id" | "createdAt">) {
    const id = randomUUID();
    (this as any).q("INSERT INTO email_events (id, brand_id, message_id, type, provider, payload, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id, e.brandId, e.messageId ?? null, e.type, e.provider, JSON.stringify(e.payload ?? {}), new Date().toISOString());
    return Promise.resolve(id);
  },
  countEvents(brandId: string, type: EmailEventType, sinceIso?: string) {
    const r = sinceIso
      ? (this as any).q("SELECT COUNT(*) AS n FROM email_events WHERE brand_id = ? AND type = ? AND created_at >= ?").get(brandId, type, sinceIso) as any
      : (this as any).q("SELECT COUNT(*) AS n FROM email_events WHERE brand_id = ? AND type = ?").get(brandId, type) as any;
    return Promise.resolve((r?.n ?? 0) as number);
  },
  countMailboxEvents(mailboxId: string, type: EmailEventType, sinceIso: string) {
    const r = (this as any).q(
      `SELECT COUNT(*) AS n FROM email_events e JOIN email_messages m ON m.id = e.message_id
       WHERE m.mailbox_id = ? AND e.type = ? AND e.created_at >= ?`,
    ).get(mailboxId, type, sinceIso) as any;
    return Promise.resolve((r?.n ?? 0) as number);
  },
  getEmailStats(brandId: string) {
    const one = (type: EmailEventType) => ((this as any).q("SELECT COUNT(*) AS n FROM email_events WHERE brand_id = ? AND type = ?").get(brandId, type) as any)?.n ?? 0;
    const camps = (this as any).q("SELECT COUNT(*) AS n FROM email_campaigns WHERE brand_id = ?").get(brandId) as any;
    const active = (this as any).q("SELECT COUNT(*) AS n FROM email_campaigns WHERE brand_id = ? AND status = 'active'").get(brandId) as any;
    return Promise.resolve({
      sent: one("sent"), delivered: one("delivered"), opened: one("opened"),
      bounced: one("bounced"), complaints: one("complaint"), replies: one("replied"),
      totalCampaigns: camps?.n ?? 0, activeCampaigns: active?.n ?? 0,
    });
  },

  logWebhookEvent(provider: string, providerEventId: string, payload: Record<string, unknown>, brandId: string | null) {
    const exists = (this as any).q("SELECT id FROM email_webhook_events WHERE provider = ? AND provider_event_id = ?").get(provider, providerEventId) as any;
    if (exists) return Promise.resolve("duplicate" as const);
    (this as any).q("INSERT INTO email_webhook_events (id, brand_id, provider, provider_event_id, payload, processed, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)")
      .run(randomUUID(), brandId, provider, providerEventId, JSON.stringify(payload ?? {}), new Date().toISOString());
    return Promise.resolve("inserted" as const);
  },
  markWebhookProcessed(id: string) {
    (this as any).q("UPDATE email_webhook_events SET processed = 1 WHERE id = ?").run(id);
    return Promise.resolve();
  },
  getSyncCursor(mailboxId: string) {
    const r = (this as any).q("SELECT cursor FROM email_sync_cursors WHERE mailbox_id = ?").get(mailboxId) as any;
    return Promise.resolve(r ? (r.cursor as string) : null);
  },
  setSyncCursor(mailboxId: string, cursor: string) {
    (this as any).q(
      `INSERT INTO email_sync_cursors (mailbox_id, cursor, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(mailbox_id) DO UPDATE SET cursor = excluded.cursor, updated_at = excluded.updated_at`,
    ).run(mailboxId, cursor, new Date().toISOString());
    return Promise.resolve();
  },

  getContactEmail(contactId: string) {
    const r = (this as any).q("SELECT email FROM contacts WHERE id = ?").get(contactId) as any;
    return Promise.resolve(r?.email ? (r.email as string).trim().toLowerCase() : null);
  },
  getContactBrief(contactId: string) {
    const r = (this as any).q(
      `SELECT c.email, c.full_name, c.role, c.email_status, c.company_id, co.display_name, co.industry, co.country_code, co.website
       FROM contacts c LEFT JOIN companies co ON co.id = c.company_id
       WHERE c.id = ? LIMIT 1`,
    ).get(contactId) as any;
    return Promise.resolve(r ? {
      email: r.email ?? null, fullName: r.full_name ?? null, title: r.role ?? null,
      companyId: r.company_id ?? null, companyName: r.display_name ?? null, industry: r.industry ?? null,
      country: r.country_code ?? null, website: r.website ?? null,
      emailStatus: r.email_status ?? "unknown",
    } : null);
  },
};
