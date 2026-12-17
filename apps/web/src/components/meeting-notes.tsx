'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  meetingNotesApi,
  groupsApi,
  type MeetingDocSummary,
  type MeetingDocDetail,
  type MeetingAttachment,
  type MeetingLabel,
  type AddAttachmentInput,
} from '@/lib/api';
import { useT } from '@/lib/prefs-context';
import { useUrlNav } from '@/lib/use-url-nav';
import { MarkdownEditor, Markdown } from './markdown';

// ── shared constants / helpers ─────────────────────────────────────────────────
// Selectable document types. (MINUTES was merged into "Meeting notes"; the label is kept below so any
// legacy value still renders, but it is no longer offered.)
const DOC_TYPES = ['MEETING_NOTES', 'REPORT', 'POLICY', 'OTHER'] as const;
const DOC_TYPE_LABEL: Record<string, string> = {
  MEETING_NOTES: 'Meeting notes',
  MINUTES: 'Meeting notes',
  REPORT: 'Report',
  POLICY: 'Policy',
  OTHER: 'Other',
};
const LABEL_COLORS = ['neutral', 'emerald', 'sky', 'violet', 'amber', 'rose'] as const;
const LABEL_COLOR_CLASS: Record<string, string> = {
  neutral: 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300',
  emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  sky: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  violet: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  rose: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
};
const field = 'w-full rounded-md border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900';

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('could not read file'));
    r.readAsDataURL(file);
  });
}
function isPdfAttachment(a: Pick<MeetingAttachment, 'mimeType' | 'fileName'>): boolean {
  return (a.mimeType ?? '').toLowerCase().includes('pdf') || /\.pdf(\?|#|$)/i.test(a.fileName ?? '');
}
function extractedIsMarkdown(a: Pick<MeetingAttachment, 'mimeType' | 'fileName' | 'sourceUrl' | 'extractedText'>): boolean {
  const name = (a.fileName ?? a.sourceUrl ?? '').toLowerCase();
  if (/\.(csv|tsv)(\?|#|$)/.test(name) || (a.mimeType ?? '').includes('csv')) return false;
  const s = a.extractedText ?? '';
  const heading = /^\s{0,3}#{1,6}\s/m.test(s);
  const bold = /\*\*[^*]+\*\*/.test(s);
  const list = /^\s{0,3}([-*+]|\d+\.)\s+\S/m.test(s);
  const table = /^\|.+\|/m.test(s);
  const link = /\[[^\]]+\]\([^)]+\)/.test(s);
  return heading || bold || list || table || link;
}

function LabelChip({ l }: { l: MeetingLabel }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${LABEL_COLOR_CLASS[l.color] ?? LABEL_COLOR_CLASS.neutral}`}>{l.name}</span>;
}
function TypeBadge({ type }: { type: string }) {
  const t = useT();
  return <span className="rounded-full bg-neutral-500/15 px-2 py-0.5 text-[11px] font-medium text-neutral-600 dark:text-neutral-300">{t(DOC_TYPE_LABEL[type] ?? type)}</span>;
}

// One attachment in a document: open a link, download a file, read its text, embed a PDF. `autoShow`
// opens the PDF on mount (the document's "display files inline" setting).
function MeetingAttachmentView({ docId, a, autoShow }: { docId: string; a: MeetingAttachment; autoShow?: boolean }) {
  const t = useT();
  const readable = !!a.extractedText?.trim();
  const isMarkdown = extractedIsMarkdown(a);
  const canEmbed = a.hasFile && isPdfAttachment(a);
  // Readers come here to read, not to click a link: show the formatted content straight away. (For an
  // embeddable PDF the embed is the content, so the extracted text stays collapsed behind a button.)
  const [showText, setShowText] = useState(readable && !canEmbed);
  const [raw, setRaw] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const download = async () => {
    const f = await meetingNotesApi.attachmentFile(docId, a.id);
    const el = document.createElement('a'); el.href = f.dataUrl; el.download = f.fileName || a.fileName || 'document'; el.click();
  };
  const openPdf = useCallback(async () => {
    setPdfBusy(true); setPdfError(null);
    try {
      const f = await meetingNotesApi.attachmentFile(docId, a.id);
      const blob = await (await fetch(f.dataUrl)).blob();
      setPdfUrl(URL.createObjectURL(blob));
    } catch { setPdfError(t('could not open the PDF')); }
    finally { setPdfBusy(false); }
  }, [docId, a.id, t]);
  const closePdf = () => setPdfUrl((u) => { if (u) URL.revokeObjectURL(u); return null; });
  // Android Chrome does not render a PDF inside an <iframe> (iOS Safari + desktop do), so offer a
  // "Open PDF" that opens it as a full page in a new tab — which Android's PDF viewer handles. Falls
  // back to a download if the new tab is blocked.
  const openInNewTab = async () => {
    setPdfBusy(true); setPdfError(null);
    try {
      const f = await meetingNotesApi.attachmentFile(docId, a.id);
      const blob = await (await fetch(f.dataUrl)).blob();
      const url = URL.createObjectURL(blob);
      const w = window.open(url, '_blank');
      if (!w) { const el = document.createElement('a'); el.href = url; el.download = f.fileName || a.fileName || 'document.pdf'; el.click(); }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch { setPdfError(t('could not open the PDF')); }
    finally { setPdfBusy(false); }
  };
  useEffect(() => {
    if (autoShow && canEmbed) void openPdf();
    return () => setPdfUrl((u) => { if (u) URL.revokeObjectURL(u); return null; });
  }, [autoShow, canEmbed, openPdf]);
  return (
    <li className="rounded-md border border-neutral-200 p-2 text-sm dark:border-neutral-800">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate">
          <span className="mr-1.5 rounded bg-neutral-100 px-1 text-[10px] font-semibold uppercase text-neutral-500 dark:bg-neutral-800">{a.source === 'LINK' ? t('link') : t('file')}</span>
          {a.source === 'LINK'
            ? <a href={a.sourceUrl ?? '#'} target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline dark:text-emerald-400">{a.title || a.sourceUrl}</a>
            : <span>{a.fileName || a.title}</span>}
          <span className={`ml-2 text-[11px] ${readable ? 'text-neutral-400' : 'text-amber-600'}`}>{readable ? `✓ ${t('readable here')}` : `· ${t('link only (not readable on our side)')}`}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {canEmbed ? (
            <button onClick={() => (pdfUrl ? closePdf() : void openPdf())} disabled={pdfBusy} className="text-xs text-emerald-700 hover:underline disabled:opacity-50 dark:text-emerald-400">
              {pdfBusy ? t('Opening…') : pdfUrl ? t('Hide PDF') : t('View PDF')}
            </button>
          ) : null}
          {canEmbed ? <button onClick={() => void openInNewTab()} disabled={pdfBusy} className="text-xs text-emerald-700 hover:underline disabled:opacity-50 dark:text-emerald-400">{t('Open PDF ↗')}</button> : null}
          {a.hasFile ? <button onClick={download} className="text-xs text-emerald-700 hover:underline dark:text-emerald-400">{t('Download')}</button> : null}
          {readable ? <button onClick={() => setShowText((v) => !v)} className="text-xs text-neutral-500 hover:underline">{showText ? t('Hide text') : t('View text')}</button> : null}
        </span>
      </div>
      {pdfError ? <p className="mt-2 text-xs text-amber-600">{pdfError}</p> : null}
      {pdfUrl ? (
        <div className="mt-2">
          <iframe src={pdfUrl} title={a.fileName || a.title || 'PDF'} className="h-[75vh] w-full rounded border border-neutral-200 dark:border-neutral-800" />
          <p className="mt-1 text-[11px] text-neutral-400">{t('Nothing above? Some phones can’t show a PDF inline — tap “Open PDF ↗” to view it in a new tab, or “Download”.')}</p>
        </div>
      ) : null}
      {showText && a.extractedText ? (
        <div className="mt-2">
          {isMarkdown ? (
            <div className="mb-1 text-right">
              <button onClick={() => setRaw((v) => !v)} className="text-[11px] text-neutral-400 hover:underline">{raw ? t('Show formatted') : t('Show raw text')}</button>
            </div>
          ) : null}
          {isMarkdown && !raw ? (
            <div className="prose prose-sm max-h-[80vh] max-w-none overflow-auto rounded bg-neutral-50 p-4 dark:prose-invert dark:bg-neutral-900">
              <Markdown>{a.extractedText}</Markdown>
            </div>
          ) : (
            <pre className="max-h-[80vh] overflow-auto whitespace-pre-wrap rounded bg-neutral-50 p-3 text-xs text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300">{a.extractedText}</pre>
          )}
        </div>
      ) : null}
    </li>
  );
}

// ── reader: the detail view ────────────────────────────────────────────────────
function MeetingDocDetailView({ id, onBack }: { id: string; onBack: () => void }) {
  const t = useT();
  const { get } = useUrlNav();
  const [doc, setDoc] = useState<MeetingDocDetail | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [copied, setCopied] = useState(false);
  // A public link to THIS document — anyone (even logged out) can open it. Built from the current view
  // (the Library's `meetingnotes`, or a group's `g:<key>:documents`) + the doc id.
  const copyLink = async () => {
    const view = get('view') || 'meetingnotes';
    // Encode the view so a group link's colons (g:key:documents) become %3A — chat apps then linkify
    // the whole URL instead of truncating it at the colon (seen on some Android clients).
    const url = `${window.location.origin}${window.location.pathname}?view=${encodeURIComponent(view)}&doc=${id}`;
    try { await navigator.clipboard.writeText(url); } catch { /* clipboard unavailable */ }
    setCopied(true); setTimeout(() => setCopied(false), 2500);
  };
  useEffect(() => {
    setDoc(null); setNotFound(false);
    meetingNotesApi.get(id).then(setDoc).catch(() => setNotFound(true));
  }, [id]);
  if (notFound) return <div><button onClick={onBack} className="mb-3 text-sm text-emerald-700 hover:underline dark:text-emerald-400">← {t('Back')}</button><p className="text-sm text-neutral-500">{t('Document not found.')}</p></div>;
  if (!doc) return <p className="text-sm text-neutral-500">{t('Loading…')}</p>;
  const hasBody = doc.bodyMd.trim().length > 0;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <button onClick={onBack} className="text-sm text-emerald-700 hover:underline dark:text-emerald-400">← {t('Back to documents')}</button>
        <button onClick={copyLink} className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-all ${copied ? 'border-emerald-500 bg-emerald-600 text-white' : 'border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'}`}>
          {copied ? `✓ ${t('Link copied to your clipboard')}` : t('Copy link to this document')}
        </button>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <TypeBadge type={doc.docType} />
        {doc.labels.map((l) => <LabelChip key={l.id} l={l} />)}
      </div>
      <h2 className="text-xl font-semibold">{doc.title}</h2>
      <div className="mb-4 mt-1 text-xs text-neutral-500">{t('Added')} {new Date(doc.createdAt).toLocaleDateString()}</div>
      {hasBody ? (
        <div className="prose prose-sm mb-4 max-w-none dark:prose-invert">
          <Markdown>{doc.bodyMd}</Markdown>
        </div>
      ) : null}
      {doc.attachments.length ? (
        <ul className="space-y-2">
          {doc.attachments.map((a) => <MeetingAttachmentView key={a.id} docId={doc.id} a={a} autoShow={doc.displayFilesInline} />)}
        </ul>
      ) : hasBody ? null : (
        <p className="text-sm text-neutral-500">{t('This document has no content yet.')}</p>
      )}
    </div>
  );
}

// ── reader: the list ───────────────────────────────────────────────────────────
export function MeetingNotes({ groupKey = '', heading, subtitle }: { groupKey?: string; heading?: string; subtitle?: string } = {}) {
  const t = useT();
  const { get, setParams } = useUrlNav();
  const selected = get('doc');
  const typeFilter = (get('mtype') as string) || 'all';
  const [docs, setDocs] = useState<MeetingDocSummary[] | null>(null);
  const [labelFilter, setLabelFilter] = useState<string | null>(null);

  useEffect(() => {
    setDocs(null);
    meetingNotesApi.list(typeFilter === 'all' ? undefined : typeFilter, groupKey).then(setDocs).catch(() => setDocs([]));
  }, [typeFilter, groupKey]);

  if (selected) return <div className="w-full"><MeetingDocDetailView id={selected} onBack={() => setParams({ doc: null })} /></div>;

  const shown = (docs ?? []).filter((d) => !labelFilter || d.labels.some((l) => l.id === labelFilter));
  // Labels present across the (type-filtered) documents — offered as quick filters.
  const labelsSeen = new Map<string, MeetingLabel>();
  (docs ?? []).forEach((d) => d.labels.forEach((l) => labelsSeen.set(l.id, l)));

  return (
    <div className="max-w-3xl">
      <h2 className="mb-1 text-lg font-semibold">{heading ?? t('Library')}</h2>
      <p className="mb-3 text-sm text-neutral-500">{subtitle ?? t('Other documents the Council keeps here — meeting notes, reports, policies and more. Documents the Council formally approves live under Rule Documents and Decisions.')}</p>

      <div className="mb-3 flex flex-wrap gap-1 border-b border-neutral-200 dark:border-neutral-700">
        {(['all', ...DOC_TYPES] as string[]).map((f) => (
          <button
            key={f}
            onClick={() => setParams({ mtype: f === 'all' ? null : f })}
            className={`px-3 py-1.5 text-sm ${typeFilter === f ? 'border-b-2 border-emerald-600 font-medium text-emerald-700 dark:text-emerald-400' : 'text-neutral-500 hover:text-neutral-700'}`}
          >
            {f === 'all' ? t('All') : t(DOC_TYPE_LABEL[f])}
          </button>
        ))}
      </div>

      {labelsSeen.size > 0 ? (
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          <button onClick={() => setLabelFilter(null)} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${!labelFilter ? 'bg-emerald-600 text-white' : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300'}`}>{t('All labels')}</button>
          {[...labelsSeen.values()].map((l) => (
            <button key={l.id} onClick={() => setLabelFilter((cur) => (cur === l.id ? null : l.id))} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${labelFilter === l.id ? 'ring-2 ring-emerald-500 ' : ''}${LABEL_COLOR_CLASS[l.color] ?? LABEL_COLOR_CLASS.neutral}`}>{l.name}</button>
          ))}
        </div>
      ) : null}

      {docs === null ? (
        <p className="text-sm text-neutral-500">{t('Loading…')}</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-neutral-500">{t('No documents yet.')}</p>
      ) : (
        <div className="space-y-2">
          {shown.map((d) => (
            <button
              key={d.id}
              onClick={() => setParams({ doc: d.id })}
              className="block w-full rounded-lg border border-neutral-200 bg-white p-3 text-left transition hover:shadow-sm dark:border-neutral-700 dark:bg-neutral-900"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-medium">{d.title}</span>
                <span className="shrink-0 text-xs text-neutral-400 tabular-nums">{new Date(d.createdAt).toLocaleDateString()}</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <TypeBadge type={d.docType} />
                {d.labels.map((l) => <LabelChip key={l.id} l={l} />)}
                {d.attachmentCount > 0 ? <span className="text-[11px] text-neutral-400">{d.attachmentCount} {d.attachmentCount === 1 ? t('file/link') : t('files/links')}</span> : null}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── board: label manager ───────────────────────────────────────────────────────
function LabelManager({ labels, reload, groupKey = '' }: { labels: MeetingLabel[]; reload: () => void; groupKey?: string }) {
  const t = useT();
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>('neutral');
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('neutral');
  const [err, setErr] = useState<string | null>(null);

  const add = async () => {
    setErr(null);
    try { await meetingNotesApi.createLabel({ groupKey, name: name.trim(), color }); setName(''); setColor('neutral'); reload(); }
    catch (e) { setErr(e instanceof Error ? e.message : t('could not save the label')); }
  };
  const startEdit = (l: MeetingLabel) => { setEditing(l.id); setEditName(l.name); setEditColor(l.color); setErr(null); };
  const saveEdit = async () => {
    if (!editing) return;
    setErr(null);
    try { await meetingNotesApi.updateLabel(editing, { name: editName.trim(), color: editColor }); setEditing(null); reload(); }
    catch (e) { setErr(e instanceof Error ? e.message : t('could not save the label')); }
  };
  const del = async (id: string) => {
    if (!confirm(t('Delete this label? It will be removed from all documents.'))) return;
    await meetingNotesApi.deleteLabel(id); reload();
  };
  const ColorPicker = ({ value, onChange }: { value: string; onChange: (c: string) => void }) => (
    <div className="flex items-center gap-1">
      {LABEL_COLORS.map((c) => (
        <button key={c} type="button" onClick={() => onChange(c)} title={c}
          className={`h-5 w-5 rounded-full ${LABEL_COLOR_CLASS[c]} ${value === c ? 'ring-2 ring-emerald-500 ring-offset-1 dark:ring-offset-neutral-900' : ''}`} />
      ))}
    </div>
  );

  return (
    <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
      <h3 className="mb-2 text-sm font-semibold">{t('Labels')}</h3>
      <p className="mb-3 text-xs text-neutral-500">{t('Create labels, then apply them to documents when you upload or edit them.')}</p>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <div>
          <label className="mb-1 block text-xs text-neutral-500">{t('New label')}</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('e.g. Q4 2026')} className={`${field} w-48`} />
        </div>
        <ColorPicker value={color} onChange={setColor} />
        <button onClick={add} disabled={!name.trim()} className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">{t('Add label')}</button>
      </div>
      {err ? <p className="mb-2 text-xs text-amber-600">{err}</p> : null}
      {labels.length === 0 ? (
        <p className="text-xs text-neutral-400">{t('No labels yet.')}</p>
      ) : (
        <ul className="space-y-1.5">
          {labels.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2">
              {editing === l.id ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <input value={editName} onChange={(e) => setEditName(e.target.value)} className={`${field} w-40`} />
                    <ColorPicker value={editColor} onChange={setEditColor} />
                  </div>
                  <span className="flex shrink-0 gap-2">
                    <button onClick={saveEdit} className="text-xs text-emerald-700 hover:underline dark:text-emerald-400">{t('Save')}</button>
                    <button onClick={() => setEditing(null)} className="text-xs text-neutral-500 hover:underline">{t('Cancel')}</button>
                  </span>
                </>
              ) : (
                <>
                  <LabelChip l={l} />
                  <span className="flex shrink-0 gap-2">
                    <button onClick={() => startEdit(l)} className="text-xs text-neutral-500 hover:underline">{t('Edit')}</button>
                    <button onClick={() => del(l.id)} className="text-xs text-red-600 hover:underline">{t('Delete')}</button>
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── board: document editor (new or edit) ───────────────────────────────────────
type PendingAtt = AddAttachmentInput & { note?: string; ok?: boolean; previewText?: string };

// Preview of a not-yet-saved attachment (new-document flow) — rendered straight from the local
// upload / probe so the board can confirm what was added and how it will look, before saving. PDFs
// embed from the uploaded data; links show the text we could read.
function PendingAttachmentPreview({ a }: { a: PendingAtt }) {
  const t = useT();
  const isPdf = a.source === 'UPLOAD' && (/\.pdf(\?|#|$)/i.test(a.fileName ?? '') || (a.dataUrl ?? '').startsWith('data:application/pdf'));
  const isMd = extractedIsMarkdown({ extractedText: a.previewText ?? '', fileName: null, sourceUrl: a.url ?? null, mimeType: null });
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [showText, setShowText] = useState(a.source === 'LINK' && !!a.previewText);
  const [raw, setRaw] = useState(false);
  useEffect(() => {
    let revoked = false;
    if (isPdf && a.dataUrl) {
      (async () => {
        try { const blob = await (await fetch(a.dataUrl!)).blob(); if (!revoked) setPdfUrl(URL.createObjectURL(blob)); } catch { /* ignore */ }
      })();
    }
    return () => { revoked = true; setPdfUrl((u) => { if (u) URL.revokeObjectURL(u); return null; }); };
  }, [isPdf, a.dataUrl]);
  return (
    <li className="rounded-md border border-neutral-200 p-2 text-sm dark:border-neutral-800">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate">
          <span className="mr-1.5 rounded bg-neutral-100 px-1 text-[10px] font-semibold uppercase text-neutral-500 dark:bg-neutral-800">{a.source === 'LINK' ? t('link') : t('file')}</span>
          {a.source === 'LINK'
            ? <a href={a.url ?? '#'} target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline dark:text-emerald-400">{a.url}</a>
            : <span>{a.fileName}</span>}
          <span className={`ml-2 text-[11px] ${a.ok ? 'text-neutral-400' : 'text-amber-600'}`}>{a.note}</span>
        </span>
        {a.source === 'LINK' && a.previewText ? (
          <button onClick={() => setShowText((v) => !v)} className="shrink-0 text-xs text-neutral-500 hover:underline">{showText ? t('Hide text') : t('View text')}</button>
        ) : null}
      </div>
      {pdfUrl ? (
        <div className="mt-2"><iframe src={pdfUrl} title={a.fileName || 'PDF'} className="h-[60vh] w-full rounded border border-neutral-200 dark:border-neutral-800" /></div>
      ) : null}
      {a.source === 'UPLOAD' && !isPdf ? (
        <p className="mt-2 text-xs text-neutral-400">{t('Readers can download this file. Its text is read on the platform once you save.')}</p>
      ) : null}
      {a.source === 'LINK' && showText && a.previewText ? (
        <div className="mt-2">
          {isMd ? (
            <div className="mb-1 text-right"><button onClick={() => setRaw((v) => !v)} className="text-[11px] text-neutral-400 hover:underline">{raw ? t('Show formatted') : t('Show raw text')}</button></div>
          ) : null}
          {isMd && !raw ? (
            <div className="prose prose-sm max-h-[70vh] max-w-none overflow-auto rounded bg-neutral-50 p-3 dark:prose-invert dark:bg-neutral-900"><Markdown>{a.previewText}</Markdown></div>
          ) : (
            <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap rounded bg-neutral-50 p-2 text-xs text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300">{a.previewText}</pre>
          )}
          <p className="mt-1 text-[11px] text-neutral-400">{t('Preview of the start of the document; readers see the full text once you save.')}</p>
        </div>
      ) : null}
    </li>
  );
}

// A live preview of how the document will read for everyone — shown on the left of the editor.
function PreviewPane({ editId, title, docType, labels, bodyMd, displayInline, saved, pending }: {
  editId: string | null; title: string; docType: string; labels: MeetingLabel[]; bodyMd: string; displayInline: boolean; saved: MeetingAttachment[]; pending: PendingAtt[];
}) {
  const t = useT();
  const hasBody = bodyMd.trim().length > 0;
  const hasAttachments = editId ? saved.length > 0 : pending.length > 0;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <TypeBadge type={docType} />
        {labels.map((l) => <LabelChip key={l.id} l={l} />)}
      </div>
      <h2 className="text-xl font-semibold">{title.trim() || <span className="text-neutral-400">{t('Untitled document')}</span>}</h2>
      <div className="mb-4 mt-1 text-xs text-neutral-500">{t('Added')} {new Date().toLocaleDateString()}</div>
      {hasBody ? (
        <div className="prose prose-sm mb-4 max-w-none dark:prose-invert"><Markdown>{bodyMd}</Markdown></div>
      ) : null}
      {hasAttachments ? (
        <ul className="space-y-2">
          {editId
            ? saved.map((a) => <MeetingAttachmentView key={a.id} docId={editId} a={a} autoShow={displayInline} />)
            : pending.map((a, i) => <PendingAttachmentPreview key={i} a={a} />)}
        </ul>
      ) : hasBody ? null : (
        <p className="text-sm text-neutral-400">{t('Add a file or link (or write a note) to see it here.')}</p>
      )}
    </div>
  );
}

function DocEditor({ editId, allLabels, onDone, onCancel, groupKey = '' }: { editId: string | null; allLabels: MeetingLabel[]; onDone: () => void; onCancel: () => void; groupKey?: string }) {
  const t = useT();
  const [title, setTitle] = useState('');
  const [docType, setDocType] = useState<string>('MEETING_NOTES');
  const [bodyMd, setBodyMd] = useState('');
  const [displayInline, setDisplayInline] = useState(true);
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(editId === null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // New-doc: attachments accumulate locally and go out on create. Edit: live server state.
  const [pending, setPending] = useState<PendingAtt[]>([]);
  const [saved, setSaved] = useState<MeetingAttachment[]>([]);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);

  useEffect(() => {
    if (!editId) return;
    meetingNotesApi.get(editId).then((d) => {
      setTitle(d.title); setDocType(d.docType); setBodyMd(d.bodyMd); setDisplayInline(d.displayFilesInline);
      setLabelIds(d.labels.map((l) => l.id)); setSaved(d.attachments); setLoaded(true);
    }).catch(() => { setErr(t('could not load the document')); setLoaded(true); });
  }, [editId, t]);

  const toggleLabel = (id: string) => setLabelIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  // link
  const addLink = async () => {
    const url = linkUrl.trim();
    if (!/^https?:\/\//i.test(url)) { setErr(t('enter a valid http(s) link')); return; }
    setErr(null); setLinkBusy(true);
    try {
      const p = await meetingNotesApi.probeLink(url);
      const note = p.ok ? `✓ ${t('readable')} (${p.chars.toLocaleString()} ${t('chars')})` : `✗ ${p.note ?? t('could not read')}`;
      if (editId) { const d = await meetingNotesApi.addAttachment(editId, { source: 'LINK', url }); setSaved(d.attachments); }
      else setPending((xs) => [...xs, { source: 'LINK', url, note, ok: p.ok, previewText: p.preview }]);
      setLinkUrl('');
    } catch (e) { setErr(e instanceof Error ? e.message : t('could not add the link')); }
    finally { setLinkBusy(false); }
  };
  const addFile = async (file: File) => {
    setErr(null);
    try {
      const dataUrl = await fileToDataUrl(file);
      if (editId) { const d = await meetingNotesApi.addAttachment(editId, { source: 'UPLOAD', dataUrl, fileName: file.name }); setSaved(d.attachments); }
      else setPending((xs) => [...xs, { source: 'UPLOAD', dataUrl, fileName: file.name, note: `✓ ${file.name}`, ok: true }]);
    } catch (e) { setErr(e instanceof Error ? e.message : t('could not add the file')); }
  };
  const removePending = (i: number) => setPending((xs) => xs.filter((_, j) => j !== i));
  const removeSaved = async (attId: string) => { if (!editId) return; const d = await meetingNotesApi.removeAttachment(editId, attId); setSaved(d.attachments); };

  const save = async () => {
    if (!title.trim()) { setErr(t('a title is required')); return; }
    setErr(null); setSaving(true);
    try {
      if (editId) {
        await meetingNotesApi.update(editId, { title: title.trim(), docType, bodyMd, displayFilesInline: displayInline, labelIds });
      } else {
        const attachments: AddAttachmentInput[] = pending.map((a) => ({ source: a.source, url: a.url, title: a.title, dataUrl: a.dataUrl, fileName: a.fileName }));
        await meetingNotesApi.create({ groupKey, title: title.trim(), docType, bodyMd, displayFilesInline: displayInline, attachments, labelIds });
      }
      onDone();
    } catch (e) { setErr(e instanceof Error ? e.message : t('could not save the document')); }
    finally { setSaving(false); }
  };

  if (!loaded) return <p className="text-sm text-neutral-500">{t('Loading…')}</p>;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{editId ? t('Edit document') : t('New document')}</h3>
        <button onClick={onCancel} className="text-xs text-neutral-500 hover:underline">{t('Cancel')}</button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* LEFT — live preview of how the document will read for everyone. */}
        <div className="order-last lg:order-first">
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">{t('Preview — what readers see')}</div>
          <div className="rounded-lg border border-neutral-200 bg-neutral-50/50 p-4 dark:border-neutral-800 dark:bg-neutral-900/30">
            <PreviewPane editId={editId} title={title} docType={docType} labels={allLabels.filter((l) => labelIds.includes(l.id))} bodyMd={bodyMd} displayInline={displayInline} saved={saved} pending={pending} />
          </div>
        </div>

        {/* RIGHT — the form. */}
        <div className="order-first space-y-3 lg:order-none">
          <div className="flex flex-wrap gap-3">
            <div className="min-w-[12rem] flex-1">
              <label className="mb-1 block text-xs text-neutral-500">{t('Title')}</label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} className={field} placeholder={t('e.g. Council meeting — 9 Dec 2026')} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-neutral-500">{t('Type')}</label>
              <select value={docType} onChange={(e) => setDocType(e.target.value)} className={field}>
                {DOC_TYPES.map((ty) => <option key={ty} value={ty}>{t(DOC_TYPE_LABEL[ty])}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-neutral-500">{t('Labels')}</label>
            {allLabels.length === 0 ? (
              <p className="text-xs text-neutral-400">{t('No labels yet — create some above.')}</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {allLabels.map((l) => (
                  <button key={l.id} type="button" onClick={() => toggleLabel(l.id)}
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${labelIds.includes(l.id) ? 'ring-2 ring-emerald-500 ' : 'opacity-60 '}${LABEL_COLOR_CLASS[l.color] ?? LABEL_COLOR_CLASS.neutral}`}>
                    {l.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs text-neutral-500">{t('Documents (files / links)')}</label>
            <p className="mb-2 text-xs text-neutral-400">{t('Upload a file from your computer (PDF, docx…), or add a link (e.g. a shared Google Doc). Links are read on our side so the text shows on the platform. Everything you add appears in the preview on the left.')}</p>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://docs.google.com/…" className={`${field} w-64`} />
              <button onClick={addLink} disabled={linkBusy || !linkUrl.trim()} className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800">{linkBusy ? t('Checking…') : t('Add link')}</button>
              <label className="cursor-pointer rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">
                {t('Upload file')}
                <input type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void addFile(f); e.currentTarget.value = ''; }} />
              </label>
            </div>
            {/* new-doc pending list */}
            {!editId && pending.length > 0 ? (
              <ul className="space-y-1">
                {pending.map((a, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 rounded border border-neutral-200 px-2 py-1 text-xs dark:border-neutral-800">
                    <span className="min-w-0 truncate"><span className="mr-1.5 rounded bg-neutral-100 px-1 text-[10px] font-semibold uppercase text-neutral-500 dark:bg-neutral-800">{a.source === 'LINK' ? t('link') : t('file')}</span>{a.source === 'LINK' ? a.url : a.fileName} <span className={`ml-1 ${a.ok ? 'text-neutral-400' : 'text-amber-600'}`}>{a.note}</span></span>
                    <button onClick={() => removePending(i)} className="shrink-0 text-red-600 hover:underline">{t('Remove')}</button>
                  </li>
                ))}
              </ul>
            ) : null}
            {/* edit-doc saved list */}
            {editId && saved.length > 0 ? (
              <ul className="space-y-1">
                {saved.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 rounded border border-neutral-200 px-2 py-1 text-xs dark:border-neutral-800">
                    <span className="min-w-0 truncate"><span className="mr-1.5 rounded bg-neutral-100 px-1 text-[10px] font-semibold uppercase text-neutral-500 dark:bg-neutral-800">{a.source === 'LINK' ? t('link') : t('file')}</span>{a.source === 'LINK' ? (a.title || a.sourceUrl) : (a.fileName || a.title)}</span>
                    <button onClick={() => void removeSaved(a.id)} className="shrink-0 text-red-600 hover:underline">{t('Remove')}</button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={displayInline} onChange={(e) => setDisplayInline(e.target.checked)} className="mt-0.5" />
            <span>
              {t('Show attached PDFs right on the page')}
              <span className="mt-0.5 block text-xs text-neutral-400">{t('On: readers see attached PDFs embedded in the page. Off: they get a “View PDF” button. Uploaded files can always be downloaded in their original format.')}</span>
            </span>
          </label>

          <div>
            <MarkdownEditor value={bodyMd} onChange={setBodyMd} title={t('Note (optional)')} minRows={4} placeholder={t('Optional notes shown above the documents…')} />
          </div>

          {err ? <p className="text-xs text-amber-600">{err}</p> : null}
          <div className="flex gap-2">
            <button onClick={save} disabled={saving || !title.trim()} className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">{saving ? t('Saving…') : editId ? t('Save changes') : t('Create document')}</button>
            <button onClick={onCancel} className="rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">{t('Cancel')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── board: the management screen (under Request formatter) ──────────────────────
export function MeetingNotesAdmin({ groupKey = '', heading, subtitle }: { groupKey?: string; heading?: string; subtitle?: string } = {}) {
  const t = useT();
  const [labels, setLabels] = useState<MeetingLabel[]>([]);
  const [docs, setDocs] = useState<MeetingDocSummary[] | null>(null);
  const [editor, setEditor] = useState<{ id: string | null } | null>(null);

  const reloadLabels = useCallback(() => { meetingNotesApi.labels(groupKey).then(setLabels).catch(() => setLabels([])); }, [groupKey]);
  const reloadDocs = useCallback(() => { setDocs(null); meetingNotesApi.list(undefined, groupKey).then(setDocs).catch(() => setDocs([])); }, [groupKey]);
  useEffect(() => { reloadLabels(); reloadDocs(); }, [reloadLabels, reloadDocs]);

  const del = async (id: string) => {
    if (!confirm(t('Delete this document? This cannot be undone.'))) return;
    await meetingNotesApi.remove(id); reloadDocs();
  };

  return (
    <div className="w-full space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{heading ?? t('Library (other documents)')}</h2>
        <p className="mt-1 text-sm text-neutral-500">{subtitle ?? t('Upload and manage documents everyone can read, and the labels used to organise them. For documents the Council formally approves, use Rule Documents or Decisions instead.')}</p>
      </div>

      <LabelManager labels={labels} reload={reloadLabels} groupKey={groupKey} />

      <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">{t('Documents')}</h3>
          {!editor ? (
            <button onClick={() => setEditor({ id: null })} className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700">+ {t('New document')}</button>
          ) : null}
        </div>

        {editor ? (
          <DocEditor
            editId={editor.id}
            allLabels={labels}
            groupKey={groupKey}
            onDone={() => { setEditor(null); reloadDocs(); }}
            onCancel={() => setEditor(null)}
          />
        ) : docs === null ? (
          <p className="text-sm text-neutral-500">{t('Loading…')}</p>
        ) : docs.length === 0 ? (
          <p className="text-sm text-neutral-500">{t('No documents yet.')}</p>
        ) : (
          <div className="space-y-2">
            {docs.map((d) => (
              <div key={d.id} className="flex items-start justify-between gap-2 rounded-lg border border-neutral-200 p-3 dark:border-neutral-700">
                <div className="min-w-0">
                  <div className="truncate font-medium">{d.title}</div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <TypeBadge type={d.docType} />
                    {d.labels.map((l) => <LabelChip key={l.id} l={l} />)}
                    <span className="text-[11px] text-neutral-400">{new Date(d.createdAt).toLocaleDateString()}{d.attachmentCount > 0 ? ` · ${d.attachmentCount} ${d.attachmentCount === 1 ? t('file/link') : t('files/links')}` : ''}</span>
                  </div>
                </div>
                <span className="flex shrink-0 gap-2">
                  <button onClick={() => setEditor({ id: d.id })} className="text-xs text-emerald-700 hover:underline dark:text-emerald-400">{t('Edit')}</button>
                  <button onClick={() => void del(d.id)} className="text-xs text-red-600 hover:underline">{t('Delete')}</button>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── group-scoped "Documents" (e.g. OG) — reuses the Library surfaces with a group scope ──────────
// Reader mode: anyone can read a group's documents. Manage mode: only ADMITTED members of the group
// (the backend enforces it too; this just hides the forms from non-members on a direct link).
export function GroupDocuments({ groupKey, manage = false }: { groupKey: string; manage?: boolean }) {
  const t = useT();
  const [canManage, setCanManage] = useState<boolean | null>(manage ? null : false);
  useEffect(() => {
    if (!manage) return;
    setCanManage(null);
    groupsApi.membership(groupKey).then((r) => setCanManage(r.membership?.status === 'ADMITTED')).catch(() => setCanManage(false));
  }, [manage, groupKey]);

  if (!manage) {
    return <MeetingNotes groupKey={groupKey} heading={t('Documents')} subtitle={t('Documents shared by this group — reports, notes, policies and more.')} />;
  }
  if (canManage === null) return <p className="text-sm text-neutral-500">{t('Loading…')}</p>;
  if (!canManage) return <p className="max-w-3xl text-sm text-neutral-500">{t('Only members of this group can manage its documents.')}</p>;
  return (
    <MeetingNotesAdmin
      groupKey={groupKey}
      heading={t('Document manage')}
      subtitle={t('Upload and manage this group’s documents (any member can), and the labels used to organise them.')}
    />
  );
}
