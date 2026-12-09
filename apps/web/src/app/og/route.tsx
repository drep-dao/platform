import { ImageResponse } from 'next/og';
import { brand } from '@/lib/brand';

// §meta — a per-resource link-unfurl card. When someone shares a specific document/proposal
// (?view=rules&doc=…, ?ip=…, ?proposal=…, ?gp=…), generateMetadata points og:image here with the
// resource's title + kind, so the preview shows the document name on a distinct BLUE card instead
// of the generic green site card. Rendered on demand by next/og.
// A green/amber/red colour for a score, matching the in-app thresholds (radarHex).
function scoreHex(n: number): string {
  return n >= 80 ? '#34d399' : n >= 50 ? '#fbbf24' : '#fb7185';
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);

  // §meta — scoring-tool share card: "DRep Council Scoring tool" + the proposal title + the real
  // per-category scores (passed as tc/tf/cv), each with a bar. Used by the public scan share link.
  if (searchParams.get('tool') === 'score') {
    const scoreTitle = (searchParams.get('title') || brand.name).slice(0, 160);
    const rows: { label: string; pct: number }[] = [];
    const add = (key: string, label: string) => {
      const raw = searchParams.get(key);
      if (raw == null) return;
      const n = Math.max(0, Math.min(100, Math.round(Number(raw))));
      if (Number.isFinite(n)) rows.push({ label, pct: n });
    };
    add('tc', 'Template coverage');
    add('tf', 'Triangle Forces');
    add('cv', 'Cardano Vision 2030');
    // satori's bundled font has no ₳ glyph (renders as a tofu box), so spell it out for the image.
    const cleanTitle = scoreTitle.replace(/₳\s*/g, 'ADA ');
    const tSize = cleanTitle.length > 90 ? 40 : cleanTitle.length > 55 ? 48 : 58;
    return new ImageResponse(
      (
        // space-between keeps the (header+title) block and the scores block apart, so a long title can
        // never overlap the scores — each group grows within its own half.
        <div style={{ height: '100%', width: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '56px', color: '#ecfdf5', background: 'radial-gradient(120% 140% at 100% 0, #0e6f73 0%, #0e7a4b 46%, #0b5f3b 100%)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 28, letterSpacing: 1, textTransform: 'uppercase', opacity: 0.92 }}>
              <div style={{ display: 'flex', width: 16, height: 16, borderRadius: 16, background: '#6ee7b7' }} />
              {brand.name} Scoring tool
            </div>
            <div style={{ display: 'flex', fontSize: tSize, fontWeight: 700, lineHeight: 1.1, maxWidth: 1080 }}>{cleanTitle}</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {rows.map((r) => (
              <div key={r.label} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 32 }}>
                  <div style={{ display: 'flex' }}>{r.label}</div>
                  <div style={{ display: 'flex', fontWeight: 700, color: scoreHex(r.pct) }}>{r.pct}%</div>
                </div>
                <div style={{ display: 'flex', width: '100%', height: 16, background: 'rgba(255,255,255,0.18)', borderRadius: 8 }}>
                  <div style={{ display: 'flex', width: `${r.pct}%`, height: 16, background: scoreHex(r.pct), borderRadius: 8 }} />
                </div>
              </div>
            ))}
            {rows.length === 0 ? <div style={{ display: 'flex', fontSize: 30, opacity: 0.85 }}>Automated proposal score</div> : null}
          </div>
        </div>
      ),
      { width: 1200, height: 630 },
    );
  }

  const title = (searchParams.get('title') || brand.name).slice(0, 160);
  const kind = (searchParams.get('kind') || 'Cardano governance').slice(0, 60);
  // Long titles get a smaller face so they still fit within the card.
  const titleSize = title.length > 90 ? 56 : title.length > 55 ? 68 : 84;

  return new ImageResponse(
    (
      <div
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '84px',
          color: '#eff6ff',
          background: 'radial-gradient(120% 140% at 100% 0, #2563eb 0%, #1d4ed8 45%, #1e3a8a 100%)',
        }}
      >
        <div style={{ fontSize: 38, letterSpacing: 1, opacity: 0.85, textTransform: 'uppercase' }}>{kind}</div>
        <div style={{ display: 'flex', fontSize: titleSize, fontWeight: 700, lineHeight: 1.05, maxWidth: 1000 }}>{title}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 34, opacity: 0.85 }}>
          <div style={{ width: 16, height: 16, borderRadius: 16, background: '#93c5fd' }} />
          {brand.name}
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
