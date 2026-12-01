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

const LABELED_LINK = /([^\n(]*?)\(\s*(https?:\/\/[^\s()]+)\s*\)/g;
const BARE_URL = /(https?:\/\/[^\s()]+)/g;

export function segmentBodyLinks(text: string): BodySegment[] {
  const segments: BodySegment[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(LABELED_LINK)) {
    const [full, rawLabel, href] = match as unknown as [string, string, string];
    const start = match.index!;
    if (start > lastIndex) segments.push(...splitBareUrls(text.slice(lastIndex, start)));
    segments.push({ type: "link", label: rawLabel.trim() || "link", href });
    lastIndex = start + full.length;
  }
  if (lastIndex < text.length) segments.push(...splitBareUrls(text.slice(lastIndex)));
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
