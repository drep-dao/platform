'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  proposalCheckerApi as api,
  ruleDocumentsApi,
  type PcTemplate,
  type PcTemplateDetail,
  type PcGovAction,
  type PcGovActionDetail,
  type PcResult,
  type PcAiConfig,
  type PcCheckResult,
  type PcFinding,
  type PcReviewFramework,
  type PcVisionConfig,
  type PcPublicScanConfig,
  type PcTierConfig,
  type PcTierNames,
  type PcScored,
  type PcScan,
  type PcScanList,
  type PcEvidenceItem,
  type PcSource,
  type PcAdditionalResource,
  type PcRepoGithub,
  type RuleDocSummary,
} from '@/lib/api';
import { useT } from '@/lib/prefs-context';
import { useUrlNav } from '@/lib/use-url-nav';
import { brand } from '@/lib/brand';
import { safeHref } from '@/lib/safe-url';
import { Markdown } from './markdown';

/** A share button for a board-generated on-chain score: copies the public link to the clipboard (the
 *  link itself is not shown) and flashes a confirmation. The label makes the action explicit. */
function CopyScoreLink({ resultId }: { resultId: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const onClick = async () => {
    const url = `${window.location.origin}${window.location.pathname}?view=proposalchecker&score=${resultId}`;
    try { await navigator.clipboard.writeText(url); } catch { /* clipboard unavailable */ }
    setCopied(true); setTimeout(() => setCopied(false), 2500);
  };
  return (
    <button onClick={onClick} className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium transition-all ${copied ? 'border-emerald-500 bg-emerald-600 text-white' : 'border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'}`}>
      {copied ? `✓ ${t('Link copied to your clipboard')}` : t('Copy link to share this score')}
    </button>
  );
}

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
const fmtTime = (unix: number) => (unix ? new Date(unix * 1000).toLocaleDateString() : '—');
const shortId = (id: string) => (id.length > 24 ? `${id.slice(0, 14)}…${id.slice(-6)}` : id);

export const scoreColor = (p: number) => (p >= 80 ? 'text-emerald-600 dark:text-emerald-400' : p >= 50 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400');
const scoreBar = (p: number) => (p >= 80 ? 'bg-emerald-500' : p >= 50 ? 'bg-amber-500' : 'bg-rose-500');

/** Colour for a framework outcome label (checked most-specific first; works for edited labels). */
const outcomeStyle = (label: string) => {
  const l = label.toLowerCase();
  if (l.includes('not applicable')) return 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400';
  if (l.includes('condition')) return 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300';
  if (l.includes('unsupported')) return 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300';
  if (l.includes('unanswered')) return 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300';
  if (l.includes('supported')) return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300';
  return 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400';
};
const sourceLabel = (t: (s: string) => string, tpl: PcTemplate) =>
  tpl.source === 'LINK' ? t('link') : tpl.source === 'RULE_DOC' ? t('internal document') : tpl.fileName || t('upload');

/** Colour for an on-chain governance-action status badge. */
const statusStyle = (s: string) => {
  const l = (s || '').toLowerCase();
  if (l === 'active') return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300';
  if (l === 'enacted' || l === 'ratified') return 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300';
  return 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400';
};

/** A small "copy to clipboard" button with brief confirmation. */
function CopyButton({ getText }: { getText: () => string | Promise<string> }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(await getText());
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard unavailable */ }
  };
  return (
    <button onClick={copy} className="rounded-md border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">
      {copied ? t('copied') : t('copy')}
    </button>
  );
}

/** Plain-text rendering of the framework for the clipboard. */
function frameworkToText(fw: PcReviewFramework): string {
  const outcomes = fw.outcomes.map((o) => `- ${o.label}: ${o.definition}`).join('\n');
  const areas = fw.areas
    .map((a) => `${a.title}${a.description ? ` — ${a.description}` : ''}\n${a.questions.map((q) => `${q.id}. ${q.text}`).join('\n')}`)
    .join('\n\n');
  return `${fw.title}\n\nReview outcomes:\n${outcomes}\n\nQuestions:\n${areas}${fw.attribution ? `\n\n${fw.attribution}` : ''}`;
}

/** Honest limits: the score is an automated reading of the proposal, not verification of its claims,
 *  and not the Council's opinion. Shown on the public score page, the board setup, and "Score a draft". */
export function ScoreDisclaimer() {
  const t = useT();
  return (
    <div className="space-y-1.5 rounded-md border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
      <p className="font-semibold">{t("What this score is, and what it isn't")}</p>
      <p>{t('This score is produced by an automated AI reading tool. It is not the view of the DRep Council or its members on the proposal, it is not a vote or a recommendation, and it carries no weight in any Council decision.')}</p>
      <p>{t('A high score is not an endorsement, and a low score is not a rejection. The score does not say whether a proposal is good, should be funded, or should be approved.')}</p>
      <p><span className="font-semibold">{t('What the tool does:')}</span>{' '}{t("it reads the proposal and checks whether it addresses the questions in the Council's template and review framework, and points to the passage it read for each one. It does not judge the quality, accuracy, or merit of the answers, and it does not verify that any claim or linked evidence is true.")}</p>
      <p>{t('Always read the proposal and the cited passages yourself, and form your own judgment.')}</p>
    </div>
  );
}

/** A single board-generated score opened from a share link (?view=proposalchecker&score=<id>): a
 *  branded, read-only card anyone can view — tool + proposal title + the real per-category scores. */
function SharedScore({ id }: { id: string }) {
  const t = useT();
  const { setParams } = useUrlNav();
  const [r, setR] = useState<PcResult | null>(null);
  const [framework, setFramework] = useState<PcReviewFramework | null>(null);
  const [notFound, setNotFound] = useState(false);
  useEffect(() => {
    setR(null); setNotFound(false);
    api.getResult(id).then(setR).catch(() => setNotFound(true));
    api.framework().then(setFramework).catch(() => setFramework(null));
  }, [id]);
  const backAll = () => setParams({ score: null });
  if (notFound) return (
    <div className="space-y-3">
      <button onClick={backAll} className="text-sm text-emerald-700 underline dark:text-emerald-400">← {t('See all scored proposals')}</button>
      <p className="text-sm text-neutral-500">{t('This score was not found.')}</p>
    </div>
  );
  if (!r) return <p className="text-sm text-neutral-500">{t('Loading…')}</p>;
  const amt = r.amountAda != null ? Number(r.amountAda) : null;
  return (
    <div className="space-y-4">
      <ScoreDisclaimer />
      <div className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-950">
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
            <img src={brand.icon} alt="" className="h-5 w-5" />
            {t('DRep Council Scoring tool')}
          </span>
          <CopyScoreLink resultId={r.id} />
        </div>
        <h2 className="text-xl font-bold tracking-tight">{r.govActionTitle || t('Treasury Withdrawal')}</h2>
        <p className="mt-0.5 text-xs text-neutral-500">{t('Automated score')}{amt != null ? ` · ${amt.toLocaleString()} ₳ ${t('requested')}` : ''}</p>
        <div className="mt-3"><ResultCard r={r} framework={framework} /></div>
      </div>
      {/* The on-chain proposal's own content, so a viewer can read the proposal next to its score. */}
      <ProposalDetail proposalId={r.govActionId} />
      <button onClick={backAll} className="text-sm text-emerald-700 underline dark:text-emerald-400">← {t('See all scored proposals')}</button>
    </div>
  );
}

/** Public read-only view: the template + framework in use, and the scored Treasury Withdrawals.
 *  Scores are generated by the board in "Proposal Score Setup". */
export function ProposalChecker() {
  const t = useT();
  const { get } = useUrlNav();
  const sharedScore = get('score');
  const [templates, setTemplates] = useState<PcTemplate[] | null>(null);
  const [results, setResults] = useState<PcResult[] | null>(null);
  const [actions, setActions] = useState<PcGovAction[] | null>(null);
  const [framework, setFramework] = useState<PcReviewFramework | null>(null);
  const [vision, setVision] = useState<PcVisionConfig | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (sharedScore) return; // a shared single score is shown instead — skip the full-page fetches
    api.templates().then(setTemplates).catch((e) => setError(e instanceof Error ? e.message : 'failed'));
    api.results().then(setResults).catch(() => setResults([]));
    api.govActions(150).then(setActions).catch(() => setActions([])); // for submission-date ordering
    api.framework().then(setFramework).catch(() => setFramework(null));
    api.vision().then(setVision).catch(() => setVision(null));
  }, [sharedScore]);

  if (sharedScore) return <SharedScore id={sharedScore} />;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">{t('On-chain Proposal Score')}</h2>
        <p className="text-sm text-neutral-500">
          {t('Each Treasury Withdrawal governance action is scored against the Council template (Template coverage) and the review framework below. Scores are generated by the board; this page is read-only.')}
        </p>
      </div>
      <ScoreDisclaimer />
      {error ? <div className="text-sm text-red-600">{error}</div> : null}

      <TemplatePicker templates={templates} />
      <FrameworkView framework={framework} />
      <VisionView vision={vision} />
      <ScoredList results={results} actions={actions} templates={templates ?? []} framework={framework} />
    </div>
  );
}

/** The shared icon used for every scored Treasury Withdrawal in the list. */
function ScoreIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="m9 15 2 2 4-4" />
    </svg>
  );
}

/** Public, read-only: the framework questions in use, with a preview. Mirrors the Template row style. */
function FrameworkView({ framework }: { framework: PcReviewFramework | null }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const totalQs = framework ? framework.areas.reduce((s, a) => s + a.questions.length, 0) : 0;
  return (
    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800">
      <div className="border-b border-neutral-200 px-3 py-2 dark:border-neutral-800">
        <span className="font-semibold">{t('Framework questions')}</span> <span className="text-xs font-normal text-neutral-400">{t('(a separate decision framework — the Triangle Forces Framework, by Jürgen Proschinger)')}</span>
      </div>
      {framework === null ? (
        <p className="p-3 text-sm text-neutral-500">{t('Loading…')}</p>
      ) : (
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          <li className="p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="font-medium">{framework.title}</span>
                <span className="ml-2 text-xs text-neutral-400">{framework.areas.length} {t('areas')} · {totalQs} {t('questions')}</span>
              </div>
              <div className="flex shrink-0 gap-2">
                <CopyButton getText={() => frameworkToText(framework)} />
                <button onClick={() => setOpen((o) => !o)} className="rounded-md border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">{open ? t('hide') : t('view')}</button>
              </div>
            </div>
            {open ? (
              <div className="mt-2 space-y-3 rounded-md border border-neutral-200 bg-neutral-50 p-2 dark:border-neutral-800 dark:bg-neutral-900">
                <p className="text-xs text-neutral-500">{t('The platform reads each proposal and its evidence and assigns every question below one of these review outcomes:')}</p>
                <ul className="space-y-0.5">
                  {framework.outcomes.map((o) => (
                    <li key={o.key} className="flex items-start gap-2 text-xs">
                      <span className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${outcomeStyle(o.label)}`}>{o.label}</span>
                      <span className="text-neutral-500">{o.definition}</span>
                    </li>
                  ))}
                </ul>
                <div className="pt-1 text-xs font-medium text-neutral-600 dark:text-neutral-300">{t('Questions')}</div>
                {framework.areas.map((area) => (
                  <div key={area.key} className="text-sm">
                    <div className="font-medium">{area.title}{area.description ? <span className="ml-1 text-xs font-normal text-neutral-400">— {area.description}</span> : null}</div>
                    <ul className="ml-4 list-decimal space-y-0.5 text-xs text-neutral-600 dark:text-neutral-300">
                      {area.questions.map((q) => <li key={q.id} value={q.id}>{q.text}</li>)}
                    </ul>
                  </div>
                ))}
                {framework.attribution ? <p className="text-[10px] text-neutral-400">{framework.attribution}</p> : null}
              </div>
            ) : null}
          </li>
        </ul>
      )}
    </div>
  );
}

/** Public, read-only: how the platform uses the Cardano Vision 2030 strategy — the reference digest
 *  and the alignment questions. Mirrors the Framework box. */
function VisionView({ vision }: { vision: PcVisionConfig | null }) {
  const t = useT();
  const [openQ, setOpenQ] = useState(false);
  const [openRef, setOpenRef] = useState(false);
  const fw = vision?.framework ?? null;
  const totalQs = fw ? fw.areas.reduce((s, a) => s + a.questions.length, 0) : 0;
  return (
    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800">
      <div className="border-b border-neutral-200 px-3 py-2 dark:border-neutral-800">
        <span className="font-semibold">{t('Cardano Vision 2030')}</span> <span className="text-xs font-normal text-neutral-400">{t('(how well the proposal aligns with the Cardano 2030 Strategy)')}</span>
      </div>
      {vision === null || fw === null ? (
        <p className="p-3 text-sm text-neutral-500">{t('Loading…')}</p>
      ) : (
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          <li className="p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="font-medium">{fw.title}</span>
                <span className="ml-2 text-xs text-neutral-400">{fw.areas.length} {t('areas')} · {totalQs} {t('questions')}</span>
              </div>
              <div className="flex shrink-0 gap-2">
                {vision.sourceUrl ? <a href={vision.sourceUrl} target="_blank" rel="noreferrer" className="rounded-md border border-neutral-300 px-2 py-0.5 text-xs text-emerald-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-emerald-400 dark:hover:bg-neutral-800">{t('source')}</a> : null}
                <button onClick={() => setOpenRef((o) => !o)} className="rounded-md border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">{openRef ? t('hide reference') : t('reference')}</button>
                <button onClick={() => setOpenQ((o) => !o)} className="rounded-md border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">{openQ ? t('hide') : t('view')}</button>
              </div>
            </div>
            {openRef ? (
              <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md border border-neutral-200 bg-neutral-50 p-2 text-[11px] text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">{vision.reference}</pre>
            ) : null}
            {openQ ? (
              <div className="mt-2 space-y-3 rounded-md border border-neutral-200 bg-neutral-50 p-2 dark:border-neutral-800 dark:bg-neutral-900">
                <p className="text-xs text-neutral-500">{t('The platform reads each proposal and assigns every question below one of these outcomes:')}</p>
                <ul className="space-y-0.5">
                  {fw.outcomes.map((o) => (
                    <li key={o.key} className="flex items-start gap-2 text-xs">
                      <span className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${outcomeStyle(o.label)}`}>{o.label}</span>
                      <span className="text-neutral-500">{o.definition}</span>
                    </li>
                  ))}
                </ul>
                <div className="pt-1 text-xs font-medium text-neutral-600 dark:text-neutral-300">{t('Questions')}</div>
                {fw.areas.map((area) => (
                  <div key={area.key} className="text-sm">
                    <div className="font-medium">{area.title}{area.description ? <span className="ml-1 text-xs font-normal text-neutral-400">— {area.description}</span> : null}</div>
                    <ul className="ml-4 list-decimal space-y-0.5 text-xs text-neutral-600 dark:text-neutral-300">
                      {area.questions.map((q) => <li key={q.id} value={q.id}>{q.text}</li>)}
                    </ul>
                  </div>
                ))}
                {fw.attribution ? <p className="text-[10px] text-neutral-400">{fw.attribution}</p> : null}
              </div>
            ) : null}
          </li>
        </ul>
      )}
    </div>
  );
}

/** Compact per-outcome counts for a list row (framework side) — kept visually distinct from coverage %. */
function OutcomeTally({ findings }: { findings: PcFinding[] }) {
  const m = new Map<string, number>();
  for (const f of findings ?? []) m.set(f.outcome, (m.get(f.outcome) ?? 0) + 1);
  if (!m.size) return null;
  return (
    <span className="flex max-w-[160px] flex-wrap items-center justify-end gap-1 sm:max-w-[240px]" title="Across all three dimensions (Template + Framework + Vision)">
      <span className="mr-0.5 text-[9px] uppercase tracking-wide text-neutral-400">all</span>
      {[...m.entries()].map(([o, n]) => (
        <span key={o} className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${outcomeStyle(o)}`}>{n} {o}</span>
      ))}
    </span>
  );
}

/** Two stacked scores for a list row — Coverage above, Framework below, numbers right-aligned. */
function ScorePair({ coverage, framework, vision }: { coverage: number; framework: number | null; vision?: number | null }) {
  const t = useT();
  return (
    <span className="grid shrink-0 grid-cols-[2.4rem_auto] gap-x-1.5 leading-tight tabular-nums">
      <span className={`text-right font-semibold ${scoreColor(coverage)}`}>{coverage}%</span>
      <span className="self-center text-[9px] uppercase tracking-wide text-neutral-400">{t('Coverage')}</span>
      {framework !== null ? (
        <>
          <span className={`text-right font-semibold ${scoreColor(framework)}`}>{framework}%</span>
          <span className="self-center text-[9px] uppercase tracking-wide text-neutral-400">{t('Framework')}</span>
        </>
      ) : null}
      {vision !== null && vision !== undefined ? (
        <>
          <span className={`text-right font-semibold ${scoreColor(vision)}`}>{vision}%</span>
          <span className="self-center text-[9px] uppercase tracking-wide text-neutral-400">{t('Cardano Vision 2030')}</span>
        </>
      ) : null}
    </span>
  );
}

/** Public list of scored Treasury Withdrawals (latest score per action). Unscored actions aren't shown. */
function ScoredList({ results, actions, templates, framework }: { results: PcResult[] | null; actions: PcGovAction[] | null; templates: PcTemplate[]; framework: PcReviewFramework | null }) {
  const t = useT();
  const [open, setOpen] = useState<string | null>(null);
  const latest: PcResult[] = [];
  const seen = new Set<string>();
  // Defensive: only Treasury Withdrawals (older rows carry their type; skip anything else).
  for (const r of results ?? []) {
    if (r.govActionType && r.govActionType !== 'TreasuryWithdrawals') continue;
    if (!seen.has(r.govActionId)) { seen.add(r.govActionId); latest.push(r); }
  }
  // Order by the proposal's on-chain SUBMISSION date (newest first) once the gov-action list is in;
  // until then fall back to scoring date (results come createdAt-desc, stable sort keeps that), so the
  // scores — which are all in the DB — render immediately instead of blocking on the slow Koios fetch.
  const actionById = new Map((actions ?? []).map((a) => [a.proposalId, a]));
  // Submission time, most reliable first: the live gov action's blockTime, else the submission time
  // snapshotted on the score at scoring time, else (oldest scores) the scored time as a last resort.
  const subTime = (r: PcResult) => {
    const bt = actionById.get(r.govActionId)?.blockTime;
    if (bt) return bt * 1000;
    if (r.submittedAt) return Date.parse(r.submittedAt);
    return Date.parse(r.createdAt);
  };
  latest.sort((a, b) => subTime(b) - subTime(a));
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">{t('Scored Treasury Withdrawals')}</h3>
      {results === null ? (
        <p className="text-sm text-neutral-500">{t('Loading…')}</p>
      ) : latest.length === 0 ? (
        <p className="text-sm text-neutral-500">{t('No scores yet.')}</p>
      ) : (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {latest.map((r) => {
            const action = actionById.get(r.govActionId);
            const fw = frameworkScore(r.questions);
            const tf = r.templateFindings ?? [];
            const bigTier: 'middle' | 'large' | null = tf.some((f) => f.tier === 'large') ? 'large' : tf.some((f) => f.tier === 'middle') ? 'middle' : null;
            const amt = r.amountAda != null ? Number(r.amountAda) : (action?.withdrawalAda ?? null);
            return (
            <li key={r.id} className="p-3 text-sm">
              <button onClick={() => setOpen(open === r.id ? null : r.id)} className="flex w-full items-center gap-3 text-left">
                <ScoreIcon className="h-4 w-4 shrink-0 text-neutral-400" />
                <ScorePair coverage={r.scorePct} framework={fw} vision={r.visionPct ?? frameworkScore(r.visionFindings ?? [])} />
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium">{r.govActionTitle || shortId(r.govActionId)}</span>
                    {action ? <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium capitalize ${statusStyle(action.status)}`}>{t(action.status)}</span> : null}
                    {bigTier ? <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${TIER_CHIP[bigTier]}`}>{bigTier}</span> : null}
                  </span>
                  {amt != null ? <span className="mt-0.5 block text-sm font-semibold tabular-nums text-neutral-700 dark:text-neutral-200">{amt.toLocaleString()} ₳ <span className="text-[11px] font-normal text-neutral-400">{t('requested')}</span></span> : null}
                  <span className="mt-0.5 block text-[11px] text-neutral-400">
                    {t('submitted')} {action ? fmtTime(action.blockTime) : r.submittedAt ? fmtDate(r.submittedAt) : fmtDate(r.createdAt)} · {t('scored')} {fmtDate(r.createdAt)}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <OutcomeTally findings={[...(r.templateFindings ?? []), ...r.questions, ...(r.visionFindings ?? [])]} />
                  <span className="text-sm text-neutral-500 dark:text-neutral-400">{open === r.id ? '▲' : '▼'}</span>
                </span>
              </button>
              {open === r.id ? (
                <div className="mt-2 space-y-2">
                  <div className="flex justify-end">
                    <CopyScoreLink resultId={r.id} />
                  </div>
                  <ResultCard r={r} framework={framework} additionalFor={r.govActionId} />
                  <ProposalDetail proposalId={r.govActionId} />
                </div>
              ) : null}
            </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ── the loaded template (public, read-only) ─────────────────────────────────────
function TemplatePicker({ templates, selectedId, onSelect }: { templates: PcTemplate[] | null; selectedId?: string | null; onSelect?: (id: string) => void }) {
  const t = useT();
  const [detail, setDetail] = useState<PcTemplateDetail | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const view = async (id: string) => {
    if (openId === id) { setOpenId(null); setDetail(null); return; }
    setOpenId(id); setDetail(null);
    try { setDetail(await api.template(id)); } catch { /* ignore */ }
  };
  const download = async (id: string) => {
    try {
      const o = await api.original(id);
      const a = document.createElement('a'); a.href = o.dataUrl; a.download = o.fileName || 'template'; a.click();
    } catch { /* ignore */ }
  };

  return (
    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800">
      <div className="border-b border-neutral-200 px-3 py-2 dark:border-neutral-800">
        <span className="font-semibold">{t('Template')}</span> <span className="text-xs font-normal text-neutral-400">{t('(requirements for a good governance action)')}</span>
      </div>
      {templates === null ? (
        <p className="p-3 text-sm text-neutral-500">{t('Loading…')}</p>
      ) : templates.length === 0 ? (
        <p className="p-3 text-sm text-neutral-500">{t('No template loaded yet — the board adds one in Configuration.')}</p>
      ) : (
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {templates.map((tpl) => (
            <li key={tpl.id} className={`p-3 text-sm ${selectedId === tpl.id ? 'bg-emerald-50/50 dark:bg-emerald-950/20' : ''}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-medium">{tpl.title}</span>
                  <span className="ml-2 text-xs text-neutral-400">{sourceLabel(t, tpl)} · {fmtDate(tpl.createdAt)}</span>
                </div>
                <div className="flex shrink-0 gap-2">
                  {onSelect && templates.length > 1 ? (
                    <button onClick={() => onSelect(tpl.id)}
                      className={`rounded-md border px-2 py-0.5 text-xs ${selectedId === tpl.id ? 'border-emerald-500 text-emerald-700 dark:text-emerald-300' : 'border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'}`}>
                      {selectedId === tpl.id ? t('selected') : t('use')}
                    </button>
                  ) : null}
                  {tpl.source === 'LINK' && tpl.sourceUrl && /^https?:\/\//i.test(tpl.sourceUrl) ? (
                    <a href={tpl.sourceUrl} target="_blank" rel="noreferrer" className="rounded-md border border-neutral-300 px-2 py-0.5 text-xs text-emerald-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-emerald-400 dark:hover:bg-neutral-800">{t('source')}</a>
                  ) : null}
                  <CopyButton getText={async () => (await api.template(tpl.id)).extractedText} />
                  <button onClick={() => view(tpl.id)} className="rounded-md border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">
                    {openId === tpl.id ? t('hide') : t('view')}
                  </button>
                </div>
              </div>
              {openId === tpl.id ? (
                <div className="mt-2 rounded-md border border-neutral-200 bg-neutral-50 p-2 dark:border-neutral-800 dark:bg-neutral-900">
                  {detail === null ? <p className="text-xs text-neutral-500">{t('Loading…')}</p> : (
                    <>
                      {detail.hasOriginal ? (
                        <button onClick={() => download(tpl.id)} className="mb-1 text-xs text-emerald-700 underline dark:text-emerald-400">{t('download original')} ↓</button>
                      ) : tpl.sourceUrl && tpl.source === 'LINK' ? (
                        <a href={tpl.sourceUrl} target="_blank" rel="noreferrer" className="mb-1 block text-xs text-emerald-700 underline dark:text-emerald-400">{t('open source link')} ↗</a>
                      ) : null}
                      {(detail.mimeType ?? '').includes('markdown') ? (
                        <div className="max-h-96 overflow-auto"><Markdown className="text-sm text-neutral-700 dark:text-neutral-200">{detail.extractedText}</Markdown></div>
                      ) : (
                        <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs text-neutral-700 dark:text-neutral-300">{detail.extractedText}</pre>
                      )}
                    </>
                  )}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <TierSummary />
    </div>
  );
}

/** Read-only reflection of the ask-size tiers under the template view (board context; silent otherwise). */
function TierSummary() {
  const t = useT();
  const [cfg, setCfg] = useState<PcTierConfig | null>(null);
  const [open, setOpen] = useState(false); // collapsed by default, like the base template view
  useEffect(() => { api.templateTiers().then(setCfg).catch(() => setCfg(null)); }, []);
  if (!cfg || !cfg.enabled) return null;
  const fmt = (n: number) => n.toLocaleString('en-US');
  const block = (tier: 'middle' | 'large', qs: string[], aboveAda: number) => (
    <div className={`space-y-1 rounded-md p-2 ${TIER_BG[tier]}`}>
      <p className="text-[11px] font-semibold"><span className={`rounded px-1 ${TIER_CHIP[tier]}`}>{tier === 'middle' ? cfg.names.middle : cfg.names.large}</span> <span className="font-normal text-neutral-500">· {t('applied to asks above')} {fmt(aboveAda)} ₳</span></p>
      {qs.length ? <ul className="list-decimal space-y-0.5 pl-5 text-xs text-neutral-700 dark:text-neutral-300">{qs.map((q, i) => <li key={i}>{q}</li>)}</ul> : <p className="text-xs text-neutral-400">{t('(none configured)')}</p>}
    </div>
  );
  return (
    <div className="border-t border-neutral-200 dark:border-neutral-800">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left">
        <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">{t('Extra requirements by ask size')} <span className="font-normal text-neutral-400">· {cfg.names.small} ≤ {fmt(cfg.smallMax)} ₳ · {cfg.names.middle} ≤ {fmt(cfg.middleMax)} ₳ · {cfg.names.large} &gt; {fmt(cfg.middleMax)} ₳</span></span>
        <span className="shrink-0 text-sm text-neutral-500 dark:text-neutral-400">{open ? '▼' : '▶'}</span>
      </button>
      {open ? (
        <div className="space-y-2 px-3 pb-3">
          {block('middle', cfg.middleQuestions, cfg.smallMax)}
          {block('large', cfg.largeQuestions, cfg.middleMax)}
          <p className="text-[10px] text-neutral-400">{t('Cumulative: a Large ask is scored on Base + Middle + Large requirements.')}</p>
        </div>
      ) : null}
    </div>
  );
}

function GovActionDetail({ detail }: { detail: PcGovActionDetail }) {
  const t = useT();
  const { meta } = detail;
  if (!meta.available) return <p className="text-sm text-amber-600">{t('The metadata anchor for this action could not be loaded (it may be offline).')}</p>;
  return (
    <div className="space-y-2 text-sm">
      {meta.title ? <div className="font-medium">{meta.title}</div> : null}
      {meta.abstract ? <Field label={t('Abstract')} value={meta.abstract} /> : null}
      {meta.motivation ? <Field label={t('Motivation')} value={meta.motivation} /> : null}
      {meta.rationale ? <Field label={t('Rationale')} value={meta.rationale} /> : null}
      {meta.references?.length ? (
        <div className="text-xs">
          <span className="font-medium text-neutral-500">{t('References')}:</span>
          <ul className="ml-3 list-disc">
            {meta.references.map((r, i) => (
              <li key={i}>{r.uri ? <a href={r.uri} target="_blank" rel="noreferrer" className="text-emerald-700 underline dark:text-emerald-400">{r.label || r.uri}</a> : r.label}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-xs">
      <span className="mb-0.5 block font-medium uppercase tracking-wide text-neutral-400">{label}</span>
      <Markdown className="text-sm text-neutral-700 dark:text-neutral-300">{value}</Markdown>
    </div>
  );
}

/** Collapsible, lazy-loaded original proposal (CIP-108 metadata, markdown-formatted). Collapsed by
 *  default — the score is the point; the proposal is available but out of the way. */
function ProposalDetail({ proposalId }: { proposalId: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<PcGovActionDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !detail && !loading) {
      setLoading(true);
      api.govAction(proposalId).then(setDetail).catch(() => setDetail(null)).finally(() => setLoading(false));
    }
  };
  return (
    <div className="rounded-md border border-neutral-200 dark:border-neutral-800">
      <button onClick={toggle} className="flex w-full items-center justify-between px-3 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300">
        <span>{t('Proposal')}</span>
        <span className="text-neutral-400">{open ? '▲' : '▼'}</span>
      </button>
      {open ? (
        <div className="max-h-96 overflow-auto border-t border-neutral-200 p-3 dark:border-neutral-800">
          {loading ? <p className="text-xs text-neutral-500">{t('Loading…')}</p> : detail ? <GovActionDetail detail={detail} /> : <p className="text-xs text-neutral-500">{t('Could not load the proposal.')}</p>}
        </div>
      ) : null}
    </div>
  );
}

/** Per-area score 0–100 from findings: Supported=1, with condition=0.5, else 0, over applicable (excl. Not applicable). First-seen order. */
function areaScores(findings: PcFinding[]): { area: string; score: number; n: number }[] {
  const order: string[] = [];
  const agg = new Map<string, { w: number; n: number }>();
  for (const f of findings) {
    if (f.role === 'verification') continue; // trust layer is not a scored axis
    const l = (f.outcome || '').toLowerCase();
    if (l.includes('not applicable') || l.includes('n/a')) continue;
    if (!agg.has(f.area)) { agg.set(f.area, { w: 0, n: 0 }); order.push(f.area); }
    const a = agg.get(f.area)!;
    a.n += 1;
    a.w += l.includes('condition') ? 0.5 : l.includes('unsupported') || l.includes('unanswered') ? 0 : l.includes('supported') ? 1 : 0;
  }
  return order.map((area) => { const a = agg.get(area)!; return { area, score: a.n ? Math.round((a.w / a.n) * 100) : 0, n: a.n }; });
}

function radarHex(s: number) { return s >= 80 ? '#059669' : s >= 50 ? '#d97706' : '#e11d48'; }

/** Overall framework score 0–100 = mean of the three Triangle Forces (Desirability/Feasibility/Viability)
 *  area scores. The verification layer (Verifiability/Reinforcement) is excluded by areaScores. Null if none. */
export function frameworkScore(findings: PcFinding[]): number | null {
  const a = areaScores(findings);
  if (!a.length) return null;
  return Math.round(a.reduce((s, x) => s + x.score, 0) / a.length);
}

/** Evidence rate: of the answers where evidence was expected (evidenceCited yes|no), how many cite a source. */
function evidenceRate(findings: PcFinding[]): { pct: number; cited: number; asked: number } | null {
  let cited = 0, asked = 0;
  for (const f of findings) {
    const e = (f.evidenceCited || '').toLowerCase();
    if (e === 'yes') { cited += 1; asked += 1; }
    else if (e === 'no') { asked += 1; }
  }
  if (!asked) return null;
  return { pct: Math.round((cited / asked) * 100), cited, asked };
}

/** Split a long radar-axis label into short lines so side labels never clip the SVG viewBox. */
function wrapLabel(s: string, max = 14): string[] {
  const words = s.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= max) cur += ' ' + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [s];
}

/** Inline SVG radar of the Triangle Forces areas — a visual profile of where a proposal is strong vs weak. */
function FrameworkRadar({ data }: { data: { area: string; score: number }[] }) {
  const N = data.length;
  if (N < 3) return null;
  const cx = 150, cy = 112, R = 72;
  const ang = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / N;
  const clamp = (s: number) => Math.max(0, Math.min(100, s));
  const pt = (i: number, r: number) => `${(cx + r * Math.cos(ang(i))).toFixed(1)},${(cy + r * Math.sin(ang(i))).toFixed(1)}`;
  const ring = (f: number) => data.map((_, i) => pt(i, R * f)).join(' ');
  const poly = data.map((d, i) => pt(i, (R * clamp(d.score)) / 100)).join(' ');
  return (
    <svg viewBox="-40 -6 380 260" className="mx-auto w-full max-w-[360px]" role="img" aria-label="Triangle Forces radar">
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <polygon key={f} points={ring(f)} fill="none" stroke="currentColor" strokeWidth="0.5" className="text-neutral-300 dark:text-neutral-700" />
      ))}
      {data.map((_, i) => (
        <line key={i} x1={cx} y1={cy} x2={cx + R * Math.cos(ang(i))} y2={cy + R * Math.sin(ang(i))} stroke="currentColor" strokeWidth="0.5" className="text-neutral-300 dark:text-neutral-700" />
      ))}
      <polygon points={poly} fill="rgb(16 185 129 / 0.18)" stroke="rgb(16 185 129)" strokeWidth="1.5" />
      {data.map((d, i) => {
        const a = ang(i);
        const lx = cx + (R + 13) * Math.cos(a);
        const ly = cy + (R + 13) * Math.sin(a);
        const anchor = Math.abs(Math.cos(a)) < 0.3 ? 'middle' : Math.cos(a) > 0 ? 'start' : 'end';
        const dx = (R * clamp(d.score)) / 100;
        const lines = wrapLabel(d.area); // split long area names so the label never runs past the viewBox edge
        const lh = 10.5;
        const up = Math.sin(a) < -0.3;   // top vertex → stack the label upward, away from the chart
        const down = Math.sin(a) > 0.3;  // bottom vertex → stack downward
        const rows = lines.length + 1;   // name lines + the % line
        const y0 = up ? ly - 4 - (rows - 1) * lh : down ? ly + 10 : ly - ((rows - 1) * lh) / 2;
        return (
          <g key={i}>
            <circle cx={cx + dx * Math.cos(a)} cy={cy + dx * Math.sin(a)} r="3" fill={radarHex(d.score)} />
            {lines.map((ln, j) => (
              <text key={j} x={lx} y={y0 + j * lh} textAnchor={anchor} dominantBaseline="middle" fontSize="9.5" className="fill-neutral-500 dark:fill-neutral-400">{ln}</text>
            ))}
            <text x={lx} y={y0 + lines.length * lh} textAnchor={anchor} dominantBaseline="middle" fontSize="10" fontWeight="700" fill={radarHex(d.score)}>{d.score}%</text>
          </g>
        );
      })}
    </svg>
  );
}

// Jürgen Proschinger's Triangle Forces palette — three forces, three colours, legible in light + dark.
const FORCE_COLORS = ['#d1344b', '#4256c4', '#3c9a46']; // top, bottom-left, bottom-right

/** Per-force verification (trust-layer) summary: how many of the force's trust checks fully passed. */
function verSummary(verFindings: PcFinding[], forceTitle: string): { ok: number; total: number; status: 'verified' | 'gap' | 'none' } {
  let ok = 0, total = 0;
  for (const f of verFindings) {
    if ((f.verifies || '') !== forceTitle) continue;
    const l = (f.outcome || '').toLowerCase();
    if (l.includes('not applicable') || l.includes('n/a')) continue;
    total += 1;
    if (l.includes('supported') && !l.includes('condition') && !l.includes('unsupported')) ok += 1;
  }
  return { ok, total, status: total === 0 ? 'none' : ok === total ? 'verified' : 'gap' };
}

/** A force's trust-layer result, as a small header chip. */
function VerificationChip({ sum }: { sum: { ok: number; total: number; status: 'verified' | 'gap' | 'none' } }) {
  const t = useT();
  if (sum.status === 'none') return null;
  return sum.status === 'verified'
    ? <span className="rounded bg-emerald-500/10 px-1.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">✓ {t('trust checks')} {sum.ok}/{sum.total}</span>
    : <span className="rounded bg-amber-500/10 px-1.5 text-[10px] font-medium text-amber-700 dark:text-amber-500">⚠ {t('trust checks')} {sum.ok}/{sum.total}</span>;
}

/** The trust-layer findings attached to one force (or, with `heading`, any unattached ones). The box is
 *  tinted by the same pass/gap status as the force's trust chip, so the two read as one. */
function VerificationList({ items, numbered, heading }: { items: PcFinding[]; numbered?: boolean; heading?: boolean }) {
  const t = useT();
  if (!items.length) return null;
  let ok = 0, total = 0;
  for (const f of items) {
    const l = (f.outcome || '').toLowerCase();
    if (l.includes('not applicable') || l.includes('n/a')) continue;
    total += 1;
    if (l.includes('supported') && !l.includes('condition') && !l.includes('unsupported')) ok += 1;
  }
  const tone = total === 0 ? 'none' : ok === total ? 'verified' : 'gap';
  const box = tone === 'verified'
    ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/25'
    : tone === 'gap'
    ? 'border-amber-200 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/25'
    : 'border-neutral-200 bg-neutral-50/60 dark:border-neutral-800 dark:bg-neutral-900/40';
  const labelCls = tone === 'verified' ? 'text-emerald-700 dark:text-emerald-400' : tone === 'gap' ? 'text-amber-700 dark:text-amber-500' : 'text-neutral-400';
  return (
    <div className={`border-t border-dashed px-2 py-1.5 ${box}`}>
      <p className={`mb-1 text-[10px] font-semibold uppercase tracking-wide ${labelCls}`}>{heading ? t('Verification layer') : `${t('Trust check (not scored)')} · ${ok}/${total} ${t('passed')}`}</p>
      {!heading ? <p className="mb-1.5 text-[10px] italic leading-snug text-neutral-500 dark:text-neutral-400">{t('Verifies whether this force can be independently checked — not counted in the score.')}</p> : null}
      <ul className="space-y-1.5">
        {items.map((f, i) => {
          const o = (f.outcome || '').toLowerCase();
          const na = o.includes('not applicable') || o.includes('n/a');
          const pass = o.includes('supported') && !o.includes('condition') && !o.includes('unsupported');
          const glyph = na ? '○' : pass ? '✓' : '⚠';
          const glyphCls = na ? 'text-neutral-400' : pass ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-500';
          return (
            <li key={f.id} className="space-y-0.5 text-[11px]">
              <div className="flex items-start justify-between gap-2">
                <span className="text-neutral-600 dark:text-neutral-300"><span className={`font-semibold ${glyphCls}`}>{glyph}</span> {numbered ? `${i + 1}. ` : ''}{f.question}</span>
                <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${outcomeStyle(f.outcome)}`}>{f.outcome}</span>
              </div>
              {f.reason ? <p className="text-neutral-500"><span className="text-neutral-400">{t('Reason')}: </span>{f.reason}</p> : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The Triangle Forces chart: the three scored forces as a tri-colour triangle (after Jürgen Proschinger's
 *  framework), wrapped by a "trust layer" ring whose arc beside each force shows the verification result —
 *  verifiable reflexivity as a protective layer AROUND the triangle, not a fourth axis. */
function TriangleForcesChart({ forces, verFindings }: { forces: { area: string; score: number }[]; verFindings: PcFinding[] }) {
  const t = useT();
  if (forces.length !== 3) return <FrameworkRadar data={forces} />; // not the 3-force shape → generic radar
  const cx = 150, cy = 140, R = 78, ringR = 94;
  const ANG = [-90, 150, 30]; // top, bottom-left, bottom-right (deg)
  const rad = (d: number) => (d * Math.PI) / 180;
  const clamp = (s: number) => Math.max(0, Math.min(100, s));
  const pt = (i: number, r: number) => `${(cx + r * Math.cos(rad(ANG[i]))).toFixed(1)},${(cy + r * Math.sin(rad(ANG[i]))).toFixed(1)}`;
  const ring = (f: number) => [0, 1, 2].map((i) => pt(i, R * f)).join(' ');
  const scorePoly = forces.map((d, i) => pt(i, (R * clamp(d.score)) / 100)).join(' ');
  const arc = (i: number, color: string, dashed: boolean) => {
    const span = 86, a0 = rad(ANG[i] - span / 2), a1 = rad(ANG[i] + span / 2);
    const x0 = cx + ringR * Math.cos(a0), y0 = cy + ringR * Math.sin(a0);
    const x1 = cx + ringR * Math.cos(a1), y1 = cy + ringR * Math.sin(a1);
    return <path d={`M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${ringR} ${ringR} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`} fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeDasharray={dashed ? '2 7' : undefined} />;
  };
  return (
    <svg viewBox="0 0 300 290" className="mx-auto w-full max-w-[380px]" role="img" aria-label="Triangle Forces chart with trust layer">
      {[0.33, 0.66, 1].map((f) => (
        <polygon key={f} points={ring(f)} fill="none" stroke="currentColor" strokeWidth="0.5" className="text-neutral-300 dark:text-neutral-700" />
      ))}
      {forces.map((d, i) => {
        const s = verSummary(verFindings, d.area);
        if (s.status === 'none') return null; // no trust layer for this force → draw nothing (no grey arc)
        return <g key={`arc${i}`}>{arc(i, s.status === 'verified' ? '#059669' : '#d97706', s.status === 'gap')}</g>;
      })}
      {forces.map((_, i) => (
        <line key={`sp${i}`} x1={cx} y1={cy} x2={cx + R * Math.cos(rad(ANG[i]))} y2={cy + R * Math.sin(rad(ANG[i]))} stroke={FORCE_COLORS[i]} strokeWidth="0.8" opacity="0.5" />
      ))}
      <polygon points={scorePoly} fill="rgb(16 185 129 / 0.14)" stroke="rgb(16 185 129)" strokeWidth="1.5" />
      {forces.map((d, i) => {
        const a = rad(ANG[i]);
        const dx = (R * clamp(d.score)) / 100;
        const lx = cx + (ringR + 16) * Math.cos(a), ly = cy + (ringR + 16) * Math.sin(a);
        const anchor = Math.abs(Math.cos(a)) < 0.3 ? 'middle' : Math.cos(a) > 0 ? 'start' : 'end';
        const s = verSummary(verFindings, d.area);
        // Top vertex: stack the labels UPWARD (away from the ring) so the trust line never collides with the arc.
        const up = Math.sin(a) < -0.3;
        const nameY = up ? ly - 18 : ly - 4;
        const pctY = up ? ly - 7 : ly + 7;
        const verY = up ? ly + 4 : ly + 18;
        return (
          <g key={`v${i}`}>
            <circle cx={cx + dx * Math.cos(a)} cy={cy + dx * Math.sin(a)} r="4" fill={FORCE_COLORS[i]} />
            <text x={lx} y={nameY} textAnchor={anchor} dominantBaseline="middle" fontSize="10" fontWeight="700" fill={FORCE_COLORS[i]}>{d.area}</text>
            <text x={lx} y={pctY} textAnchor={anchor} dominantBaseline="middle" fontSize="10.5" fontWeight="700" className="fill-neutral-600 dark:fill-neutral-300">{d.score}%</text>
            {s.status !== 'none' ? (
              <text x={lx} y={verY} textAnchor={anchor} dominantBaseline="middle" fontSize="8" fill={s.status === 'verified' ? '#059669' : '#d97706'}>
                {`${s.status === 'verified' ? '✓' : '⚠'} ${s.ok}/${s.total} ${t('passed')}`}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

// Group findings by area (first-seen order) + outcome tally — shared by the detail sections.
function groupByArea(findings: PcFinding[]): { area: string; items: PcFinding[] }[] {
  const areas: { area: string; items: PcFinding[] }[] = [];
  for (const f of findings) {
    let g = areas.find((a) => a.area === f.area);
    if (!g) { g = { area: f.area, items: [] }; areas.push(g); }
    g.items.push(f);
  }
  return areas;
}
function tallyOutcomes(items: PcFinding[]): [string, number][] {
  const m = new Map<string, number>();
  for (const f of items) m.set(f.outcome, (m.get(f.outcome) ?? 0) + 1);
  return [...m.entries()];
}

/** The findings detail for one scoring dimension: tally, evidence rate, optional radar, per-area list. */
/** Normalise a finding's evidence to a clean list of items carrying each quote's origin. Handles the
 *  legacy shapes (a single string, or an array of strings = proposal quotes) and the new
 *  {quote, from, url} items, so stored results from before source attribution still render. */
function toQuotes(v?: string | (string | PcEvidenceItem)[]): PcEvidenceItem[] {
  const raw = Array.isArray(v) ? v : v ? [v] : [];
  const clean = (s: string) => s.trim().replace(/^["“”''\s]+/, '').replace(/["“”''\s]+$/, '').trim();
  const seen = new Set<string>();
  const out: PcEvidenceItem[] = [];
  for (const item of raw) {
    const isObj = !!item && typeof item === 'object';
    const quote = clean(String((isObj ? (item as PcEvidenceItem).quote : item) || ''));
    if (!quote || seen.has(quote.toLowerCase())) continue;
    seen.add(quote.toLowerCase());
    const from = isObj && (item as PcEvidenceItem).from === 'external' ? 'external' : 'proposal';
    out.push({ quote, from, url: isObj ? (item as PcEvidenceItem).url : undefined });
  }
  return out;
}

/** Per-quote origin marker: a document glyph (from the proposal) or a link glyph that opens the external
 *  source (tooltip = the source URL), so a reader can tell where each piece of evidence came from. */
function EvidenceSourceIcon({ item }: { item: PcEvidenceItem }) {
  const t = useT();
  if (item.from === 'external') {
    const href = item.url ? safeHref(item.url) : undefined;
    const label = `${t('From a linked source')}${item.url ? ` — ${item.url}` : ''}`;
    const icon = (
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.5 1.5" />
        <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.5-1.5" />
      </svg>
    );
    return href ? (
      <a href={href} target="_blank" rel="noopener noreferrer" title={label} aria-label={label} className="mt-0.5 shrink-0 text-sky-600 hover:text-sky-700 dark:text-sky-400">{icon}</a>
    ) : (
      <span title={label} aria-label={label} className="mt-0.5 shrink-0 text-sky-600 dark:text-sky-400">{icon}</span>
    );
  }
  const label = t('From the proposal text');
  return (
    <span title={label} aria-label={label} className="mt-0.5 shrink-0 text-neutral-400">
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6M8 13h8M8 17h8M8 9h2" />
      </svg>
    </span>
  );
}

/** One evidence quote line: origin icon + the quoted passage. */
function EvidenceQuote({ item }: { item: PcEvidenceItem }) {
  return (
    <span className="flex items-start gap-1">
      <EvidenceSourceIcon item={item} />
      <span className="italic text-neutral-500">“{item.quote}”</span>
    </span>
  );
}

/** Tiny per-item marker: did the proposal point to a source for this answer? */
function EvidenceLabel({ cited }: { cited?: string }) {
  const t = useT();
  const c = (cited || '').toLowerCase();
  if (c === 'yes') return <span className="shrink-0 rounded px-1 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">{t('cites a source')}</span>;
  if (c === 'no') return <span className="shrink-0 rounded px-1 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-500">{t('no source cited')}</span>;
  return null;
}

/** The quoted passages for a finding. One quote → shown in full, no toggle. Several → the first is
 *  shown and a chevron reveals ALL of them, so the toggle always adds content (never a dead click). */
function EvidenceBlock({ quotes }: { quotes: PcEvidenceItem[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!quotes.length) return null;
  if (quotes.length === 1) {
    return (
      <div className="rounded bg-neutral-50 p-1 dark:bg-neutral-900">
        <EvidenceQuote item={quotes[0]} />
      </div>
    );
  }
  return (
    <div className="rounded bg-neutral-50 dark:bg-neutral-900">
      {open ? (
        <ul className="space-y-1 p-1">
          {quotes.map((q, i) => <li key={i}><EvidenceQuote item={q} /></li>)}
        </ul>
      ) : (
        <div className="p-1"><EvidenceQuote item={quotes[0]} /></div>
      )}
      <button onClick={() => setOpen((o) => !o)} className="px-1 pb-1 text-[10px] font-medium text-sky-600 hover:underline dark:text-sky-400">
        {open ? `▲ ${t('Show less')}` : `▼ ${t('Show all evidence')} (${quotes.length})`}
      </button>
    </div>
  );
}

function FindingsBody({ findings, radar, trustLayer, attribution, numbered = true }: { findings: PcFinding[]; radar?: boolean; trustLayer?: boolean; attribution?: string; numbered?: boolean }) {
  const t = useT();
  const forceFindings = findings.filter((f) => f.role !== 'verification');
  const verFindings = findings.filter((f) => f.role === 'verification');
  const areas = groupByArea(forceFindings);
  const forceTitles = new Set(areas.map((a) => a.area));
  const orphanVer = verFindings.filter((f) => !forceTitles.has(f.verifies || ''));
  const er = evidenceRate(forceFindings); // scored forces only — trust-layer citation status stays in the trust box
  if (!findings.length) return <p className="text-xs text-neutral-400">{t('No detail available — re-score this proposal to generate it.')}</p>;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {tallyOutcomes(forceFindings).map(([o, n]) => (
          <span key={o} className={`rounded px-1.5 py-0.5 text-[10px] ${outcomeStyle(o)}`}>{n} {o}</span>
        ))}
      </div>
      {er ? (
        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
          <span className={`font-semibold ${scoreColor(er.pct)}`}>{er.pct}%</span> {t('evidence cited')} — {t('the proposal points to a source for')} {er.cited} {t('of')} {er.asked} {t('answers where evidence was expected')}.
        </p>
      ) : null}
      {radar && areas.length >= 3 ? (
        <div className="rounded-md border border-neutral-200 p-2 dark:border-neutral-800">
          {trustLayer && verFindings.length ? (
            <>
              <TriangleForcesChart forces={areaScores(forceFindings)} verFindings={verFindings} />
              <div className="mt-1 space-y-1 text-[10px] text-neutral-500 dark:text-neutral-400">
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5">
                  <span className="inline-flex items-center gap-1"><svg width="18" height="6" aria-hidden="true"><line x1="1" y1="3" x2="17" y2="3" stroke="#059669" strokeWidth="3" strokeLinecap="round" /></svg>{t('all trust checks passed')}</span>
                  <span className="inline-flex items-center gap-1"><svg width="18" height="6" aria-hidden="true"><line x1="1" y1="3" x2="17" y2="3" stroke="#d97706" strokeWidth="3" strokeLinecap="round" strokeDasharray="2 3" /></svg>{t('some checks unmet (verification gap)')}</span>
                </div>
                <p className="text-center">{t('Each force carries a short trust layer of 3 verification questions — e.g. Feasibility’s ask whether its claims can be independently proven and audited. “2/3” means 2 of those 3 were answered with full evidence; the rest have a gap. These checks gauge how verifiable the force is — they are assessed but never change the % score. The exact questions and verdicts are in the “Trust check (not scored)” box under each force below.')}</p>
              </div>
            </>
          ) : (
            <>
              <FrameworkRadar data={areaScores(forceFindings)} />
              <p className="mt-1 text-center text-[10px] text-neutral-400">{t('Per-area profile: Supported = 1, Supported with condition = ½, other = 0 (excluding Not applicable). Shows where the proposal is strong or thin.')}</p>
            </>
          )}
        </div>
      ) : null}
      {areas.map((g) => (
        <div key={g.area} className="rounded-md border border-neutral-200 dark:border-neutral-800">
          <div className="flex flex-wrap items-center gap-1.5 border-b border-neutral-200 bg-neutral-50 px-2 py-1 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="text-xs font-semibold">{g.area}</span>
            {tallyOutcomes(g.items).map(([o, n]) => (
              <span key={o} className={`rounded px-1 text-[10px] ${outcomeStyle(o)}`}>{n} {o}</span>
            ))}
            {trustLayer ? <VerificationChip sum={verSummary(verFindings, g.area)} /> : null}
          </div>
          <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {g.items.map((f) => (
              <li key={f.id} className={`space-y-1 p-2 text-xs ${f.tier === 'middle' || f.tier === 'large' ? TIER_BG[f.tier] : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-neutral-700 dark:text-neutral-200">{numbered ? `${f.id}. ` : ''}{f.question}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {f.tier === 'middle' || f.tier === 'large' ? <span className={`rounded px-1 py-0.5 text-[9px] font-semibold uppercase ${TIER_CHIP[f.tier]}`}>{f.tier}</span> : null}
                    <EvidenceLabel cited={f.evidenceCited} />
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${outcomeStyle(f.outcome)}`}>{f.outcome}</span>
                  </span>
                </div>
                {f.reason ? <p className="text-neutral-600 dark:text-neutral-300"><span className="text-neutral-400">{t('Reason')}: </span>{f.reason}</p> : null}
                {f.risk ? <p className="text-neutral-600 dark:text-neutral-300"><span className="text-neutral-400">{t('Risk')}: </span>{f.risk}</p> : null}
                {f.condition ? <p className="text-sky-700 dark:text-sky-300"><span className="opacity-70">{t('Condition')}: </span>{f.condition}</p> : null}
                {f.templateRefs?.length ? <p className="text-neutral-400">{t('Template refs')}: {f.templateRefs.join(', ')}</p> : null}
                <EvidenceBlock quotes={toQuotes(f.evidence)} />
              </li>
            ))}
          </ul>
          {trustLayer ? <VerificationList items={verFindings.filter((f) => (f.verifies || '') === g.area)} numbered={numbered} /> : null}
        </div>
      ))}
      {trustLayer && orphanVer.length ? (
        <div className="rounded-md border border-dashed border-neutral-300 dark:border-neutral-700">
          <VerificationList items={orphanVer} numbered={numbered} heading />
        </div>
      ) : null}
      {attribution ? <p className="text-[10px] text-neutral-400">{attribution}</p> : null}
    </div>
  );
}

/** One collapsible scoring-dimension section — header shows its name + %. */
function DimSection({ title, pct, caption, defaultOpen, children }: { title: string; pct: number | null; caption?: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(!!defaultOpen);
  return (
    <div className="rounded-md border border-neutral-200 dark:border-neutral-800">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left">
        <span className="flex items-center gap-2">
          <span className="text-sm text-neutral-500 dark:text-neutral-400">{open ? '▼' : '▶'}</span>
          <span className="text-sm font-semibold">{title}</span>
        </span>
        {pct !== null ? <span className={`text-lg font-bold tabular-nums ${scoreColor(pct)}`}>{pct}%</span> : null}
      </button>
      {open ? (
        <div className="space-y-2 border-t border-neutral-200 p-3 dark:border-neutral-800">
          {caption ? <p className="text-[11px] text-neutral-400">{caption}</p> : null}
          {children}
        </div>
      ) : null}
    </div>
  );
}

/** Small kind glyph for a source row (document, GitHub repo, or image). */
function SourceKindIcon({ kind }: { kind: PcSource['kind'] }) {
  if (kind === 'image') {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0 text-neutral-500" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" />
      </svg>
    );
  }
  if (kind === 'github') {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" className="mt-0.5 shrink-0 text-neutral-500" aria-hidden="true">
        <path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48l-.01-1.7c-2.78.6-3.37-1.34-3.37-1.34-.46-1.16-1.11-1.47-1.11-1.47-.9-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.56-1.11-4.56-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.6 9.6 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85l-.01 2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2z" />
      </svg>
    );
  }
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0 text-neutral-500" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h8M8 9h2" />
    </svg>
  );
}

/** GitHub repo stats on a source row — developers, commits, effort split, participation. */
function GithubStats({ g }: { g: NonNullable<PcSource['github']> }) {
  const t = useT();
  const head = [
    g.contributors != null ? `${g.contributors} ${t('developers')}` : '',
    g.commits != null ? `${g.commits.toLocaleString()} ${t('commits')}` : '',
    g.language || '',
    g.stars != null ? `★ ${g.stars.toLocaleString()}` : '',
  ].filter(Boolean).join(' · ');
  return (
    <div className="mt-1 space-y-0.5 rounded bg-neutral-50 p-1.5 text-[11px] text-neutral-600 dark:bg-neutral-900 dark:text-neutral-300">
      {head ? <p>{head}</p> : null}
      {g.effort ? <p><span className="text-neutral-400">{t('Developer effort')}: </span>{g.effort}</p> : null}
      {g.participation ? <p><span className="text-neutral-400">{t('Participation')}: </span>{g.participation}</p> : null}
      {g.topContributors && g.topContributors.length ? (
        <p className="pt-0.5">
          <span className="text-neutral-400">{t('Top contributors')}: </span>
          {g.topContributors.slice(0, 6).map((c, i) => (
            <span key={c.login}>
              {i > 0 ? ', ' : ''}
              <a href={`https://github.com/${encodeURIComponent(c.login)}`} target="_blank" rel="noopener noreferrer" className="text-sky-600 hover:underline dark:text-sky-400">{c.login}</a>
              <span className="text-neutral-400"> ({c.commits.toLocaleString()}, {t(c.effort)})</span>
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

/** Replicates the backend's classifyEffort so a developer's effort can be recomputed from their TOTAL
 *  work across several repositories (not just one). Keep the thresholds in sync with framework.ts. */
function effortOf(commits: number, weeks: number): string {
  if (weeks <= 0 || commits <= 0) return 'rarely';
  const perWeek = commits / weeks;
  return perWeek >= 10 ? 'full-time' : perWeek >= 3 ? 'part-time' : perWeek >= 1 ? 'occasionally' : 'rarely';
}

/** Aggregate view across all GitHub repositories a proposal links: how much work was done in total, the
 *  overall full/part-time split by each developer's TOTAL contribution, and which developers appear across
 *  several repos (with their per-repo commits). Shown once below the per-repo rows. */
function GithubAggregate({ sources }: { sources: PcSource[] }) {
  const t = useT();
  const repos = sources.filter((s) => s.kind === 'github' && s.github);
  if (repos.length < 2) return null; // only meaningful once several repos are linked
  const devs = new Map<string, { commits: number; weeks: number; repos: { repo: string; commits: number }[] }>();
  for (const s of repos) {
    const repoName = s.github!.repo || s.url || '';
    for (const c of s.github!.topContributors ?? []) {
      const d = devs.get(c.login) ?? { commits: 0, weeks: 0, repos: [] };
      d.commits += c.commits; d.weeks += c.activeWeeks; d.repos.push({ repo: repoName, commits: c.commits });
      devs.set(c.login, d);
    }
  }
  const totalCommits = repos.reduce((n, s) => n + (s.github!.commits ?? 0), 0);
  const buckets: Record<string, number> = { 'full-time': 0, 'part-time': 0, occasionally: 0, rarely: 0 };
  for (const d of devs.values()) buckets[effortOf(d.commits, d.weeks)] += 1;
  const effortLine = Object.entries(buckets).filter(([, k]) => k > 0).map(([l, k]) => `${k} ${t(l)}`).join(' · ');
  const crossRepo = [...devs.entries()].filter(([, d]) => d.repos.length >= 2).sort((a, b) => b[1].commits - a[1].commits).slice(0, 8);
  const head = [
    `${repos.length} ${t('repositories')}`,
    totalCommits ? `${totalCommits.toLocaleString()} ${t('commits')}` : '',
    devs.size ? `${devs.size} ${t('named developers')}` : '',
  ].filter(Boolean).join(' · ');
  return (
    <div className="mt-2 space-y-1 rounded-md border border-neutral-200 bg-neutral-50 p-2 text-[11px] text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
      <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">{t('Across all repositories')}</p>
      {head ? <p>{head}</p> : null}
      {effortLine ? <p><span className="text-neutral-400">{t('Overall effort (by each developer’s total work)')}: </span>{effortLine}</p> : null}
      {crossRepo.length ? (
        <div>
          <p className="text-neutral-400">{t('Developers contributing to several repositories')}:</p>
          <ul className="mt-0.5 space-y-0.5">
            {crossRepo.map(([login, d]) => (
              <li key={login}>
                <a href={`https://github.com/${encodeURIComponent(login)}`} target="_blank" rel="noopener noreferrer" className="text-sky-600 hover:underline dark:text-sky-400">{login}</a>
                <span className="text-neutral-400"> — {d.repos.length} {t('repos')}, {d.commits.toLocaleString()} {t('commits')} ({t(effortOf(d.commits, d.weeks))})</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** One row in the Sources panel: the proposal itself, or a fetched link with its load status + stats. */
function SourceRow({ s }: { s: PcSource }) {
  const t = useT();
  return (
    <li className="rounded border border-neutral-100 p-1.5 text-xs dark:border-neutral-800">
      <div className="flex items-start justify-between gap-2">
        <span className="flex min-w-0 items-start gap-1.5">
          <SourceKindIcon kind={s.kind} />
          {s.kind === 'proposal' ? (
            <span className="font-medium text-neutral-700 dark:text-neutral-200">{t('Proposal text')}</span>
          ) : s.url ? (
            <a href={safeHref(s.url)} target="_blank" rel="noopener noreferrer" className="truncate text-sky-600 hover:underline dark:text-sky-400" title={s.url}>{s.url}</a>
          ) : (
            <span className="truncate text-neutral-500">{t('link')}</span>
          )}
        </span>
        {s.kind === 'proposal' ? (
          <span className="shrink-0 rounded px-1 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">✓ {t('read')}</span>
        ) : (
          <span className={`shrink-0 rounded px-1 py-0.5 text-[10px] font-medium ${s.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-500'}`}>
            {s.ok ? `✓ ${t('loaded')}` : `✕ ${t('could not load')}`}
          </span>
        )}
      </div>
      {!s.ok && s.note ? <p className="mt-0.5 text-amber-700 dark:text-amber-500">{s.note}</p> : null}
      {s.ok && s.kind !== 'github' && s.chars ? (
        <p className="mt-0.5 text-neutral-400">{s.chars.toLocaleString()} {t('characters read')}{s.note === 'truncated' ? ` · ${t('truncated')}` : ''}</p>
      ) : null}
      {s.github ? <GithubStats g={s.github} /> : null}
    </li>
  );
}

/** "Sources considered": everything the scorer read — the proposal plus each link, whether it loaded,
 *  and for GitHub repos the code/contributor stats. Reassures the reader the links WERE used. */
function SourcesPanel({ sources }: { sources?: PcSource[] | null }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!sources || !sources.length) return null;
  const links = sources.filter((s) => s.kind !== 'proposal');
  const okCount = links.filter((s) => s.ok).length;
  return (
    <div className="rounded-md border border-neutral-200 dark:border-neutral-800">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-neutral-500 dark:text-neutral-400">{open ? '▼' : '▶'}</span>
          <span className="text-sm font-semibold">{t('Sources considered')}</span>
          <span className="text-[11px] text-neutral-400">
            {links.length ? `${okCount}/${links.length} ${t('links loaded')}` : t('proposal text only')}
          </span>
        </span>
      </button>
      {open ? (
        <div className="space-y-1.5 border-t border-neutral-200 p-3 dark:border-neutral-800">
          <p className="text-[11px] text-neutral-400">{t('Everything the scorer read when judging this proposal. Each link marked “loaded” was fetched and its content used in the analysis; one marked “could not load” was attempted but skipped.')}</p>
          <ul className="space-y-1.5">
            {sources.map((s, i) => <SourceRow key={i} s={s} />)}
          </ul>
          <GithubAggregate sources={sources} />
        </div>
      ) : null}
    </div>
  );
}

/** Repo activity stats (reused shape from the source scanner) for one attached resource. */
function RepoStats({ g }: { g: PcRepoGithub }) {
  const t = useT();
  return (
    <div className="space-y-1 text-xs text-neutral-600 dark:text-neutral-400">
      <div className="flex flex-wrap gap-x-3 gap-y-0.5">
        {g.language ? <span>{g.language}</span> : null}
        {g.stars != null ? <span>★ {g.stars}</span> : null}
        {g.contributors != null ? <span>{g.contributors} {t('contributors (all time)')}</span> : null}
        {g.commits != null ? <span>{g.commits} {t('commits')}</span> : null}
      </div>
      {g.effort ? <div><span className="font-medium text-neutral-500">{t('Team (last 52 weeks):')}</span> {g.effort}</div> : null}
      {g.participation ? <div className="first-letter:uppercase">{g.participation}</div> : null}
      {g.topContributors?.length ? (
        <div>
          <span className="font-medium text-neutral-500">{t('Top contributors:')}</span>{' '}
          {g.topContributors.map((c, i) => <span key={c.login}>{i ? ', ' : ''}{c.login} ({c.commits}, {c.effort})</span>)}
        </div>
      ) : null}
    </div>
  );
}

/** The plain-language delivery summary — three known headings rendered bold, paragraphs preserved. */
function DeliverySummary({ text }: { text: string }) {
  const headings = ['team and effort', 'what was done', 'overall'];
  const blocks = text.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return (
    <div className="space-y-1.5 text-sm text-neutral-700 dark:text-neutral-300">
      {blocks.map((b, i) => {
        const firstLine = b.split('\n')[0].trim();
        if (headings.includes(firstLine.toLowerCase().replace(/[:：]$/, ''))) {
          const rest = b.slice(firstLine.length).trim();
          return (
            <div key={i}>
              <div className="font-semibold text-neutral-800 dark:text-neutral-200">{firstLine.replace(/[:：]$/, '')}</div>
              {rest ? <p className="whitespace-pre-line">{rest}</p> : null}
            </div>
          );
        }
        return <p key={i} className="whitespace-pre-line">{b}</p>;
      })}
    </div>
  );
}

/** "Additional resources": GitHub repos an admin attached to a proposal for retrospective delivery
 *  review. NOT part of the score (they are not on-chain links). DReps see ready analyses read-only;
 *  board members can add, re-run or remove them. */
function AdditionalResources({ govActionId, manage = false }: { govActionId: string; manage?: boolean }) {
  const t = useT();
  const [rows, setRows] = useState<PcAdditionalResource[] | null>(null);
  const [repoUrl, setRepoUrl] = useState('');
  const [busy, setBusy] = useState<string | null>(null); // 'add' | resource id
  const [err, setErr] = useState<string | null>(null);
  const pollsRef = useRef(0);

  const load = useCallback(() => {
    api.additionalResources(govActionId).then(setRows).catch(() => setRows([]));
  }, [govActionId]);
  useEffect(load, [load]);

  // While a resource is still analysing, poll until it settles (capped so a stuck row can't loop forever).
  useEffect(() => {
    if (!rows?.some((r) => r.status === 'PENDING')) { pollsRef.current = 0; return; }
    if (pollsRef.current >= 60) return;
    const h = setTimeout(() => { pollsRef.current += 1; load(); }, 3000);
    return () => clearTimeout(h);
  }, [rows, load]);

  const visible = (rows ?? []).filter((r) => manage || r.status === 'READY');
  // Read-only viewer with nothing ready yet → render nothing.
  if (!manage && visible.length === 0) return null;

  const add = async () => {
    const url = repoUrl.trim();
    if (!url || busy) return;
    setErr(null); setBusy('add');
    try {
      const created = await api.addAdditionalResource(govActionId, url);
      setRows((rs) => [created, ...(rs ?? []).filter((r) => r.id !== created.id)]);
      setRepoUrl('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('Could not add the repository.'));
    } finally { setBusy(null); }
  };
  const reanalyze = async (id: string) => {
    setErr(null); setBusy(id);
    try {
      const updated = await api.reanalyzeAdditionalResource(id);
      setRows((rs) => (rs ?? []).map((r) => (r.id === id ? updated : r)));
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('Could not re-run the analysis.'));
    } finally { setBusy(null); }
  };
  const remove = async (id: string) => {
    setErr(null); setBusy(id);
    try {
      await api.removeAdditionalResource(id);
      setRows((rs) => (rs ?? []).filter((r) => r.id !== id));
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('Could not remove the resource.'));
    } finally { setBusy(null); }
  };

  return (
    <div className="rounded-md border border-sky-200 bg-sky-50/40 dark:border-sky-900 dark:bg-sky-950/20">
      <div className="border-b border-sky-200 px-3 py-2 dark:border-sky-900">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{t('Additional resources')}</span>
          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-sky-700 dark:bg-sky-950 dark:text-sky-300">{t('not part of the score')}</span>
        </div>
        <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
          {t('The Council added this repository for context. It is not part of the score.')}
        </p>
      </div>
      <div className="space-y-2 p-3">
        {err ? <div className="rounded bg-rose-50 px-2 py-1 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{err}</div> : null}
        {visible.map((r) => {
          const a = r.analysis;
          return (
            <div key={r.id} className="rounded-md border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-950">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-950 dark:text-sky-300">{r.label}</span>
                <a href={safeHref(r.repoUrl)} target="_blank" rel="noreferrer" className="min-w-0 break-all text-sm font-medium text-sky-700 hover:underline dark:text-sky-400">{a?.github?.repo || r.repoUrl}</a>
                {r.status !== 'READY' ? (
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${r.status === 'FAILED' ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'}`}>
                    {r.status === 'FAILED' ? t('analysis failed') : t('analysing…')}
                  </span>
                ) : null}
                {manage ? (
                  <span className="ml-auto flex shrink-0 gap-2">
                    <button onClick={() => reanalyze(r.id)} disabled={!!busy}
                      className="rounded border border-neutral-300 px-2 py-0.5 text-[11px] hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800">
                      {busy === r.id ? t('Working…') : t('Re-analyse')}
                    </button>
                    <button onClick={() => remove(r.id)} disabled={!!busy}
                      className="rounded border border-rose-300 px-2 py-0.5 text-[11px] text-rose-700 hover:bg-rose-50 disabled:opacity-40 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950">
                      {t('Remove')}
                    </button>
                  </span>
                ) : null}
              </div>
              {r.status === 'FAILED' && r.error ? <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{r.error}</p> : null}
              {a ? (
                <div className="mt-2 space-y-2">
                  {a.github ? <RepoStats g={a.github} /> : null}
                  <div className="text-[11px] text-neutral-400">{t('Based on')} {a.commitsInYear} {t('commits in the')} {a.periodLabel}{a.commitsAnalyzed < a.commitsInYear ? ` (${a.commitsAnalyzed} ${t('most recent read')})` : ''}{a.model ? ` · ${a.model}` : ''}</div>
                  {a.summary ? <DeliverySummary text={a.summary} /> : null}
                </div>
              ) : null}
            </div>
          );
        })}
        {manage ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && repoUrl.trim()) add(); }}
              placeholder="https://github.com/owner/repo"
              className="min-w-0 flex-1 rounded-md border border-neutral-300 px-2 py-1 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900" />
            <button onClick={add} disabled={busy === 'add' || !repoUrl.trim()}
              className="rounded-md border border-sky-500 px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50 disabled:opacity-40 dark:text-sky-300 dark:hover:bg-sky-950">
              {busy === 'add' ? t('Analysing… (this can take a moment)') : t('Add GitHub repo')}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** The three scoring dimensions as collapsible sections — Template, Triangle Forces, Cardano Vision 2030. */
export function ResultCard({ r, framework, prepend, additionalFor, manageAdditional }: { r: PcScored; framework?: PcReviewFramework | null; prepend?: React.ReactNode; additionalFor?: string; manageAdditional?: boolean }) {
  const t = useT();
  const fwName = framework?.title || 'Triangle Forces (adapted)';
  const fwAttribution = framework?.attribution || 'Framework adapted from the Triangle Forces Framework by Jürgen Proschinger.';
  const fwFindings = r.questions ?? [];
  const templateFindings = r.templateFindings ?? [];
  const visionFindings = r.visionFindings ?? [];
  const fwPct = frameworkScore(fwFindings);
  const visPct = r.visionPct ?? frameworkScore(visionFindings);
  // Ask-size tier of this scan, read from the snapshotted template findings (so it reflects how it was
  // scored, not the current config). A finding tagged 'large' ⇒ Large; else any 'middle' ⇒ Middle.
  const hasLargeTier = templateFindings.some((f) => f.tier === 'large');
  const hasMiddleTier = !hasLargeTier && templateFindings.some((f) => f.tier === 'middle');
  return (
    <div className="space-y-2 rounded-md border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-950">
      <p className="text-[11px] italic text-neutral-400">{t('These scores are an automated reading of the proposal and its linked evidence — the platform does not verify that the claims are true.')}{r.model ? ` · ${r.model}` : ''}</p>
      {/* Optional first bar (e.g. the submitted proposal) so it reads as one stack with the scores. */}
      {prepend}
      <DimSection title={t('Template coverage') + (hasLargeTier ? ` · ${t('Large ask')}` : hasMiddleTier ? ` · ${t('Middle ask')}` : '')} pct={r.scorePct} caption={t('How much of the Council template this proposal addresses, with evidence.')}>
        {hasMiddleTier || hasLargeTier ? <TierLegend hasMiddle={hasMiddleTier} hasLarge={hasLargeTier} /> : null}
        <FindingsBody findings={templateFindings} numbered={false} />
      </DimSection>
      <DimSection title={fwName} pct={fwPct} caption={t('A separate decision framework from the coverage.')}>
        <FindingsBody findings={fwFindings} radar trustLayer attribution={fwAttribution} />
      </DimSection>
      <DimSection title={t('Cardano Vision 2030')} pct={visPct} caption={t('How well the proposal aligns with the Cardano 2030 Strategy.')}>
        <FindingsBody findings={visionFindings} radar attribution={t('Questions derived from the Cardano 2030 Strategy (Intersect Product Committee).')} />
      </DimSection>
      <SourcesPanel sources={r.sources} />
      {additionalFor ? <AdditionalResources govActionId={additionalFor} manage={manageAdditional} /> : null}
    </div>
  );
}

/** The submitted proposal's content as a collapsible "Proposal content" bar — reads as the first bar
 *  of the score stack (passed to ResultCard via `prepend`). Shared by the scan views. */
export function ScanProposalContent({ s }: { s: PcScan }) {
  const t = useT();
  return (
    <DimSection title={t('Proposal content')} pct={null}>
      {s.amountAda != null ? <p className="text-xs text-neutral-500">{t('Requested amount')}: <span className="font-semibold tabular-nums">{s.amountAda.toLocaleString()} ₳</span></p> : null}
      {s.abstract ? <Field label={t('Abstract')} value={s.abstract} /> : null}
      {s.motivation ? <Field label={t('Motivation')} value={s.motivation} /> : null}
      {s.rationale ? <Field label={t('Rationale')} value={s.rationale} /> : null}
      {s.extraLinks?.length ? (
        <div className="text-xs">
          <span className="mb-0.5 block font-medium uppercase tracking-wide text-neutral-400">{t('Links')}</span>
          <ul className="space-y-0.5">
            {s.extraLinks.map((l, i) => <li key={i}><a href={l} target="_blank" rel="noreferrer" className="break-all text-sky-700 hover:underline dark:text-sky-400">{l}</a></li>)}
          </ul>
        </div>
      ) : null}
      {!s.abstract && !s.motivation && !s.rationale && !s.extraLinks?.length && s.amountAda == null
        ? <p className="text-xs text-neutral-400">{t('No content was entered.')}</p> : null}
    </DimSection>
  );
}

/** Board-only: the exact prompt sent to the API and the raw model response. */
function ScoreLog({ prompt, response }: { prompt: string | null; response: string | null }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!prompt && !response) return null;
  return (
    <div className="rounded-md border border-neutral-200 dark:border-neutral-800">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between px-3 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300">
        <span>{t('Log (prompt + response)')}</span>
        <span className="text-neutral-400">{open ? '▲' : '▼'}</span>
      </button>
      {open ? (
        <div className="space-y-2 border-t border-neutral-200 p-3 dark:border-neutral-800">
          <div>
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">{t('Prompt sent via API')}</div>
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-neutral-50 p-2 text-[11px] text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300">{prompt || '—'}</pre>
          </div>
          <div>
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">{t('Model response')}</div>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-neutral-50 p-2 text-[11px] text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300">{response || '—'}</pre>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ResultLogLoader({ id }: { id: string }) {
  const t = useT();
  const [log, setLog] = useState<{ prompt: string | null; response: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let live = true;
    setLoading(true);
    api.resultLog(id).then((l) => { if (live) setLog(l); }).catch(() => { if (live) setLog(null); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [id]);
  if (loading) return <p className="text-xs text-neutral-500">{t('Loading log…')}</p>;
  if (!log) return null;
  return <ScoreLog prompt={log.prompt} response={log.response} />;
}

// ── board setup page ────────────────────────────────────────────────────────────
type SetupTab = 'scores' | 'schedule' | 'ai' | 'prompt' | 'framework' | 'vision' | 'templates' | 'tiers' | 'publictool';

/** Board-only "Proposal Score Setup" page (nav item under Platform setup). */
export function ProposalScoreSetup() {
  const t = useT();
  const [ai, setAi] = useState<PcAiConfig | null>(null);
  const [templates, setTemplates] = useState<PcTemplate[] | null>(null);
  const [tab, setTab] = useState<SetupTab>('scores');

  const loadTemplates = useCallback(() => { api.templates().then(setTemplates).catch(() => setTemplates([])); }, []);
  useEffect(() => { api.aiConfig().then(setAi).catch(() => setAi(null)); loadTemplates(); }, [loadTemplates]);

  const tabs: { key: SetupTab; label: string }[] = [
    { key: 'scores', label: t('Scores') },
    { key: 'schedule', label: t('Schedule') },
    { key: 'ai', label: t('AI configuration') },
    { key: 'prompt', label: t('Prompts') },
    { key: 'framework', label: t('Triangle framework') },
    { key: 'vision', label: t('Vision 2030') },
    { key: 'templates', label: t('Templates') },
    { key: 'tiers', label: t('Ask-size tiers') },
    { key: 'publictool', label: t('Public tool') },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{t('Proposal Score Setup')}</h2>
        <p className="text-sm text-neutral-500">{t('Generate and manage scores, set how often new Treasury Withdrawals are checked, and configure the AI, prompt, framework and templates.')}</p>
      </div>
      <ScoreDisclaimer />
      <div className="flex flex-wrap gap-1 border-b border-neutral-200 dark:border-neutral-800">
        {tabs.map((tb) => (
          <button key={tb.key} onClick={() => setTab(tb.key)}
            className={`rounded-t-md border-b-2 px-3 py-1.5 text-sm ${tab === tb.key ? 'border-emerald-500 font-medium text-emerald-700 dark:text-emerald-300' : 'border-transparent text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300'}`}>
            {tb.label}
          </button>
        ))}
      </div>
      <div>
        {tab === 'scores' ? <ScoresTab ai={ai} templates={templates ?? []} /> : null}
        {tab === 'schedule' ? <ScheduleTab ai={ai} onChange={setAi} /> : null}
        {tab === 'ai' ? <AiConfigTab ai={ai} onChange={setAi} /> : null}
        {tab === 'prompt' ? <PromptTab ai={ai} onChange={setAi} /> : null}
        {tab === 'framework' ? <FrameworkTab ai={ai} onChange={setAi} /> : null}
        {tab === 'vision' ? <VisionTab ai={ai} onChange={setAi} /> : null}
        {tab === 'templates' ? <TemplatesTab templates={templates ?? []} onChanged={loadTemplates} /> : null}
        {tab === 'tiers' ? <TiersTab /> : null}
        {tab === 'publictool' ? <PublicToolTab /> : null}
      </div>
    </div>
  );
}

function AiConfigTab({ ai, onChange }: { ai: PcAiConfig | null; onChange: (c: PcAiConfig) => void }) {
  const t = useT();
  const [key, setKey] = useState('');
  const [model, setModel] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [maxTokens, setMaxTokens] = useState('');
  const [temp, setTemp] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { if (ai) { setModel((m) => m || ai.model); setBaseUrl((b) => b || ai.baseUrl); setMaxTokens((x) => x || String(ai.maxTokens)); setTemp((x) => x || String(ai.temperature)); } }, [ai]);

  const maxTokensChanged = !!maxTokens.trim() && Number(maxTokens) !== ai?.maxTokens;
  const tempChanged = temp.trim() !== '' && Number(temp) !== ai?.temperature;
  const dirty = !!key.trim() || (!!model.trim() && model.trim() !== ai?.model) || baseUrl.trim() !== (ai?.baseUrl ?? '') || maxTokensChanged || tempChanged;
  const save = async () => {
    setBusy('save'); setErr(null); setMsg(null);
    try {
      const body: { apiKey?: string; model?: string; baseUrl?: string; maxTokens?: number; temperature?: number } = {};
      if (key.trim()) body.apiKey = key.trim();
      if (model.trim() && model.trim() !== ai?.model) body.model = model.trim();
      if (baseUrl.trim() !== (ai?.baseUrl ?? '')) body.baseUrl = baseUrl.trim();
      if (maxTokensChanged) body.maxTokens = Math.round(Number(maxTokens));
      if (tempChanged) body.temperature = Number(temp);
      const c = await api.updateAiConfig(body);
      onChange(c); setKey(''); setBaseUrl(c.baseUrl); setMaxTokens(String(c.maxTokens)); setTemp(String(c.temperature)); setMsg(t('Saved.'));
    } catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(null); }
  };
  const clearKey = async () => {
    setBusy('clear'); setErr(null); setMsg(null);
    try { const c = await api.updateAiConfig({ apiKey: '' }); onChange(c); setMsg(t('API key removed.')); }
    catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(null); }
  };
  const test = async () => {
    setBusy('test'); setErr(null); setMsg(null);
    try { const r = await api.testAi(); setMsg(`${t('Connection OK')} — ${r.model} ✓`); }
    catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(null); }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="font-semibold">{t('AI configuration')}</h4>
        {ai?.configured ? (
          <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">{t('key set')} ({ai.hint})</span>
        ) : (
          <span className="rounded bg-neutral-100 px-2 py-0.5 text-xs text-neutral-500 dark:bg-neutral-800">{t('no key')}</span>
        )}
      </div>
      <p className="text-xs text-neutral-500">
        {t('Store an API key — it is encrypted and never shown again. Leave the base URL empty for OpenAI, or point it at any OpenAI-compatible endpoint (OpenRouter, Grok, a local Ollama/LM Studio). Newer models that require max_completion_tokens are handled automatically. Test the connection before scoring; the SCORE button appears only once a key is configured and the test passes.')}
      </p>
      {err ? <div className="text-sm text-red-600">{err}</div> : null}
      {msg ? <div className="text-sm text-emerald-600">{msg}</div> : null}
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs">
          <span className="mb-0.5 block text-neutral-500">{t('OpenAI API key')}</span>
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={ai?.configured ? '•••• ' + (ai.hint ?? '') : 'sk-…'}
            className="w-72 max-w-full rounded-md border border-neutral-300 px-2 py-1 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900" />
        </label>
        <label className="text-xs">
          <span className="mb-0.5 block text-neutral-500">{t('Model')}</span>
          <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="gpt-4o-mini"
            className="w-40 rounded-md border border-neutral-300 px-2 py-1 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900" />
        </label>
        <label className="text-xs">
          <span className="mb-0.5 block text-neutral-500">{t('API base URL')} <span className="text-neutral-400">{t('(optional)')}</span></span>
          <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1"
            className="w-72 max-w-full rounded-md border border-neutral-300 px-2 py-1 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900" />
        </label>
        <label className="text-xs">
          <span className="mb-0.5 block text-neutral-500">{t('Max tokens')}</span>
          <input type="number" min={256} value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} placeholder="8000"
            className="w-28 rounded-md border border-neutral-300 px-2 py-1 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900" />
        </label>
        <label className="text-xs">
          <span className="mb-0.5 block text-neutral-500">{t('Temperature')}</span>
          <input type="number" min={0} max={2} step={0.1} value={temp} onChange={(e) => setTemp(e.target.value)} placeholder="0.2"
            className="w-24 rounded-md border border-neutral-300 px-2 py-1 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900" />
        </label>
        <button onClick={save} disabled={busy !== null || !dirty}
          className="rounded-md border border-emerald-500 px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950">
          {busy === 'save' ? t('Saving…') : t('Save')}
        </button>
        <button onClick={test} disabled={busy !== null || !ai?.configured}
          className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800">
          {busy === 'test' ? t('Testing…') : t('Test connection')}
        </button>
        {ai?.configured ? (
          <button onClick={clearKey} disabled={busy !== null}
            className="rounded-md border border-rose-300 px-2.5 py-1 text-xs text-rose-700 hover:bg-rose-50 disabled:opacity-40 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950">
            {t('Remove key')}
          </button>
        ) : null}
      </div>
      <p className="text-[11px] text-neutral-400">
        {t('Temperature controls how random the model is (0–2). Scoring wants consistency, so keep it LOW — 0.2 is recommended; 0 is the most deterministic. Higher values add variation and make scores jump between runs. Max tokens is the output budget per score (8000 is plenty for a normal model; raise it for reasoning models that spend tokens on hidden reasoning). Note: some reasoning models ignore temperature.')}
      </p>
    </div>
  );
}

/** The three dimension prompts, each editable independently. */
function PromptTab({ ai, onChange }: { ai: PcAiConfig | null; onChange: (c: PcAiConfig) => void }) {
  const t = useT();
  return (
    <div className="space-y-4">
      <p className="text-xs text-neutral-500">{t('Each scoring dimension has its own prompt, sent to the AI with the placeholders below replaced by live data. Edit them independently.')}</p>
      <OnePrompt ai={ai} onChange={onChange} title={t('1 · Template coverage prompt')} field="templatePrompt" value={ai?.templatePrompt} dflt={ai?.defaultTemplatePrompt} placeholders={ai?.templatePlaceholders} required={['#PROPOSAL', '#TEMPLATE_RUBRIC']} />
      <OnePrompt ai={ai} onChange={onChange} title={t('2 · Triangle Forces framework prompt')} field="frameworkPrompt" value={ai?.frameworkPrompt} dflt={ai?.defaultFrameworkPrompt} placeholders={ai?.frameworkPlaceholders} required={['#PROPOSAL', '#FRAMEWORK_QUESTIONS']} />
      <OnePrompt ai={ai} onChange={onChange} title={t('3 · Cardano Vision 2030 prompt')} field="visionPrompt" value={ai?.visionPrompt} dflt={ai?.defaultVisionPrompt} placeholders={ai?.visionPlaceholders} required={['#PROPOSAL', '#VISION_QUESTIONS']} />
    </div>
  );
}

function OnePrompt({ ai, onChange, title, field, value, dflt, placeholders, required }: {
  ai: PcAiConfig | null; onChange: (c: PcAiConfig) => void; title: string;
  field: 'templatePrompt' | 'frameworkPrompt' | 'visionPrompt';
  value: string | undefined; dflt: string | undefined; placeholders: string[] | undefined; required: string[];
}) {
  const t = useT();
  const [prompt, setPrompt] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (value !== undefined) setPrompt((p) => (p === '' ? value : p)); }, [value]);
  const phs = placeholders ?? [];
  const used = (ph: string) => prompt.includes(ph);
  const missing = required.filter((ph) => !used(ph));
  const save = async () => {
    setBusy(true); setErr(null); setMsg(null);
    try { const c = await api.updateAiConfig({ [field]: prompt }); onChange(c); setMsg(t('Saved.')); }
    catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(false); }
  };
  const reset = () => { if (dflt !== undefined) setPrompt(dflt); };
  return (
    <div className="rounded-md border border-neutral-200 dark:border-neutral-800">
      <div className="flex w-full items-center justify-between gap-2 px-3 py-2">
        <button onClick={() => setOpen((o) => !o)} className="flex-1 text-left text-sm font-semibold">{title}</button>
        <span className="flex items-center gap-2">
          <CopyButton getText={() => prompt || value || ''} />
          <button onClick={() => setOpen((o) => !o)} className="text-sm text-neutral-500 dark:text-neutral-400">{open ? '▼' : '▶'}</button>
        </span>
      </div>
      {open ? (
        <div className="space-y-2 border-t border-neutral-200 p-3 dark:border-neutral-800">
          <div className="flex flex-wrap gap-1.5">
            {phs.map((ph) => {
              const on = used(ph);
              const req = required.includes(ph);
              return (
                <button key={ph} type="button" onClick={() => setPrompt((p) => `${p}${p && !p.endsWith('\n') ? '\n' : ''}${ph}`)}
                  title={on ? t('used in the prompt') : req ? t('required — not used yet') : t('optional — not used')}
                  className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${on ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : req ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800'}`}>
                  {on ? '✓' : req ? '✗' : '+'} {ph}
                </button>
              );
            })}
          </div>
          {err ? <div className="text-sm text-red-600">{err}</div> : null}
          {msg ? <div className="text-sm text-emerald-600">{msg}</div> : null}
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={12}
            className="w-full rounded-md border border-neutral-300 px-2 py-1 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900" />
          {missing.length ? <p className="text-xs text-rose-600">{t('Add the required placeholder(s):')} {missing.join(', ')}</p> : null}
          <div className="flex gap-2">
            <button onClick={save} disabled={busy || missing.length > 0}
              className="rounded-md border border-emerald-500 px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950">
              {busy ? t('Saving…') : t('Save prompt')}
            </button>
            <button onClick={reset} disabled={busy}
              className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800">
              {t('Reset to default')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Vision 2030 setup: the consolidated reference digest + source URL, then the alignment questions. */
function VisionTab({ ai, onChange }: { ai: PcAiConfig | null; onChange: (c: PcAiConfig) => void }) {
  const t = useT();
  const [reference, setReference] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (ai) { setReference((r) => (r === '' ? ai.visionReference : r)); setSourceUrl((u) => (u === '' ? ai.visionSourceUrl : u)); } }, [ai]);
  const saveRef = async () => {
    setBusy(true); setErr(null); setMsg(null);
    try { const c = await api.updateAiConfig({ visionReference: reference, visionSourceUrl: sourceUrl }); onChange(c); setMsg(t('Saved.')); }
    catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(false); }
  };
  const resetRef = () => { if (ai) setReference(ai.defaultVisionReference); };
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <h4 className="font-semibold">{t('Cardano Vision 2030 reference')}</h4>
        <p className="text-xs text-neutral-500">{t('The consolidated strategy document the AI uses as the source of truth for Vision alignment (injected as #VISION_REFERENCE). The platform does not browse the web at score time — paste the digested document here. Update it by pasting a fresh digest of the source page.')}</p>
        <label className="block text-xs"><span className="mb-0.5 block text-neutral-500">{t('Source URL')}</span>
          <input value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} className="w-full rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900" /></label>
        {err ? <div className="text-sm text-red-600">{err}</div> : null}
        {msg ? <div className="text-sm text-emerald-600">{msg}</div> : null}
        <textarea value={reference} onChange={(e) => setReference(e.target.value)} rows={14}
          className="w-full rounded-md border border-neutral-300 px-2 py-1 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900" />
        <div className="flex gap-2">
          <button onClick={saveRef} disabled={busy} className="rounded-md border border-emerald-500 px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950">{busy ? t('Saving…') : t('Save reference')}</button>
          <button onClick={resetRef} disabled={busy} className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800">{t('Reset to default')}</button>
        </div>
      </div>
      <div className="border-t border-neutral-200 pt-4 dark:border-neutral-800">
        <FrameworkTab ai={ai} onChange={onChange} which="vision" />
      </div>
    </div>
  );
}

function FrameworkTab({ ai, onChange, which = 'framework' }: { ai: PcAiConfig | null; onChange: (c: PcAiConfig) => void; which?: 'framework' | 'vision' }) {
  const t = useT();
  const [fw, setFw] = useState<PcReviewFramework | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const src = (c: PcAiConfig) => (which === 'vision' ? c.vision : c.framework);
  const dft = (c: PcAiConfig) => (which === 'vision' ? c.defaultVision : c.defaultFramework);

  useEffect(() => { if (ai && !fw) setFw(structuredClone(src(ai))); }, [ai, fw]); // eslint-disable-line react-hooks/exhaustive-deps

  const edit = (mut: (d: PcReviewFramework) => void) => setFw((prev) => { if (!prev) return prev; const next = structuredClone(prev); mut(next); return next; });

  const save = async () => {
    if (!fw) return;
    setBusy(true); setErr(null); setMsg(null);
    try { const c = await api.updateAiConfig(which === 'vision' ? { visionFramework: fw } : { reviewFramework: fw }); onChange(c); setFw(structuredClone(src(c))); setMsg(t('Saved.')); }
    catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(false); }
  };
  const reset = () => { if (ai) setFw(structuredClone(dft(ai))); };

  if (!fw) return <p className="text-sm text-neutral-500">{t('Loading…')}</p>;
  const inputCls = 'w-full rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900';

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-semibold">{which === 'vision' ? t('Vision 2030 questions') : t('Review framework')}</h4>
        <CopyButton getText={() => frameworkToText(fw)} />
      </div>
      <p className="text-xs text-neutral-500">{which === 'vision' ? t('The questions the AI judges Vision 2030 alignment against. Injected into the Vision prompt via #VISION_QUESTIONS.') : t('The questions and outcomes the AI assesses each proposal against, below the Template coverage. Injected into the prompt via #FRAMEWORK_QUESTIONS.')}</p>
      {err ? <div className="text-sm text-red-600">{err}</div> : null}
      {msg ? <div className="text-sm text-emerald-600">{msg}</div> : null}

      <label className="block text-xs"><span className="mb-0.5 block text-neutral-500">{t('Title')}</span>
        <input value={fw.title} onChange={(e) => edit((d) => { d.title = e.target.value; })} className={inputCls} /></label>
      <label className="block text-xs"><span className="mb-0.5 block text-neutral-500">{t('Attribution')}</span>
        <input value={fw.attribution ?? ''} onChange={(e) => edit((d) => { d.attribution = e.target.value; })} className={inputCls} /></label>
      <label className="block text-xs"><span className="mb-0.5 block text-neutral-500">{t('Guidance for the AI')}</span>
        <textarea value={fw.guidance} onChange={(e) => edit((d) => { d.guidance = e.target.value; })} rows={5} className={`${inputCls} font-mono text-xs`} /></label>

      <div>
        <div className="mb-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300">{t('Outcomes')}</div>
        <div className="space-y-1">
          {fw.outcomes.map((o, oi) => (
            <div key={oi} className="flex gap-1">
              <input value={o.label} placeholder={t('Label')} onChange={(e) => edit((d) => { d.outcomes[oi].label = e.target.value; })} className="w-44 rounded-md border border-neutral-300 px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-900" />
              <input value={o.definition} placeholder={t('Definition')} onChange={(e) => edit((d) => { d.outcomes[oi].definition = e.target.value; })} className="flex-1 rounded-md border border-neutral-300 px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-900" />
              <button onClick={() => edit((d) => { d.outcomes.splice(oi, 1); })} className="shrink-0 rounded border border-rose-300 px-1.5 text-xs text-rose-600 dark:border-rose-900">✕</button>
            </div>
          ))}
          <button onClick={() => edit((d) => { d.outcomes.push({ key: '', label: '', definition: '' }); })} className="rounded-md border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">+ {t('Add outcome')}</button>
        </div>
      </div>

      <div className="space-y-3">
        <div className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">{t('Areas & questions')}</div>
        {fw.areas.map((area, ai2) => (
          <div key={ai2} className="space-y-2 rounded-md border border-neutral-200 p-2 dark:border-neutral-800">
            <div className="flex gap-1">
              <input value={area.title} placeholder={t('Area title')} onChange={(e) => edit((d) => { d.areas[ai2].title = e.target.value; })} className="w-48 rounded-md border border-neutral-300 px-2 py-1 text-sm font-medium dark:border-neutral-700 dark:bg-neutral-900" />
              <button onClick={() => edit((d) => { d.areas.splice(ai2, 1); })} className="ml-auto shrink-0 rounded border border-rose-300 px-1.5 text-xs text-rose-600 dark:border-rose-900">{t('remove area')}</button>
            </div>
            <input value={area.description ?? ''} placeholder={t('Area description (optional)')} onChange={(e) => edit((d) => { d.areas[ai2].description = e.target.value; })} className={`${inputCls} text-xs`} />
            <input value={(area.templateRefs ?? []).join(', ')} placeholder={t('Template refs, comma-separated (e.g. 2A, 7B)')} onChange={(e) => edit((d) => { d.areas[ai2].templateRefs = e.target.value.split(',').map((s) => s.trim()).filter(Boolean); })} className={`${inputCls} font-mono text-xs`} />
            <div className="space-y-1">
              {area.questions.map((q, qi) => (
                <div key={qi} className="flex gap-1">
                  <input type="number" value={q.id} onChange={(e) => edit((d) => { d.areas[ai2].questions[qi].id = Number(e.target.value); })} className="w-14 rounded-md border border-neutral-300 px-1 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-900" />
                  <input value={q.text} placeholder={t('Question')} onChange={(e) => edit((d) => { d.areas[ai2].questions[qi].text = e.target.value; })} className="flex-1 rounded-md border border-neutral-300 px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-900" />
                  <button onClick={() => edit((d) => { d.areas[ai2].questions.splice(qi, 1); })} className="shrink-0 rounded border border-rose-300 px-1.5 text-xs text-rose-600 dark:border-rose-900">✕</button>
                </div>
              ))}
              <button onClick={() => edit((d) => { const ids = d.areas.flatMap((a) => a.questions.map((x) => x.id)); d.areas[ai2].questions.push({ id: (ids.length ? Math.max(...ids) : 0) + 1, text: '' }); })} className="rounded-md border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">+ {t('Add question')}</button>
            </div>
          </div>
        ))}
        <button onClick={() => edit((d) => { d.areas.push({ key: '', title: '', description: '', templateRefs: [], questions: [] }); })} className="rounded-md border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">+ {t('Add area')}</button>
      </div>

      <div className="flex gap-2 border-t border-neutral-200 pt-2 dark:border-neutral-800">
        <button onClick={save} disabled={busy} className="rounded-md border border-emerald-500 px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950">{busy ? t('Saving…') : t('Save framework')}</button>
        <button onClick={reset} disabled={busy} className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800">{t('Reset to default')}</button>
      </div>
    </div>
  );
}

function TemplatesTab({ templates, onChanged }: { templates: PcTemplate[]; onChanged: () => void }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <h4 className="font-semibold">{t('Templates')} <span className="text-xs font-normal text-neutral-400">{t('(requirements for a good governance action)')}</span></h4>
      <AddTemplate onAdded={onChanged} />
      {templates.length === 0 ? (
        <p className="text-sm text-neutral-500">{t('No templates yet.')}</p>
      ) : (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {templates.map((tpl) => (
            <li key={tpl.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <div className="min-w-0">
                <span className="font-medium">{tpl.title}</span>
                <span className="ml-2 text-xs text-neutral-400">{sourceLabel(t, tpl)} · {fmtDate(tpl.createdAt)}</span>
              </div>
              <button onClick={async () => { await api.deleteTemplate(tpl.id); onChanged(); }}
                className="rounded-md border border-rose-300 px-2 py-0.5 text-xs text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950">
                {t('delete')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AddTemplate({ onAdded }: { onAdded: () => void }) {
  const t = useT();
  const [mode, setMode] = useState<'upload' | 'link' | 'ruledoc'>('upload');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ruleDocs, setRuleDocs] = useState<RuleDocSummary[] | null>(null);
  const [ruleDocId, setRuleDocId] = useState('');

  useEffect(() => {
    if (mode === 'ruledoc' && ruleDocs === null) {
      ruleDocumentsApi.list('active').then(setRuleDocs).catch(() => ruleDocumentsApi.list().then(setRuleDocs).catch(() => setRuleDocs([])));
    }
  }, [mode, ruleDocs]);

  const onFile = async (file: File) => {
    setErr(null);
    if (file.size > MAX_UPLOAD_BYTES) { setErr(t('File too large (max 8 MB).')); return; }
    setBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(new Error('read failed')); r.readAsDataURL(file);
      });
      await api.uploadTemplate({ title: title.trim() || file.name, dataUrl, fileName: file.name });
      setTitle(''); onAdded();
    } catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(false); }
  };
  const addLink = async () => {
    setErr(null); setBusy(true);
    try { await api.linkTemplate({ title: title.trim() || undefined, url: url.trim() }); setTitle(''); setUrl(''); onAdded(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(false); }
  };
  const addRuleDoc = async () => {
    setErr(null); setBusy(true);
    try { await api.ruleDocTemplate({ ruleDocId, title: title.trim() || undefined }); setTitle(''); setRuleDocId(''); onAdded(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(false); }
  };

  const modes: { key: 'upload' | 'link' | 'ruledoc'; label: string }[] = [
    { key: 'upload', label: t('Upload file') },
    { key: 'link', label: t('From link') },
    { key: 'ruledoc', label: t('Internal document') },
  ];

  return (
    <div className="space-y-2 rounded-lg border border-dashed border-neutral-300 p-3 dark:border-neutral-700">
      <div className="flex flex-wrap gap-1 text-xs">
        {modes.map((m) => (
          <button key={m.key} onClick={() => setMode(m.key)} className={`rounded-md px-2 py-0.5 ${mode === m.key ? 'bg-emerald-600 text-white' : 'border border-neutral-300 dark:border-neutral-700'}`}>
            {m.label}
          </button>
        ))}
      </div>
      {err ? <div className="text-sm text-red-600">{err}</div> : null}
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('Template title (optional)')}
        className="w-80 max-w-full rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900" />
      {mode === 'upload' ? (
        <div>
          <input type="file" accept=".pdf,.doc,.docx,.txt,.md,.markdown,.html,.htm,application/pdf,text/plain,text/markdown,text/html,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.currentTarget.value = ''; }}
            className="block text-xs file:mr-2 file:rounded file:border-0 file:bg-emerald-600 file:px-2 file:py-1 file:text-white" />
          <p className="mt-1 text-[11px] text-neutral-400">{t('PDF, DOCX, TXT, Markdown or HTML — up to 8 MB.')}</p>
          {busy ? <p className="text-xs text-neutral-500">{t('Uploading + extracting text…')}</p> : null}
        </div>
      ) : mode === 'link' ? (
        <div className="flex flex-wrap items-center gap-2">
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…"
            className="w-80 max-w-full rounded-md border border-neutral-300 px-2 py-1 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900" />
          <button onClick={addLink} disabled={busy || !url.trim()}
            className="rounded-md border border-emerald-500 px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950">
            {busy ? t('Fetching…') : t('Add')}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {ruleDocs === null ? (
            <p className="text-xs text-neutral-500">{t('Loading…')}</p>
          ) : ruleDocs.length === 0 ? (
            <p className="text-xs text-neutral-500">{t('No rule documents available.')}</p>
          ) : (
            <select value={ruleDocId} onChange={(e) => setRuleDocId(e.target.value)}
              className="w-80 max-w-full rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900">
              <option value="">{t('Select a rule document…')}</option>
              {ruleDocs.map((d) => <option key={d.id} value={d.id}>{d.title}{d.status !== 'ACTIVE' ? ` (${d.status.toLowerCase()})` : ''}</option>)}
            </select>
          )}
          <button onClick={addRuleDoc} disabled={busy || !ruleDocId}
            className="rounded-md border border-emerald-500 px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950">
            {busy ? t('Adding…') : t('Add')}
          </button>
        </div>
      )}
    </div>
  );
}

// ── public paid proposal-scan settings (board) ──────────────────────────────────
// Light tier backgrounds, shared by the config editor, the template view and the result findings.
const TIER_BG: Record<'base' | 'middle' | 'large', string> = {
  base: '',
  middle: 'bg-amber-50 dark:bg-amber-950/30',
  large: 'bg-orange-50 dark:bg-orange-950/30',
};
const TIER_CHIP: Record<'middle' | 'large', string> = {
  middle: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  large: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300',
};

/** Colour key shown above the template findings when extra tier requirements were applied. */
function TierLegend({ hasMiddle, hasLarge }: { hasMiddle: boolean; hasLarge: boolean }) {
  const t = useT();
  return (
    <p className="flex flex-wrap items-center gap-2 text-[10px] text-neutral-500">
      <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded border border-neutral-300 dark:border-neutral-700" /> {t('Base (every proposal)')}</span>
      {hasMiddle || hasLarge ? <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded bg-amber-100 dark:bg-amber-950/60" /> {t('Middle-ask extra')}</span> : null}
      {hasLarge ? <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded bg-orange-100 dark:bg-orange-950/60" /> {t('Large-ask extra')}</span> : null}
      <span className="text-neutral-400">· {t('bigger asks are scored on more requirements')}</span>
    </p>
  );
}

/** One editable tier question list (Middle or Large) with add / remove / generate. */
function TierQuestionList({ tier, label, questions, setQuestions, onGenerate, busy, hint }: {
  tier: 'middle' | 'large'; label: string; questions: string[]; setQuestions: (q: string[]) => void;
  onGenerate: () => void; busy: string | null; hint: string;
}) {
  const t = useT();
  return (
    <div className={`space-y-2 rounded-md border border-neutral-200 p-3 dark:border-neutral-800 ${TIER_BG[tier]}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${TIER_CHIP[tier]}`}>{label}</span>
        <span className="flex items-center gap-2">
          <CopyButton getText={() => questions.map((q) => q.trim()).filter(Boolean).join('\n')} />
          <button onClick={onGenerate} disabled={busy !== null} className="rounded border border-neutral-300 px-2 py-0.5 text-xs hover:bg-white/60 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800">{busy === `gen-${tier}` ? t('Generating…') : t('✨ Generate suggestions')}</button>
        </span>
      </div>
      <p className="text-[11px] text-neutral-500">{hint}</p>
      {questions.length === 0 ? <p className="text-xs text-neutral-400">{t('No extra questions yet — add one or generate suggestions.')}</p> : null}
      <ul className="space-y-1.5">
        {questions.map((q, i) => (
          <li key={i} className="flex items-start gap-1.5">
            <span className="mt-2 text-[10px] text-neutral-400 tabular-nums">{i + 1}.</span>
            <textarea value={q} rows={2} onChange={(e) => setQuestions(questions.map((x, j) => (j === i ? e.target.value : x)))}
              className="flex-1 rounded-md border border-neutral-300 bg-white px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-900" />
            <button onClick={() => setQuestions(questions.filter((_, j) => j !== i))} className="mt-1 rounded px-1.5 py-0.5 text-xs text-neutral-400 hover:text-red-600" title={t('Remove')}>✕</button>
          </li>
        ))}
      </ul>
      <button onClick={() => setQuestions([...questions, ''])} className="rounded border border-neutral-300 px-2 py-0.5 text-xs text-neutral-600 hover:bg-white/60 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800">+ {t('Add question')}</button>
    </div>
  );
}

function TiersTab() {
  const t = useT();
  const [cfg, setCfg] = useState<PcTierConfig | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [smallMax, setSmallMax] = useState('');
  const [middleMax, setMiddleMax] = useState('');
  const [names, setNames] = useState<PcTierNames>({ small: 'Small', middle: 'Middle', large: 'Large' });
  const [middleQ, setMiddleQ] = useState<string[]>([]);
  const [largeQ, setLargeQ] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = (c: PcTierConfig) => {
    setCfg(c); setEnabled(c.enabled); setSmallMax(String(c.smallMax)); setMiddleMax(String(c.middleMax));
    setNames(c.names); setMiddleQ(c.middleQuestions); setLargeQ(c.largeQuestions);
  };
  useEffect(() => { api.templateTiers().then(load).catch((e) => setErr(e instanceof Error ? e.message : 'failed')); }, []);

  const save = async () => {
    const s = Number(smallMax.replace(/[\s,]/g, '')), m = Number(middleMax.replace(/[\s,]/g, ''));
    if (!Number.isFinite(s) || !Number.isFinite(m)) { setErr(t('Enter both thresholds in ADA.')); return; }
    if (m < s) { setErr(t('The Middle/Large boundary must be at least the Small/Middle boundary.')); return; }
    setBusy('save'); setErr(null); setMsg(null);
    try {
      const c = await api.updateTemplateTiers({ enabled, smallMax: s, middleMax: m, names, middleQuestions: middleQ.map((x) => x.trim()).filter(Boolean), largeQuestions: largeQ.map((x) => x.trim()).filter(Boolean) });
      load(c); setMsg(t('Saved.'));
    } catch (e) { setErr(e instanceof Error ? e.message : 'failed'); } finally { setBusy(null); }
  };
  const generate = async (tier: 'middle' | 'large') => {
    setBusy(`gen-${tier}`); setErr(null); setMsg(null);
    try {
      const { questions } = await api.generateTierQuestions(tier, tier === 'large' ? 4 : 2);
      if (tier === 'middle') setMiddleQ((q) => [...q, ...questions]); else setLargeQ((q) => [...q, ...questions]);
      setMsg(t('Added') + ` ${questions.length} ` + t('suggestions — review, edit, then Save.'));
    } catch (e) { setErr(e instanceof Error ? e.message : 'failed'); } finally { setBusy(null); }
  };

  if (!cfg) return <p className="text-sm text-neutral-500">{err || t('Loading…')}</p>;
  const sN = Number(smallMax.replace(/[\s,]/g, '')) || 0, mN = Number(middleMax.replace(/[\s,]/g, '')) || 0;
  const fmt = (n: number) => n.toLocaleString('en-US');
  return (
    <div className="space-y-4">
      <div>
        <h4 className="font-semibold">{t('Ask-size tiers (extra template requirements)')}</h4>
        <p className="text-xs text-neutral-500">{t('Larger Treasury withdrawals are judged against a longer template checklist — not a worse score. Base requirements apply to everyone; Middle and Large add extra questions. It is cumulative: a Large ask is scored on Base + Middle + Large. Only the Template coverage dimension is affected; Triangle Forces and Vision 2030 are unchanged.')}</p>
      </div>
      {err ? <div className="text-sm text-red-600">{err}</div> : null}
      {msg ? <div className="text-sm text-emerald-600">{msg}</div> : null}

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-4 w-4" />
        <span className="font-medium">{t('Apply tiered requirements by ask size')}</span>
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${enabled ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800'}`}>{enabled ? t('ON') : t('OFF')}</span>
      </label>
      <p className="text-[11px] text-neutral-400">{t('When OFF, every proposal is scored on the base checklist only (identical for all).')}</p>

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs"><span className="mb-0.5 block text-neutral-500">{names.small} / {names.middle} {t('boundary (ADA)')}</span>
          <input value={smallMax} onChange={(e) => setSmallMax(e.target.value)} inputMode="decimal" className="w-36 rounded-md border border-neutral-300 px-2 py-1 text-sm tabular-nums dark:border-neutral-700 dark:bg-neutral-900" /></label>
        <label className="text-xs"><span className="mb-0.5 block text-neutral-500">{names.middle} / {names.large} {t('boundary (ADA)')}</span>
          <input value={middleMax} onChange={(e) => setMiddleMax(e.target.value)} inputMode="decimal" className="w-36 rounded-md border border-neutral-300 px-2 py-1 text-sm tabular-nums dark:border-neutral-700 dark:bg-neutral-900" /></label>
      </div>
      <p className="text-[11px] text-neutral-500">
        <span className="font-medium">{names.small}</span>: ≤ {fmt(sN)} ₳ · <span className="rounded bg-amber-100 px-1 font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">{names.middle}</span>: {fmt(sN)}–{fmt(mN)} ₳ · <span className="rounded bg-orange-100 px-1 font-medium text-orange-800 dark:bg-orange-950 dark:text-orange-300">{names.large}</span>: &gt; {fmt(mN)} ₳ {t('(boundaries inclusive)')}
      </p>

      <div className="flex flex-wrap gap-2">
        {(['small', 'middle', 'large'] as const).map((k) => (
          <label key={k} className="text-xs"><span className="mb-0.5 block text-neutral-500">{t('Name')} ({k})</span>
            <input value={names[k]} onChange={(e) => setNames((n) => ({ ...n, [k]: e.target.value }))} className="w-28 rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900" /></label>
        ))}
      </div>

      <TierQuestionList tier="middle" label={names.middle} questions={middleQ} setQuestions={setMiddleQ} onGenerate={() => generate('middle')} busy={busy}
        hint={t('Extra requirements for Middle+Large asks (also applied to Large, cumulatively).')} />
      <TierQuestionList tier="large" label={names.large} questions={largeQ} setQuestions={setLargeQ} onGenerate={() => generate('large')} busy={busy}
        hint={t('Further requirements for Large asks only (on top of Base + Middle).')} />

      <button onClick={save} disabled={busy !== null} className="rounded-md border border-emerald-500 px-3 py-1.5 text-sm text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950">{busy === 'save' ? t('Saving…') : t('Save tier settings')}</button>
    </div>
  );
}

function PublicToolTab() {
  const t = useT();
  const [cfg, setCfg] = useState<PcPublicScanConfig | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [fee, setFee] = useState('300');
  const [addr, setAddr] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api.publicScanConfig().then((c) => { setCfg(c); setEnabled(c.enabled); setFee(String(c.feeAda)); setAddr(c.address); }).catch((e) => setErr(e instanceof Error ? e.message : 'failed'));
  }, []);

  const save = async (patch: { enabled?: boolean; feeAda?: number; address?: string }) => {
    setBusy(true); setErr(null); setMsg(null);
    try { const c = await api.updatePublicScanConfig(patch); setCfg(c); setEnabled(c.enabled); setFee(String(c.feeAda)); setAddr(c.address); setMsg(t('Saved.')); }
    catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(false); }
  };
  const saveFields = () => {
    const n = Number(fee);
    if (!Number.isFinite(n) || n < 1) { setErr(t('Enter a fee of at least 1 ADA.')); return; }
    save({ feeAda: Math.round(n), address: addr.trim() });
  };

  if (!cfg) return <p className="text-sm text-neutral-500">{err || t('Loading…')}</p>;
  return (
    <div className="space-y-3">
      <h4 className="font-semibold">{t('Public tool settings')}</h4>
      <p className="text-xs text-neutral-500">{t('Let anyone score a DRAFT proposal before submitting it on-chain, for a fee in ADA. The tool appears to the public below the login box; the user connects a wallet, pays the fee to the address below, and runs the scan.')}</p>
      {err ? <div className="text-sm text-red-600">{err}</div> : null}
      {msg ? <div className="text-sm text-emerald-600">{msg}</div> : null}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={enabled} onChange={(e) => { setEnabled(e.target.checked); save({ enabled: e.target.checked }); }} disabled={busy} className="h-4 w-4" />
        <span className="font-medium">{t('Public pay-to-scan tool')}</span>
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${enabled ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800'}`}>{enabled ? t('ON') : t('OFF')}</span>
      </label>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs"><span className="mb-0.5 block text-neutral-500">{t('Fee (ADA)')}</span>
          <input type="number" min={1} value={fee} onChange={(e) => setFee(e.target.value)} className="w-28 rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900" /></label>
      </div>
      <label className="block text-xs"><span className="mb-0.5 block text-neutral-500">{t('Receiving address (empty = network default)')}</span>
        <input value={addr} onChange={(e) => setAddr(e.target.value)} placeholder={cfg.resolvedAddress || t('(no default address available)')} className="w-full rounded-md border border-neutral-300 px-2 py-1 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900" /></label>
      <p className="text-xs text-neutral-400">{t('Network')}: {cfg.network} · {t('Fee is paid to')}: <span className="break-all font-mono">{cfg.resolvedAddress || t('— not set —')}</span></p>
      <button onClick={saveFields} disabled={busy} className="rounded-md border border-emerald-500 px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950">{busy ? t('Saving…') : t('Save')}</button>

      <div className="border-t border-neutral-200 pt-3 dark:border-neutral-800">
        <PublicScansList />
      </div>
    </div>
  );
}

// ── board: everyone who used the public scan tool ───────────────────────────────
function PublicScansList() {
  const t = useT();
  const [data, setData] = useState<PcScanList | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const load = useCallback(() => { api.listScans().then(setData).catch((e) => setErr(e instanceof Error ? e.message : 'failed')); }, []);
  useEffect(() => { load(); }, [load]);

  if (err) return <p className="text-xs text-red-600">{err}</p>;
  if (!data) return <p className="text-xs text-neutral-400">{t('Loading usage…')}</p>;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">{t('Public scans')}</h4>
        <button onClick={load} className="rounded border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">↻ {t('Refresh')}</button>
      </div>
      <div className="flex flex-wrap gap-1.5 text-[11px]">
        <span className="rounded bg-neutral-100 px-1.5 py-0.5 dark:bg-neutral-800">{t('Total')}: {data.total}</span>
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-700 dark:bg-amber-950 dark:text-amber-300">{t('Awaiting payment')}: {data.pending}</span>
        <span className="rounded bg-sky-100 px-1.5 py-0.5 text-sky-700 dark:bg-sky-950 dark:text-sky-300">{t('Paid')}: {data.paid}</span>
        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">{t('Done')}: {data.done}</span>
        {data.failedPaid ? <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-700 dark:bg-red-950 dark:text-red-300">{t('Paid but failed (refund)')}: {data.failedPaid}</span> : null}
      </div>
      {data.scans.length === 0 ? <p className="text-xs text-neutral-400">{t('Nobody has used the tool yet.')}</p> : null}
      <ul className="divide-y divide-neutral-100 rounded-md border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
        {data.scans.map((s) => (
          <li key={s.id} className={`p-2 text-xs ${s.refundCandidate ? 'bg-red-50/50 dark:bg-red-950/20' : ''}`}>
            <button onClick={() => setOpenId((o) => (o === s.id ? null : s.id))} className="flex w-full items-center justify-between gap-2 text-left">
              <span className="min-w-0">
                <span className="truncate font-medium">{s.title || s.id.slice(0, 8)}</span>
                <span className="ml-1 font-mono text-[10px] text-neutral-400">{s.walletStakeAddr.slice(0, 10)}…{s.walletStakeAddr.slice(-6)}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {s.status === 'DONE' ? <span className="tabular-nums text-neutral-500">{s.scorePct ?? '—'}% / {frameworkScore(s.questions ?? [])}% / {s.visionPct ?? '—'}%</span> : null}
                {s.status !== 'DONE' && s.paidAda > 0 ? <span className="tabular-nums text-neutral-500">{s.paidAda} / {s.feeAda} ₳</span> : null}
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${scanStatusStyle(s.status)}`}>{s.status}</span>
              </span>
            </button>
            {openId === s.id ? (
              <div className="mt-2 space-y-2 border-t border-neutral-100 pt-2 dark:border-neutral-800">
                <p className="text-[11px] text-neutral-400">{t('Wallet')}: <span className="break-all font-mono">{s.walletStakeAddr}</span></p>
                <p className="text-[11px] text-neutral-500">{t('Paid')}: <span className="font-semibold tabular-nums">{s.paidAda} ₳</span> / {s.feeAda} ₳{s.paidAda > s.feeAda ? <span className="text-red-600"> · {t('overpaid by')} {Math.round((s.paidAda - s.feeAda) * 100) / 100} ₳</span> : null}</p>
                {s.payments.length ? (
                  <ul className="space-y-1">
                    {s.payments.map((p) => (
                      <li key={p.txHash} className="text-[11px] text-neutral-400">
                        <span className="break-all font-mono">{p.txHash}</span> <span className="tabular-nums">{p.seen ? `· ${p.ada} ₳` : `· ${t('confirming…')}`}</span>
                        {p.sender ? <span className="block break-all font-mono text-neutral-500">{t('from')} {p.sender}</span> : null}
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-[11px] text-neutral-400">{t('No payments yet.')}</p>}
                {s.error ? <p className="text-[11px] text-red-600">{t('Error')}: {s.error}</p> : null}
                {/* The submitted proposal as a collapsible bar (like the score bars). When the scan is
                    DONE it is the FIRST of four bars inside the result card; otherwise it stands alone. */}
                {s.status === 'DONE'
                  ? <ResultCard r={s} prepend={<ScanProposalContent s={s} />} />
                  : <div className="space-y-2 rounded-md border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-950"><ScanProposalContent s={s} /></div>}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function scanStatusStyle(status: string): string {
  switch (status) {
    case 'DONE': return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300';
    case 'PAID': return 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300';
    case 'FAILED_CONTACT_ADMIN': return 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300';
    case 'FAILED_RETRY': return 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300';
    default: return 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800';
  }
}

// ── schedule (board) ──────────────────────────────────────────────────────────────
function ScheduleTab({ ai, onChange }: { ai: PcAiConfig | null; onChange: (c: PcAiConfig) => void }) {
  const t = useT();
  const [hours, setHours] = useState('24');
  const [autoOn, setAutoOn] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [check, setCheck] = useState<PcCheckResult | null>(null);

  useEffect(() => { if (ai) { setHours(String(ai.checkIntervalHours)); setAutoOn(ai.autoCheckEnabled); } }, [ai]);

  const toggleAuto = async (on: boolean) => {
    setBusy('auto'); setErr(null); setMsg(null);
    try { const c = await api.updateAiConfig({ autoCheckEnabled: on }); onChange(c); setAutoOn(c.autoCheckEnabled); }
    catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(null); }
  };

  const saveInterval = async () => {
    const n = Number(hours);
    if (!Number.isFinite(n) || n < 1) { setErr(t('Enter a number of hours (min 1).')); return; }
    setBusy('save'); setErr(null); setMsg(null);
    try { const c = await api.updateAiConfig({ checkIntervalHours: Math.round(n) }); onChange(c); setMsg(t('Saved.')); }
    catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(null); }
  };
  const runNow = async () => {
    setBusy('run'); setErr(null); setMsg(null); setCheck(null);
    try { const r = await api.checkNow(); setCheck(r); api.aiConfig().then(onChange).catch(() => {}); }
    catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(null); }
  };

  return (
    <div className="space-y-3">
      <h4 className="font-semibold">{t('Automatic check')}</h4>
      <p className="text-xs text-neutral-500">{t('The platform periodically looks for a new Treasury Withdrawal governance action and auto-generates its score, using the newest active template and no external links. Re-score with links in the Scores tab when needed.')}</p>
      {err ? <div className="text-sm text-red-600">{err}</div> : null}
      {msg ? <div className="text-sm text-emerald-600">{msg}</div> : null}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={autoOn} onChange={(e) => toggleAuto(e.target.checked)} disabled={busy !== null} className="h-4 w-4" />
        <span className="font-medium">{t('Automatic review')}</span>
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${autoOn ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800'}`}>{autoOn ? t('ON') : t('OFF')}</span>
      </label>
      {!autoOn ? <p className="text-xs text-amber-600">{t('Automatic review is off — new proposals are not scored automatically. Use "Run check now" below, or score each one in the Scores tab.')}</p> : null}
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs"><span className="mb-0.5 block text-neutral-500">{t('Check every (hours)')}</span>
          <input type="number" min={1} value={hours} onChange={(e) => setHours(e.target.value)} className="w-28 rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900" /></label>
        <button onClick={saveInterval} disabled={busy !== null} className="rounded-md border border-emerald-500 px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950">{busy === 'save' ? t('Saving…') : t('Save')}</button>
      </div>
      <p className="text-xs text-neutral-400">{t('Last check')}: {ai?.lastCheckAt ? fmtDate(ai.lastCheckAt) : t('never')}</p>
      <div className="border-t border-neutral-200 pt-3 dark:border-neutral-800">
        <button onClick={runNow} disabled={busy !== null} className="rounded-md bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">{busy === 'run' ? t('Checking… (this can take a while)') : t('Run check now')}</button>
        {check ? (
          <div className="mt-2 text-xs">
            {!check.ran ? (
              <p className="text-neutral-500">{t('Not run')}{check.reason ? ` — ${check.reason}` : ''}.</p>
            ) : (
              <>
                <p className="text-emerald-600">{t('Scored')}: {check.scored.length}{check.reason ? ` (${check.reason})` : ''}</p>
                {check.errors.length ? <p className="text-amber-600">{t('Errors')}: {check.errors.length} — {check.errors[0]?.error}</p> : null}
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ── scores management (board) ──────────────────────────────────────────────────────
function ScoresTab({ ai, templates }: { ai: PcAiConfig | null; templates: PcTemplate[] }) {
  const t = useT();
  const [actions, setActions] = useState<PcGovAction[] | null>(null);
  const [results, setResults] = useState<PcResult[] | null>(null);
  const [titles, setTitles] = useState<Record<string, { title: string | null; status: string }>>({});
  const [titlesLoading, setTitlesLoading] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // Which proposals have a score request in flight — tracked here (not in the row) so it survives the
  // row being closed and reopened, and the list auto-refreshes when the request lands.
  const [scoring, setScoring] = useState<Set<string>>(new Set());
  const markScoring = useCallback((id: string, on: boolean) => setScoring((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; }), []);

  const loadResults = useCallback(() => { api.results().then(setResults).catch(() => setResults([])); }, []);
  useEffect(() => { api.govActions(150).then(setActions).catch(() => setActions([])); loadResults(); }, [loadResults]);

  // Resolve the proposal titles (so the list shows which withdrawal is which), cached server-side.
  useEffect(() => {
    if (!actions || !actions.length) return;
    setTitlesLoading(true);
    api.govActionTitles(actions.map((a) => a.proposalId))
      .then((m) => setTitles((prev) => ({ ...prev, ...m })))
      .catch(() => {})
      .finally(() => setTitlesLoading(false));
  }, [actions]);

  const latest = new Map<string, PcResult>();
  for (const r of results ?? []) if (!latest.has(r.govActionId)) latest.set(r.govActionId, r);
  const activeTemplate = templates[0]; // newest active (api.templates orders createdAt desc)

  return (
    <div className="space-y-3">
      <h4 className="font-semibold">{t('Treasury Withdrawals')}</h4>
      {!ai?.configured ? <p className="text-xs text-amber-600">{t('Configure an AI key (AI configuration tab) before scoring.')}</p> : null}
      {!activeTemplate ? <p className="text-xs text-amber-600">{t('Add a template (Templates tab) before scoring.')}</p> : null}
      {titlesLoading ? <p className="text-xs text-neutral-500">{t('Resolving proposal titles…')}</p> : null}
      {actions === null ? (
        <p className="text-sm text-neutral-500">{t('Loading…')}</p>
      ) : actions.length === 0 ? (
        <p className="text-sm text-neutral-500">{t('No Treasury Withdrawal actions found.')}</p>
      ) : (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {actions.map((a) => {
            const res = latest.get(a.proposalId);
            const title = res?.govActionTitle || titles[a.proposalId]?.title || shortId(a.proposalId);
            return (
              <li key={a.proposalId} className="p-3 text-sm">
                <button onClick={() => setOpenId(openId === a.proposalId ? null : a.proposalId)} className="flex w-full items-center gap-3 text-left">
                  <ScoreIcon className="h-4 w-4 shrink-0 text-neutral-400" />
                  {res ? <ScorePair coverage={res.scorePct} framework={frameworkScore(res.questions)} vision={res.visionPct ?? frameworkScore(res.visionFindings ?? [])} /> : <span className="shrink-0 text-xs text-neutral-400">{t('not scored')}</span>}
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">{title}</span>
                      <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium capitalize ${statusStyle(a.status)}`}>{t(a.status)}</span>
                      {(() => { const tf = res?.templateFindings ?? []; const bt: 'middle' | 'large' | null = tf.some((f) => f.tier === 'large') ? 'large' : tf.some((f) => f.tier === 'middle') ? 'middle' : null; return bt ? <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${TIER_CHIP[bt]}`}>{bt}</span> : null; })()}
                      {scoring.has(a.proposalId) ? <span className="shrink-0 animate-pulse rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">{t('scoring…')}</span> : null}
                    </span>
                    {a.withdrawalAda != null ? <span className="mt-0.5 block text-sm font-semibold tabular-nums text-neutral-700 dark:text-neutral-200">{a.withdrawalAda.toLocaleString()} ₳ <span className="text-[11px] font-normal text-neutral-400">{t('requested')}</span></span> : null}
                    <span className="mt-0.5 block text-[11px] text-neutral-400">
                      {t('submitted')} {fmtTime(a.blockTime)}{res ? <> · {t('scored')} {fmtDate(res.createdAt)}</> : null}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {res ? <OutcomeTally findings={[...(res.templateFindings ?? []), ...res.questions, ...(res.visionFindings ?? [])]} /> : null}
                    <span className="text-sm text-neutral-500 dark:text-neutral-400">{openId === a.proposalId ? '▲' : '▼'}</span>
                  </span>
                </button>
                {openId === a.proposalId ? (
                  <ScoreRow action={a} result={res} templateId={activeTemplate?.id} framework={ai?.framework ?? null} canScore={!!ai?.configured && !!activeTemplate} onChanged={loadResults} scoring={scoring.has(a.proposalId)} onScoring={markScoring} />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ScoreRow({ action, result, templateId, framework, canScore, onChanged, scoring, onScoring }: {
  action: PcGovAction; result?: PcResult; templateId?: string; framework?: PcReviewFramework | null; canScore: boolean; onChanged: () => void;
  scoring: boolean; onScoring: (id: string, on: boolean) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fresh, setFresh] = useState<PcResult | null>(null);
  const [deleted, setDeleted] = useState(false);
  const [links, setLinks] = useState<string[]>([]);
  const [linkDraft, setLinkDraft] = useState('');

  const addLink = () => {
    const v = linkDraft.trim();
    if (!v) return;
    if (!/^https?:\/\//i.test(v)) { setErr(t('Enter a valid http(s) link.')); return; }
    if (links.length >= 10) { setErr(t('Up to 10 links.')); return; }
    setErr(null); setLinks((ls) => (ls.includes(v) ? ls : [...ls, v])); setLinkDraft('');
  };
  const run = async () => {
    if (!templateId) return;
    // Track the in-flight score at the PARENT (onScoring) too, so it survives this row being closed and
    // reopened: the request isn't bound to this component and keeps running, and a reopened row shows
    // "Scoring…" instead of an idle button you could click again (which would start a second score).
    setBusy(true); setErr(null); onScoring(action.proposalId, true);
    try { const r = await api.score(templateId, action.proposalId, links); setFresh(r); setDeleted(false); onChanged(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(false); onScoring(action.proposalId, false); }
  };
  const inProgress = busy || scoring;
  const del = async () => {
    const id = (fresh ?? result)?.id;
    if (!id) return;
    setBusy(true); setErr(null);
    try { await api.deleteResult(id); setFresh(null); setDeleted(true); onChanged(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'failed'); }
    finally { setBusy(false); }
  };

  const shown = deleted ? null : (fresh ?? result ?? null);
  return (
    <div className="mt-2 space-y-2">
      {err ? <div className="text-sm text-red-600">{err}</div> : null}
      <div>
        <p className="text-xs text-neutral-500">{t('Optional external links (GitHub repos get a code-quality read). Re-scoring replaces the current score.')}</p>
        {links.length ? (
          <ul className="mt-1 space-y-1">
            {links.map((l) => (
              <li key={l} className="flex items-center gap-2 text-xs">
                {/github\.com/i.test(l) ? <span className="shrink-0 rounded bg-neutral-200 px-1 text-[10px] text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300">GitHub</span> : null}
                <span className="truncate text-neutral-600 dark:text-neutral-300">{l}</span>
                <button type="button" onClick={() => setLinks((ls) => ls.filter((x) => x !== l))} className="shrink-0 text-red-600 hover:underline">{t('remove')}</button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="mt-1 flex gap-2">
          <input value={linkDraft} onChange={(e) => setLinkDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } }}
            placeholder="https://…" disabled={busy || links.length >= 10}
            className="flex-1 rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900" />
          <button type="button" onClick={addLink} disabled={busy || !linkDraft.trim() || links.length >= 10}
            className="rounded-md border border-neutral-300 px-3 py-1 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800">{t('Add link')}</button>
        </div>
      </div>
      <div className="flex gap-2">
        <button onClick={run} disabled={inProgress || !canScore}
          className="rounded-md bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
          {inProgress ? t('Scoring… (this can take a moment)') : shown ? t('Re-score') : t('SCORE')}
        </button>
        {shown ? (
          <button onClick={del} disabled={inProgress}
            className="rounded-md border border-rose-300 px-3 py-1.5 text-sm text-rose-700 hover:bg-rose-50 disabled:opacity-40 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950">
            {t('Delete score')}
          </button>
        ) : null}
      </div>
      {shown ? (
        <div className="space-y-2">
          <ResultCard r={shown} framework={framework} additionalFor={action.proposalId} manageAdditional />
          {shown.prompt || shown.response ? <ScoreLog prompt={shown.prompt ?? null} response={shown.response ?? null} /> : <ResultLogLoader id={shown.id} />}
        </div>
      ) : null}
      <ProposalDetail proposalId={action.proposalId} />
    </div>
  );
}
