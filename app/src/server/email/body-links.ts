/**
 * Cleans up link clutter in plain-text email bodies for display. Marketing
 * platforms (SendGrid campaigns, etc.) auto-generate the plain-text version
 * of an HTML email with every link written out as "Label ( long-tracking-url )"
 * or as a bare raw url — unreadable as-is. This turns those into short,
 * clickable link segments; everything else passes through unchanged.
 *
 * Security: only an http(s) url can ever become a segment's `href` — the
 * regexes below require that scheme explicitly, so a crafted body (e.g.
 * "click ( javascript:alert(1) )") is never linkified, just left as text.
 */
export type BodySegment =
  | { type: "text"; value: string }
  | { type: "link"; label: string; href: string };

// No leading lazy group here on purpose: `([^\n(]*?)\(...\)` previously
// made the engine re-scan forward from every position looking for a "(",
// which is quadratic on a long line with none (measured: 160k chars took
// ~10s). Matching the parenthesized url alone is linear; the label is
// then found by a single bounded backward scan per match (below), so
// total label-scanning work across the whole string stays linear too.
const URL_IN_PARENS = /\(\s*(https?:\/\/[^\s()]+)\s*\)/g;
const BARE_URL = /(https?:\/\/[^\s()]+)/g;
const MAX_LABEL_LOOKBACK = 200;

export function segmentBodyLinks(text: string): BodySegment[] {
  const segments: BodySegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(URL_IN_PARENS)) {
    const full = match[0];
    const href = match[1]!;
    const start = match.index!;
    let labelStart = start;
    let scanned = 0;
    while (labelStart > cursor && scanned < MAX_LABEL_LOOKBACK) {
      const ch = text[labelStart - 1];
      if (ch === "\n" || ch === "(") break;
      labelStart--;
      scanned++;
    }
    if (labelStart > cursor) segments.push(...splitBareUrls(text.slice(cursor, labelStart)));
    const rawLabel = text.slice(labelStart, start);
    segments.push({ type: "link", label: rawLabel.trim() || "link", href });
    cursor = start + full.length;
  }
  if (cursor < text.length) segments.push(...splitBareUrls(text.slice(cursor)));
  return segments;
}

function splitBareUrls(text: string): BodySegment[] {
  const segments: BodySegment[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(BARE_URL)) {
    const start = match.index!;
    if (start > lastIndex) segments.push({ type: "text", value: text.slice(lastIndex, start) });
    segments.push({ type: "link", label: "link", href: match[0] });
    lastIndex = start + match[0].length;
  }
  if (lastIndex < text.length) segments.push({ type: "text", value: text.slice(lastIndex) });
  return segments;
}
