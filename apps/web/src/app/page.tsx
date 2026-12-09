import { Suspense } from 'react';
import type { Metadata } from 'next';
import { HomeShell } from '@/components/home-shell';
import { brand } from '@/lib/brand';

// §meta — when a DEEP LINK to a specific document/proposal is shared (the share-link button emits
// ?view=rules&doc=…, ?ip=…, ?proposal=…, ?gp=…), unfurl a card that names THAT document — its title
// on a blue /og card — instead of the generic site card. Runs server-side per request; a plain
// homepage load (no resource param) returns nothing and inherits the default (green) card, and any
// slow/failed lookup falls back to it too, so this never blocks or breaks the page.
// Render per request so generateMetadata sees the live ?doc=/?ip=/… — a static homepage would
// serve the same (default) card for every query string, defeating per-document unfurls.
export const dynamic = 'force-dynamic';

const API = `${process.env.NEXT_PUBLIC_API_URL ?? ''}/api/v1`;

type SP = Record<string, string | string[] | undefined>;

// §meta — server-side copy of the client's framework-score maths (see proposal-checker.tsx
// areaScores/frameworkScore), so the scan share card can show the real Triangle Forces / Vision
// percentage in the link unfurl. Pure; mirrors the client exactly. Returns null when there are none.
type Finding = { area?: string; outcome?: string; role?: string };
function frameworkPct(findings: unknown): number | null {
  if (!Array.isArray(findings)) return null;
  const agg = new Map<string, { w: number; n: number }>();
  const order: string[] = [];
  for (const f of findings as Finding[]) {
    if (!f || f.role === 'verification') continue;
    const l = (f.outcome || '').toLowerCase();
    if (l.includes('not applicable') || l.includes('n/a')) continue;
    const area = f.area || '';
    if (!agg.has(area)) { agg.set(area, { w: 0, n: 0 }); order.push(area); }
    const a = agg.get(area)!;
    a.n += 1;
    a.w += l.includes('condition') ? 0.5 : l.includes('unsupported') || l.includes('unanswered') ? 0 : l.includes('supported') ? 1 : 0;
  }
  if (!order.length) return null;
  const mean = order.reduce((s, area) => { const a = agg.get(area)!; return s + (a.n ? Math.round((a.w / a.n) * 100) : 0); }, 0) / order.length;
  return Math.round(mean);
}

export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }): Promise<Metadata> {
  const sp = await searchParams.catch(() => ({}) as SP);
  const one = (k: string) => { const v = sp[k]; return Array.isArray(v) ? v[0] : v; };

  const view = one('view');

  // §meta — public scan share link (?view=scantool&scan=…): unfurl a "DRep Council Scoring tool" card
  // with the proposal title and its REAL per-category scores, instead of the generic site card.
  const scanId = one('scan');
  if (view === 'scantool' && scanId) {
    try {
      const res = await fetch(`${API}/proposal-checker/scan/${encodeURIComponent(scanId)}`, { signal: AbortSignal.timeout(2500), headers: { accept: 'application/json' } });
      if (res.ok) {
        const d = (await res.json()) as { status?: unknown; title?: unknown; scorePct?: unknown; visionPct?: unknown; questions?: unknown; visionFindings?: unknown };
        const title = typeof d.title === 'string' && d.title.trim() ? d.title.trim() : null;
        if (d.status === 'DONE' && title) {
          const tc = typeof d.scorePct === 'number' ? Math.round(d.scorePct) : null;
          const tf = frameworkPct(d.questions);
          const cv = typeof d.visionPct === 'number' ? Math.round(d.visionPct) : frameworkPct(d.visionFindings);
          const parts = [tc != null ? `Template ${tc}%` : null, tf != null ? `Triangle Forces ${tf}%` : null, cv != null ? `Vision 2030 ${cv}%` : null].filter(Boolean);
          const desc = `Scored with the ${brand.name} Scoring tool. ${parts.join(' · ')}`.trim();
          const image = `/og?tool=score&title=${encodeURIComponent(title)}`
            + (tc != null ? `&tc=${tc}` : '') + (tf != null ? `&tf=${tf}` : '') + (cv != null ? `&cv=${cv}` : '');
          return {
            title: `${title} · ${brand.name}`,
            description: desc,
            openGraph: { title, description: desc, images: [{ url: image, width: 1200, height: 630, alt: title }] },
            twitter: { card: 'summary_large_image', title, description: desc, images: [image] },
          };
        }
      }
    } catch { /* fall through to default card */ }
    return {}; // not DONE / unreachable → default site card
  }

  // §meta — board-generated on-chain score share link (?view=proposalchecker&score=<resultId>):
  // unfurl the same scoring card with the proposal title and its real per-category scores.
  const scoreId = one('score');
  if (view === 'proposalchecker' && scoreId) {
    try {
      const res = await fetch(`${API}/proposal-checker/results/${encodeURIComponent(scoreId)}`, { signal: AbortSignal.timeout(2500), headers: { accept: 'application/json' } });
      if (res.ok) {
        const d = (await res.json()) as { govActionTitle?: unknown; scorePct?: unknown; visionPct?: unknown; questions?: unknown; visionFindings?: unknown };
        const title = typeof d.govActionTitle === 'string' && d.govActionTitle.trim() ? d.govActionTitle.trim() : 'Treasury Withdrawal';
        const tc = typeof d.scorePct === 'number' ? Math.round(d.scorePct) : null;
        const tf = frameworkPct(d.questions);
        const cv = typeof d.visionPct === 'number' ? Math.round(d.visionPct) : frameworkPct(d.visionFindings);
        const parts = [tc != null ? `Template ${tc}%` : null, tf != null ? `Triangle Forces ${tf}%` : null, cv != null ? `Vision 2030 ${cv}%` : null].filter(Boolean);
        const desc = `Scored with the ${brand.name} Scoring tool. ${parts.join(' · ')}`.trim();
        const image = `/og?tool=score&title=${encodeURIComponent(title)}`
          + (tc != null ? `&tc=${tc}` : '') + (tf != null ? `&tf=${tf}` : '') + (cv != null ? `&cv=${cv}` : '');
        return {
          title: `${title} · ${brand.name}`,
          description: desc,
          openGraph: { title, description: desc, images: [{ url: image, width: 1200, height: 630, alt: title }] },
          twitter: { card: 'summary_large_image', title, description: desc, images: [image] },
        };
      }
    } catch { /* fall through to default card */ }
    return {};
  }

  const doc = one('doc');
  const target =
    doc && view === 'rules' ? { path: `/rule-documents/${doc}`, kind: 'Rule document' }
    : doc && view === 'decisions' ? { path: `/decisions/${doc}`, kind: 'Decision' }
    : one('ip') ? { path: `/internal-proposals/${one('ip')}`, kind: 'Internal proposal' }
    : one('proposal') ? { path: `/proposals/${one('proposal')}`, kind: 'Funding proposal' }
    : one('gp') ? { path: `/groups/proposal/${one('gp')}`, kind: 'Proposal' }
    : one('event') ? { path: `/events/${one('event')}`, kind: 'Upcoming event' }
    : null;
  if (!target) return {}; // homepage / non-resource link → keep the default site card

  try {
    const res = await fetch(`${API}${target.path}`, { signal: AbortSignal.timeout(2500), headers: { accept: 'application/json' } });
    if (!res.ok) return {};
    const data = (await res.json()) as { title?: unknown; groupName?: unknown; description?: unknown };
    const title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : null;
    if (!title) return {};
    // OG proposals name their group (e.g. "OG proposal") rather than the generic label.
    const kind = typeof data.groupName === 'string' && data.groupName ? `${data.groupName} proposal` : target.kind;
    // §events — use the event's supporting text as the card description when present.
    const rawDesc = typeof data.description === 'string' && data.description.trim() ? data.description.trim() : null;
    const desc = rawDesc ? rawDesc.slice(0, 200) : `${kind} · ${brand.name}`;
    const image = `/og?title=${encodeURIComponent(title)}&kind=${encodeURIComponent(kind)}`; // resolved against metadataBase
    return {
      title: `${title} · ${brand.name}`,
      description: desc,
      openGraph: { title, description: desc, images: [{ url: image, width: 1200, height: 630, alt: title }] },
      twitter: { card: 'summary_large_image', title, description: desc, images: [image] },
    };
  } catch {
    return {}; // API slow/unreachable → default card, never block the render
  }
}

export default function Home() {
  // Suspense boundary required because HomeShell reads the URL via useSearchParams.
  return (
    <Suspense>
      <HomeShell />
    </Suspense>
  );
}
