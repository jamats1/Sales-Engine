/**
 * Email security analysis — phishing detection, sender authentication,
 * spoofing detection, and attachment risk assessment.
 */
import { simpleParser, type ParsedMail } from "mailparser";

export interface SecurityAnalysis {
  /** SPF result from Authentication-Results header */
  spfResult: "pass" | "fail" | "softfail" | "neutral" | "none" | "unknown";
  /** DKIM result from Authentication-Results header */
  dkimResult: "pass" | "fail" | "none" | "unknown";
  /** DMARC result from Authentication-Results header */
  dmarcResult: "pass" | "fail" | "none" | "unknown";
  /** Whether Reply-To differs significantly from From address */
  replyToMismatch: boolean;
  /** Potential sender spoofing detected */
  spoofingRisk: "low" | "medium" | "high";
  /** Attachment risk level */
  attachmentRisk: "safe" | "caution" | "dangerous";
  /** Suspicious indicators found */
  indicators: string[];
  /** Overall threat score (0-1, higher = more suspicious) */
  threatScore: number;
  /** Recommended handling */
  recommendation: "deliver" | "quarantine" | "flag_for_review";
}

// Dangerous file extensions commonly used in malware
const DANGEROUS_EXTENSIONS = new Set([
  "exe", "bat", "cmd", "com", "scr", "pif", "msi", "vbs", "js", "jse",
  "wsf", "wsh", "ps1", "reg", "dll", "drv", "sys", "cpl",
]);

// Caution extensions (macro-capable or potentially risky)
const CAUTION_EXTENSIONS = new Set([
  "doc", "docm", "xls", "xlsm", "ppt", "pptm", "pdf", "zip", "rar",
  "7z", "tar", "gz", "iso", "img", "rtf", "html", "htm", "eml",
]);

/**
 * Analyze a raw MIME email for security threats.
 * Extracts SPF/DKIM/DMARC from Authentication-Results headers,
 * detects spoofing indicators, and assesses attachment risk.
 */
export async function analyzeEmailSecurity(rawSource: string): Promise<SecurityAnalysis> {
  let parsed: ParsedMail;
  try {
    parsed = await simpleParser(rawSource);
  } catch {
    return {
      spfResult: "unknown", dkimResult: "unknown", dmarcResult: "unknown",
      replyToMismatch: false, spoofingRisk: "high", attachmentRisk: "safe",
      indicators: ["MIME parse failed — unable to verify security headers"],
      threatScore: 0.5, recommendation: "flag_for_review",
    };
  }

  const headers = parsed.headers as unknown as Record<string, string | string[]> | undefined;
  const indicators: string[] = [];
  let threatScore = 0;

  // 1. Extract Authentication-Results
  const authResults = extractAuthResults(headers);

  // 2. Check Reply-To mismatch
  const replyToMismatch = checkReplyToMismatch(parsed, headers);
  if (replyToMismatch) {
    indicators.push("Reply-To address differs from From address");
    threatScore += 0.15;
  }

  // 3. Check spoofing indicators
  const spoofingRisk = assessSpoofingRisk(parsed, headers, authResults);
  if (spoofingRisk === "high") {
    threatScore += 0.3;
    indicators.push("Potential sender spoofing detected");
  } else if (spoofingRisk === "medium") {
    threatScore += 0.15;
  }

  // 4. Assess attachment risk
  const attachmentRisk = assessAttachmentRisk(parsed);
  if (attachmentRisk === "dangerous") {
    threatScore += 0.25;
    indicators.push("Dangerous file attachment detected");
  } else if (attachmentRisk === "caution") {
    threatScore += 0.1;
    indicators.push("Attachment requires caution (macro-capable or archive)");
  }

  // 5. Check for suspicious subject lines
  const subjectSuspicion = checkSubjectSuspicion(parsed.subject ?? "");
  if (subjectSuspicion) {
    threatScore += 0.1;
    indicators.push(subjectSuspicion);
  }

  // 6. Check for urgency/manipulation language in body
  const bodyText = typeof (parsed as unknown as Record<string, unknown>).text === "string"
    ? (parsed as unknown as Record<string, unknown>).text as string
    : "";
  const urgencyScore = checkUrgencyLanguage(bodyText);
  if (urgencyScore > 0) {
    threatScore += urgencyScore * 0.1;
  }

  // Normalize threat score to 0-1
  threatScore = Math.min(1, Math.max(0, threatScore));

  // Determine recommendation
  let recommendation: SecurityAnalysis["recommendation"] = "deliver";
  if (threatScore >= 0.6) recommendation = "quarantine";
  else if (threatScore >= 0.3) recommendation = "flag_for_review";

  // Auto-quarantine on dangerous attachments regardless of score
  if (attachmentRisk === "dangerous") recommendation = "quarantine";

  return {
    spfResult: authResults.spf,
    dkimResult: authResults.dkim,
    dmarcResult: authResults.dmarc,
    replyToMismatch,
    spoofingRisk,
    attachmentRisk,
    indicators,
    threatScore: Math.round(threatScore * 100) / 100,
    recommendation,
  };
}

/** Extract SPF/DKIM/DMARC from Authentication-Results header */
function extractAuthResults(headers: Record<string, string | string[]> | undefined) {
  const authHeader = Array.isArray(headers?.["authentication-results"])
    ? headers["authentication-results"].join("; ")
    : (headers?.["authentication-results"] ?? "");

  const result = {
    spf: "none" as SecurityAnalysis["spfResult"],
    dkim: "none" as SecurityAnalysis["dkimResult"],
    dmarc: "none" as SecurityAnalysis["dmarcResult"],
  };

  if (!authHeader) return result;

  const lower = authHeader.toLowerCase();

  // SPF
  if (lower.includes("spf=")) {
    if (lower.includes("spf=pass")) result.spf = "pass";
    else if (lower.includes("spf=fail")) result.spf = "fail";
    else if (lower.includes("spf=softfail")) result.spf = "softfail";
    else if (lower.includes("spf=neutral")) result.spf = "neutral";
  }

  // DKIM
  if (lower.includes("dkim=")) {
    if (lower.includes("dkim=pass")) result.dkim = "pass";
    else if (lower.includes("dkim=fail")) result.dkim = "fail";
  }

  // DMARC
  if (lower.includes("dmarc=")) {
    if (lower.includes("dmarc=pass")) result.dmarc = "pass";
    else if (lower.includes("dmarc=fail")) result.dmarc = "fail";
  }

  return result;
}

/** Check if Reply-To differs significantly from From address */
function checkReplyToMismatch(parsed: ParsedMail, headers: Record<string, string | string[]> | undefined): boolean {
  const fromValue = parsed.from;
  const fromAddress = Array.isArray(fromValue)
    ? (fromValue[0] as { address?: string } | undefined)?.address ?? ""
    : (fromValue as { value?: { address?: string }[] } | undefined)?.value?.[0]?.address ?? "";

  // Check Reply-To header
  const replyToHeader = Array.isArray(headers?.["reply-to"])
    ? headers["reply-to"].join(", ")
    : (headers?.["reply-to"] ?? "");

  if (!replyToHeader || !fromAddress) return false;

  // Extract email from Reply-To
  const replyToMatch = replyToHeader.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  if (!replyToMatch || !replyToMatch[1]) return false;

  const replyToAddress = replyToMatch[1].toLowerCase();
  const fromNormalized = fromAddress.toLowerCase();

  // Mismatch if domains differ significantly
  const fromDomain = fromNormalized.split("@")[1] ?? "";
  const replyToDomain = replyToAddress.split("@")[1] ?? "";

  return fromDomain !== replyToDomain && replyToAddress !== fromNormalized;
}

/** Assess spoofing risk based on header analysis */
function assessSpoofingRisk(
  parsed: ParsedMail,
  headers: Record<string, string | string[]> | undefined,
  authResults: ReturnType<typeof extractAuthResults>,
): "low" | "medium" | "high" {
  const fromValue = parsed.from;
  const fromAddress = Array.isArray(fromValue)
    ? (fromValue[0] as { address?: string } | undefined)?.address ?? ""
    : (fromValue as { value?: { address?: string }[] } | undefined)?.value?.[0]?.address ?? "";

  if (!fromAddress) return "high";

  const fromDomain = fromAddress.split("@")[1]?.toLowerCase() ?? "";

  // Free email providers are harder to spoof legitimately
  const freeProviders = new Set(["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com", "aol.com", "mail.com", "protonmail.com"]);
  const isFreeProvider = freeProviders.has(fromDomain);

  // High risk: failed DMARC + non-free provider
  if (authResults.dmarc === "fail" && !isFreeProvider) return "high";

  // High risk: failed SPF + failed DKIM
  if (authResults.spf === "fail" && authResults.dkim === "fail") return "high";

  // Medium risk: only one authentication passed
  if (authResults.spf === "none" && authResults.dkim === "none" && authResults.dmarc === "none") {
    return isFreeProvider ? "low" : "medium";
  }

  // Medium risk: display name spoofing (name claims to be a company but email is different)
  const displayName = Array.isArray(fromValue)
    ? (fromValue[0] as { name?: string } | undefined)?.name ?? ""
    : "";
  if (displayName && fromDomain && !isFreeProvider) {
    // Check if display name contains a company name but email domain doesn't match
    const companyLike = /[A-Z][a-zA-Z]+(?:\s+(?:Inc|LLC|Ltd|Corp|GmbH|Co|Group|International))?\b/.test(displayName);
    if (companyLike && fromDomain.length > 15) {
      return "medium";
    }
  }

  return "low";
}

/** Assess attachment risk based on file types */
function assessAttachmentRisk(parsed: ParsedMail): "safe" | "caution" | "dangerous" {
  const attachments = parsed.attachments ?? [];
  if (attachments.length === 0) return "safe";

  let hasDangerous = false;
  let hasCaution = false;

  for (const att of attachments) {
    const filename = (att.filename ?? "").toLowerCase();
    const ext = filename.split(".").pop() ?? "";

    if (DANGEROUS_EXTENSIONS.has(ext)) {
      hasDangerous = true;
      break;
    }
    if (CAUTION_EXTENSIONS.has(ext)) hasCaution = true;
  }

  if (hasDangerous) return "dangerous";
  if (hasCaution) return "caution";
  return "safe";
}

/** Check for suspicious subject line patterns */
function checkSubjectSuspicion(subject: string): string | null {
  const lower = subject.toLowerCase();

  // Common phishing subject patterns
  const patterns = [
    { re: /urgent.*action.*required/i, msg: "Urgent action required pattern in subject" },
    { re: /account.*suspended/i, msg: "Account suspension threat in subject" },
    { re: /verify.*identity/i, msg: "Identity verification request in subject" },
    { re: /payment.*failed/i, msg: "Payment failure notification in subject" },
    { re: /win.*prize|congratulations.*winner/i, msg: "Prize/winner notification in subject" },
    { re: /invoice.*overdue|payment.*overdue/i, msg: "Overdue payment notification in subject" },
  ];

  for (const { re, msg } of patterns) {
    if (re.test(lower)) return msg;
  }

  return null;
}

/** Check for urgency/manipulation language in body text */
function checkUrgencyLanguage(body: string): number {
  const lower = body.toLowerCase();
  const urgencyPatterns = [
    /act now|immediate action|within 24 hours|within 48 hours/i,
    /your account.*will be.*suspended|your account.*will be.*closed/i,
    /final notice|last chance|one time offer/i,
    /click.*immediately|respond.*immediately|call.*immediately/i,
    /do not.*ignore|do not.*delay/i,
  ];

  let matches = 0;
  for (const pattern of urgencyPatterns) {
    if (pattern.test(lower)) matches++;
  }

  return Math.min(matches, 3); // Cap at 3
}
