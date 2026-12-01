/**
 * Email infrastructure domain types (migration 0013).
 * All entities are brand-scoped; credentials live in a separate table and
 * are only ever accessed server-side.
 */

export type EmailProvider = "smtp" | "gmail" | "microsoft" | "resend" | "sendgrid" | "mailgun" | "ses";

export interface SmtpConfig {
  smtp_host: string;
  smtp_port: number;
  smtp_security: "none" | "ssl" | "starttls";
  smtp_user: string;
  imap_host: string;
  imap_port: number;
  imap_security: "none" | "ssl" | "starttls";
  imap_user: string;
}

/** Secrets half of the mailbox config — stored AES-256-GCM encrypted only. */
export interface MailboxSecrets {
  smtp_password?: string;
  imap_password?: string;
  api_key?: string;
  oauth_refresh_token?: string;
  oauth_access_token?: string;
  oauth_expires_at?: string;
  ses_access_key_id?: string;
  ses_secret_access_key?: string;
}

export interface EmailMailbox {
  id: string;
  brandId: string;
  name: string;
  emailAddress: string;
  provider: EmailProvider;
  providerConfig: Record<string, unknown>;
  sendingStatus: "active" | "paused" | "disconnected";
  authStatus: "ok" | "expired" | "error" | "untested";
  health: "ok" | "degraded" | "error" | "untested";
  dailyLimit: number;
  hourlyLimit: number;
  timezone: string;
  lastSyncAt: string | null;
  /** Inbound messages found past the sync cursor but not yet processed this cycle (capped at 50/cycle). */
  syncBacklog: number;
  bounceCount: number;
  complaintCount: number;
  createdAt: string;
}

export type EmailDomainStatus = "unknown" | "valid" | "invalid" | "missing";

export interface EmailDomain {
  id: string;
  brandId: string;
  domain: string;
  verified: boolean;
  spfStatus: EmailDomainStatus;
  dkimStatus: EmailDomainStatus;
  dmarcStatus: EmailDomainStatus;
  checkedAt: string | null;
  createdAt: string;
}

export type CampaignStatus =
  | "draft" | "pending_approval" | "scheduled" | "active"
  | "paused" | "completed" | "cancelled" | "failed";

export type CampaignTone = "professional" | "conversational" | "executive" | "technical" | "commercial";

export interface EmailCampaign {
  id: string;
  brandId: string;
  name: string;
  description: string | null;
  targetMarket: string | null;
  country: string | null;
  industry: string | null;
  offering: string | null;
  status: CampaignStatus;
  tone: CampaignTone;
  aiEnabled: boolean;
  mailboxIds: string[];
  dailyLimit: number;
  timezone: string;
  permittedDays: number[];
  windowStartHour: number;
  windowEndHour: number;
  scheduleAt: string | null;
  createdBy: string | null;
  createdAt: string;
  /** Set when the health check auto-paused this campaign (status becomes
   *  "paused" at the same time) - null for a manual pause or when never
   *  auto-paused. Never auto-cleared; only a human resuming it clears both. */
  autoPausedAt: string | null;
  /** Plain-language reason shown to the user, e.g. "Bounces and
   *  complaints reached 7.2% of 45 emails sent." Null unless autoPausedAt is set. */
  autoPauseReason: string | null;
}

export interface EmailSequenceStep {
  id: string;
  campaignId: string;
  stepIndex: number;
  subject: string;
  body: string;
  delayDays: number;
}

export type RecipientStatus =
  | "pending" | "sent" | "replied" | "bounced" | "unsubscribed" | "suppressed" | "skipped" | "failed";

export interface EmailCampaignRecipient {
  id: string;
  campaignId: string;
  contactId: string;
  status: RecipientStatus;
  currentStep: number;
  nextSendAt: string | null;
  sentCount: number;
  token: string;
  lastEventAt: string | null;
  createdAt: string;
}

export interface EmailThread {
  id: string;
  brandId: string;
  mailboxId: string | null;
  contactId: string | null;
  companyId: string | null;
  campaignId: string | null;
  recipientId: string | null;
  subject: string;
  status: "open" | "archived";
  assignedTo: string | null;
  starred: boolean;
  needsAttention: boolean;
  /** True until a new inbound message arrives (ingestInbound sets it false);
   *  set back to true when a member opens the thread. Global per thread,
   *  same as starred/needsAttention/assignedTo - this app has no concept
   *  of a per-viewer read state, consistent with everything else here. */
  isRead: boolean;
  lastMessageAt: string | null;
  createdAt: string;
  /** Roadmap P1 #7 (channel abstraction): links to the channel-neutral
   *  `conversations` row created alongside this thread. Nullable only for
   *  rows that existed before this column was added. */
  conversationId: string | null;
}

/** Roadmap P1 #7: a channel-neutral parent both email threads and (later)
 *  WhatsApp conversations link into — "exercised by email alone" per the
 *  acceptance criteria, before any WhatsApp-specific code exists. */
export type ConversationChannel = "email" | "whatsapp";
export interface Conversation {
  id: string;
  brandId: string;
  channel: ConversationChannel;
  contactId: string | null;
  companyId: string | null;
  status: "open" | "archived";
  assignedTo: string | null;
  starred: boolean;
  needsAttention: boolean;
  lastMessageAt: string | null;
  createdAt: string;
}
export type NewConversation = Omit<Conversation, "id" | "createdAt"> & { id?: string };

export interface EmailMessage {
  id: string;
  brandId: string;
  mailboxId: string | null;
  threadId: string;
  campaignId: string | null;
  recipientId: string | null;
  direction: "outbound" | "inbound";
  fromAddress: string;
  toAddresses: string[];
  /** Visible Cc recipients. Never includes Bcc - see bccAddresses. */
  ccAddresses: string[];
  /** Only ever populated for a message THIS mailbox sent (we know who we
   *  blind-copied); never populated for inbound mail - a Bcc recipient is
   *  invisible to us by definition, nothing to parse. Never surfaced
   *  anywhere a reply-all/forward could leak it to someone else. */
  bccAddresses: string[];
  subject: string;
  bodyText: string;
  rfcMessageId: string | null;
  inReplyTo: string | null;
  referencesIds: string[];
  aiClassification: string | null;
  aiConfidence: number | null;
  aiSummary: string | null;
  aiRecommendedAction: string | null;
  classifiedAt: string | null;
  createdAt: string;
}

export interface EmailThreadNote {
  id: string;
  threadId: string;
  authorId: string | null;
  body: string;
  createdAt: string;
}

/** Metadata only - never the file bytes themselves, which live in the
 *  driver's own storage (Supabase Storage in production; an inline base64
 *  column for the sqlite/dev driver, which has no object storage of its
 *  own) and are fetched separately via getAttachmentData(). */
export interface EmailAttachment {
  id: string;
  messageId: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
}

export type NewEmailAttachment = Omit<EmailAttachment, "id" | "createdAt"> & { data: Buffer };

export type EmailEventType =
  | "sent" | "delivered" | "opened" | "bounced" | "complaint" | "replied" | "unsubscribed" | "failed";

export interface EmailEvent {
  id: string;
  brandId: string;
  messageId: string | null;
  type: EmailEventType;
  provider: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export type SuppressionReason = "unsubscribe" | "hard_bounce" | "complaint" | "manual" | "invalid";

export interface EmailSuppression {
  id: string;
  brandId: string;
  emailAddress: string;
  domain: string | null;
  reason: SuppressionReason;
  source: string;
  createdAt: string;
}

export type AiClassification =
  | "positive_interest" | "rfq" | "more_info" | "meeting_request"
  | "pricing_objection" | "not_interested" | "wrong_contact" | "out_of_office"
  | "referral" | "catalogue_request" | "negotiation" | "follow_up_later"
  | "automated_response" | "needs_review";

export const AI_CLASSIFICATIONS: AiClassification[] = [
  "positive_interest", "rfq", "more_info", "meeting_request", "pricing_objection",
  "not_interested", "wrong_contact", "out_of_office", "referral",
  "catalogue_request", "negotiation", "follow_up_later", "automated_response", "needs_review",
];

/** What an adapter can do — declared per provider, never assumed. */
export interface AdapterCapabilities {
  send: boolean;
  receive: boolean;
  test: boolean;
  trackDelivery: boolean;
  trackOpens: boolean;
  inboundWebhooks: boolean;
  oauth: boolean;
}
