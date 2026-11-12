// Required by Next.js for parallel routes: the fallback this slot renders
// when there's no more-specific match AND no preserved soft-navigation
// state to reuse — i.e. a hard reload or direct link straight to
// /inbox/[id]. Re-exports page.tsx's component so the two can never drift.
export { default } from "./page";
