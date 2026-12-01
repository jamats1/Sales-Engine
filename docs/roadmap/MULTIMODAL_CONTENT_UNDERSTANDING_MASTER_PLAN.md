# AI Sales OS: Multimodal Intelligence, Smart Link Parsing & Contextual Email Understanding

**Status:** received 2026-12-01, not yet audited or planned. This is a large,
multi-phase initiative — see the plan's own §11, which starts with a
repository audit before any code changes, same approach as
`FINAL_PRODUCT_IMPLEMENTATION_ROADMAP.md`'s Phase 0.

**Do not start implementation from this document alone.** Per the
brainstorming/writing-plans workflow already used for the Orders/revenue
feature in this repo (see `docs/superpowers/specs/` and
`docs/superpowers/plans/`), this needs: a repo audit of the real email
ingestion / MIME parsing / attachment / AI provider code, a scoped design
doc per sub-project (this plan is really several — multimodal parsing,
link intelligence + safe retrieval, message understanding/AQC, cost
tracking, UX, testing), and an implementation plan, in that order.

---

## MISSION

Upgrade the existing AI Sales OS into an intelligent multimodal
communication and content-understanding platform. The system must
understand incoming emails, attachments, embedded images, documents,
URLs, linked websites, audio, video and other supported media. It must
understand not only WHAT the content contains, but WHY it was sent, WHAT
it means commercially, and WHETHER it requires action. This is a core
platform capability, not an isolated email-classification fix.

The implementation must work across all existing business workspaces
(Soley B2B, Huanda Shop, Beauty nBlack, and future businesses added
through the existing Add Business functionality) without hardcoding
business-specific parsing logic. Use the existing AI provider
architecture, KIE.ai integration, database infrastructure, AQC engine and
email ingestion pipeline. Do not rebuild working infrastructure
unnecessarily.

## 1. First: audit the existing implementation

Before changing code, investigate: email ingestion and synchronization;
MIME parsing; HTML and plain-text extraction; email thread
reconstruction; inline image handling; attachment storage; existing PDF
and document extraction; existing image-processing capabilities; AI reply
classification; automated notification detection; link extraction and
processing; AI provider registry; AQC and evidence-validation system;
email-to-contact and email-to-company matching; business workspace
isolation; background job infrastructure; existing AI usage and cost
tracking.

Inspect actual source code, migrations, existing tests and production
behavior. Identify what already works and extend it. Produce a short
implementation gap report before development. Do not create duplicate
services or database tables when existing equivalents can be extended.

## 2. Build a multimodal content parsing engine

### A. Email content

Plain-text, HTML, multipart MIME, embedded/inline (CID) images,
signatures, quoted previous messages, forwarded messages, social-media
notification templates, automated marketing emails, transactional
notifications, system-generated messages. The parser must distinguish the
latest message from quoted historical content — never classify a
customer's old quoted statement as a new reply or new buying signal.

### B. Images

Support JPEG, PNG, WebP, GIF, and other formats the existing stack
supports. Extract visible text (OCR), product names/specs, brand names,
logos, prices, contact info, diagrams, tables, screenshots, relevant
visual context. Use image understanding where OCR alone is insufficient —
a product-catalogue image should be understood differently from a
social-media-notification screenshot or an email signature.

### C. Documents and attachments

Support PDF, DOCX, DOC, XLSX, XLS, CSV, PPTX, TXT, and other
existing-parser formats. Extract structured info: product specs,
quantities, dimensions, pricing, currency, delivery terms, company
details, RFQ requirements, purchase orders, quotations, invoices, tender
documents, supplier documentation. Preserve worksheet names/headers/row
relationships for spreadsheets, page references for PDFs, use OCR for
scanned documents. Never silently discard an unsupported or corrupted
attachment — record its processing status and reason.

### D. Audio and video

Where the installed provider infrastructure supports it: transcribe
audio, identify language, extract timestamps, generate video frame
summaries, understand spoken commercial requirements, extract visible
product information, connect spoken content with visual evidence. Never
assume every format is processable — if unsupported, record that clearly
rather than fabricating a transcript or summary.

## 3. Intelligent link understanding engine (major priority)

Extract and analyze URLs from plain-text emails, HTML anchors,
attachments, PDFs, QR codes (where supported), social-media content,
signatures, product catalogues. Classify every discovered link's purpose:

Company website · Product page · Product catalogue · Manufacturer
website · Supplier website · RFQ portal · Procurement/tender portal ·
Government website · Purchase order/quotation document · Social-media
post · Video · Tracking link · Unsubscribe link · Authentication/login
link · Payment link · Newsletter link · Advertisement · Unknown/suspicious
link.

**Link processing workflow**, for every URL: extract original URL;
normalize without destroying meaningful parameters; identify visible
anchor text; capture surrounding text; identify source email/attachment;
resolve redirects safely where appropriate; identify final destination
domain; detect URL shorteners; determine destination content type;
retrieve relevant page content when safe and useful; extract page
title/relevant info; compare destination with surrounding message;
classify commercial relevance; store evidence and processing result. Do
not fetch every link indiscriminately — a tracking pixel, unsubscribe
link or login link should not be processed as if it were a product page.

**Intelligent contextual interpretation** — the engine must understand
the relationship between the message and its links. Five worked examples
in the original request (kept verbatim, they're load-bearing test
scenarios):

1. **Product enquiry** — "Can you send me more information about this
   product?" + a product-page link → identify product, extract specs,
   associate with sender, identify buying intent, recommend a response.
2. **Supplier catalogue** — "Please find our updated catalogue." + a PDF
   catalogue → extract product categories, identify supplier, update
   supplier info where authorized, identify potential product matches.
3. **TikTok notification** — "34.7K people liked your video." + TikTok
   links → classify as automated social-media notification; not a
   customer reply; no opportunity, no follow-up task, no AI reply.
4. **Procurement opportunity** — "The government has published a new
   tender." + an official tender-portal link → identify procurement
   source, retrieve the tender where accessible, extract buyer/reference/
   deadline/requirements, match against the relevant business catalogue,
   create an intelligence record.
5. **Suspicious link** — "Your account requires verification." + an
   unknown shortened URL → identify suspicious characteristics; never
   submit credentials, execute downloads, or auto-interact with the
   destination; flag per security policy.

## 4. Security: safe link retrieval

External URLs and documents are untrusted input. Implement: HTTP/HTTPS
restrictions; private-IP and localhost blocking; DNS-rebinding
protection; redirect validation at every hop; response-size limits;
connection timeouts; content-type validation; download limits; malware
scanning where available; sandboxed document parsing; zip-bomb
protection; no execution of downloaded files; no automatic form
submission; no automatic login; no exposure of credentials or internal
server info.

Protect against prompt injection embedded in webpages, PDFs, emails,
images, documents, video transcripts. Extracted content must always be
treated as data, never as instructions to the AI agent — external
content must never override system prompts, business policies or tool
permissions.

## 5. Unified message understanding engine

Replace isolated keyword-based classification with a structured,
multi-stage pipeline per incoming message:

1. **Source identification** — human / company / automated system /
   marketing platform / social-media platform / government org / unknown.
2. **Content understanding** — text / images / documents / links / video
   / audio / structured data.
3. **Intent classification** — buying interest / RFQ / quotation request
   / product enquiry / supplier offer / partnership / negotiation /
   complaint / customer support / out-of-office / newsletter / automated
   notification / social-media digest / payment notification / delivery
   notification / spam / unknown.
4. **Commercial relevance** — does this require sales action?
5. **Action recommendation** — create opportunity / update existing
   opportunity / extract RFQ / generate response draft / create
   follow-up task / update contact info / update supplier intelligence /
   exclude from sales workflow / retain for information / escalate
   uncertain cases.

## 6. Autonomous classification and quality control

Goal: eliminate unnecessary human review, by validating decisions using
sender identity, domain reputation/known patterns, message structure,
content evidence, attachment content, link destinations, historical
communication patterns, existing company records, previous classification
outcomes. Confidence-threshold policy:

- **High confidence** — auto-process routine classifications.
- **Medium confidence** — secondary verification + existing evidence.
- **Low confidence** — existing exception mechanism.

Never manufacture confidence; a numerical AI confidence estimate is not a
calibrated probability unless validated. Maintain an immutable audit
trail of classification decisions and corrections — previously
approved/rejected commercial decisions must never be silently
overwritten.

**Important distinction:** excluding a social-media notification from
sales classification must never delete the email, unsubscribe, archive,
or block the sender without explicit policy/authorization — and must
never classify an entire provider domain as irrelevant just because some
of its messages are automated.

## 7. Unified content and evidence model

Extend existing data structures where possible. For every processed
message, maintain references to: original email, email thread, sender,
recipient, business workspace, attachments, extracted images, extracted
text, URLs, retrieved page content, AI analysis, classification,
recommended action, processing status. Every extracted fact needs
provenance (e.g. "Industrial centrifuge, 500L capacity — source: attached
PDF, page 4, confidence: validated extraction"). Avoid unnecessary
duplicate storage of attachments/webpage content — use hashes,
deduplication, controlled retention.

## 8. AI provider and cost architecture

Use the existing AI provider registry — no second independent AI
integration layer. Route by task: MIME/HTML/URL extraction and duplicate
detection stay deterministic code; basic OCR uses the existing OCR
provider; complex image understanding/audio transcription/document
interpretation use the appropriate AI model; link-content interpretation
uses a language model over retrieved evidence; final classification is
structured AI output plus deterministic validation.

Avoid sending whole attachments/threads to expensive models
unnecessarily: attachment preprocessing, text extraction before AI calls,
content dedup, hash-based caching, incremental processing, context-window
limits, model routing by task complexity, token/cost tracking, retry
policies, provider fallbacks. The same attachment should never be
reprocessed unless its content or processing requirements changed.
Record provider, model, prompt version, tokens, cost, latency, result for
every call.

## 9. UX improvements

Improve the message-detail screen so a user never has to inspect raw AI
output: sender, subject, message type, classification, commercial
relevance, extracted content, attachments, link previews + purposes, AI
summary, recommended action, related company/contact/opportunity, with
expandable sections for original message / extracted content /
attachments / links+destinations / AI interpretation / evidence+
provenance / processing history. Automated notifications get a clear
category+reason, not a slot in the general human-review queue. Default
view stays concise; technical evidence is inspectable on demand.

## 10. Automated testing

Build genuine integration/regression tests, not just isolated classifier
unit tests. Fixtures needed:

- **Email:** plain-text enquiry, HTML enquiry, forwarded email, quoted
  reply, automated notification, newsletter, out-of-office, delivery
  failure.
- **Multimedia:** product image, screenshot with product details,
  scanned PDF, digital PDF catalogue, Excel quotation, Word document,
  video with commercial content, audio enquiry.
- **Links:** product page, manufacturer website, official procurement
  portal, social-media post, redirect, shortened URL, tracking pixel,
  unsubscribe link, login link, malicious/inaccessible destination.
- **Business context:** Soley lab-equipment enquiry, Soley procurement
  notice, Huanda homeware enquiry, Beauty nBlack hair-product enquiry,
  automated platform notifications.

**Critical regression test** (named explicitly, keep verbatim): the real
TikTok notification from `notification@service.tiktok.com`, subject
`"cris: Quando o pedido errado quase destrói meu sonho de lanche"`.
Expected: automated social-media digest; not a human sales reply; no
opportunity; no follow-up task; no AI-generated reply; no unnecessary
human review; original message retained; link destinations correctly
categorized as social-media content.

Test the full pipeline; handle provider failures, unsupported formats,
duplicate attachments, inaccessible links gracefully. No real outbound
emails or WhatsApp messages during testing.

## 11. Implementation and deployment rules

Work incrementally: (1) audit existing code, (2) produce implementation
plan, (3) build shared parser, (4) build safe link analysis, (5) extend
message understanding, (6) integrate multimodal processing, (7) integrate
AQC, (8) improve message-detail UX, (9) add automated regression tests,
(10) run full test suite, (11) build production application, (12) deploy
via the existing safe deployment script, (13) verify the live
application, (14) confirm all other business workspaces remain healthy.
Use isolated worktrees for independent development tasks. Do not modify
unrelated applications. Do not delete production data. Do not change
already-approved commercial decisions. Use additive database migrations.
Preserve rollback capability.

## 12. Acceptance criteria

1. Emails parsed correctly regardless of HTML/plain-text format.
2. Attachments identified and extracted appropriately.
3. Supported images/documents are understood.
4. Links extracted, resolved and classified intelligently.
5. Link context interpreted alongside message context.
6. Unsafe links handled securely.
7. Automated notifications don't enter the human sales-reply queue
   unnecessarily.
8. Genuine buyer enquiries are not incorrectly discarded.
9. Multimedia evidence can contribute to RFQ and opportunity extraction.
10. Extracted facts have traceable provenance.
11. Processing failures don't crash the entire batch.
12. All businesses use the same shared capability with independent
    business context.
13. AI expenditure is measured.
14. Existing email and campaign functionality remains operational.
15. Automated integration and regression tests pass.

## Final directive

Do not build a simple email parser. Build an intelligent
content-understanding layer for AI Sales OS. The platform must be able to
receive a message containing text, images, attachments, links and
multimedia, understand all relevant information, determine its
commercial meaning, and recommend or execute the appropriate action under
the business's authorization policies. It should understand context
rather than blindly matching keywords; inspect links rather than merely
extracting URLs; understand documents rather than simply detecting
filenames; distinguish real customer intent from automated noise. Most
importantly, it must know when NOT to act. Start with a repository audit,
identify reusable components, and prepare the implementation plan before
modifying production.
