'use client';

import { useEffect, useState } from 'react';
import { governanceApi, requestsApi, subcategoriesApi, type EntryTestResult, type GovParam, type RequestTypeView, type Subcategory } from '@/lib/api';
import { invalidateConfig } from '@/lib/explorer';
import { invalidateSubcategories } from '@/lib/subcategories';
import { useT } from '@/lib/prefs-context';

const EXPLORER_OPTIONS = ['cardanoscan', 'cexplorer', 'adastat'];

// §15/§20 — multisig signing ceremony. 1-Phase (default) needs a wallet that signs
// native-script txs without being named in the body (Eternl); 2-Phase is the
// universal CIP-30 backup.
const SIGNING_PROCESS_OPTIONS = [
  { value: '1_PHASE', label: '1-Phase (default — requires Eternl wallet)' },
  { value: '2_PHASE', label: '2-Phase (backup — any CIP-30 wallet)' },
];

// Params that are stored + editable but not yet read by any feature (the feature
// itself isn't built). Shown with a "not yet wired" note so the board isn't misled.
const NOT_YET_WIRED: Record<string, string> = {};

// §14.1 — each entry-gate param is governed by a switch; when the switch is off the
// param is shadowed/disabled (not applied), so it's clear which switch controls what.
const CONTROLLED_BY: Record<string, string> = {
  MIN_OWN_VOTING_POWER_ADA: 'ENTRY_REQUIRE_VOTING_POWER',
  MIN_DELEGATORS: 'ENTRY_REQUIRE_VOTING_POWER',
  MIN_DELEGATOR_STAKE_ADA: 'ENTRY_REQUIRE_VOTING_POWER',
  MINIMUM_VOTES_CASTED: 'ENTRY_REQUIRE_ACTIVITY',
  MINIMUM_DREP_ACTIVITY: 'ENTRY_REQUIRE_ACTIVITY',
  ONLY_VOTES_WITH_RATIONALE: 'ENTRY_REQUIRE_ACTIVITY',
};

/** §6/§28 — board edits platform governance parameters. */
export function GovernanceSetup() {
  const t = useT();
  const [params, setParams] = useState<GovParam[] | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    governanceApi
      .list()
      .then((p) => {
        setParams(p);
        setEdits(Object.fromEntries(p.map((x) => [x.key, String(x.value)])));
      })
      .catch((e) => setError(e instanceof Error ? e.message : t('failed')));
  useEffect(() => {
    load();
  }, []);

  const save = async (p: GovParam) => {
    setError(null);
    setMsg(null);
    setBusy(p.key);
    try {
      const raw = edits[p.key];
      const value = p.type === 'boolean' ? raw === 'true' : p.type === 'number' ? Number(raw) : raw;
      await governanceApi.update(p.key, value);
      setMsg(`${t('Saved')} ${p.key}.`);
      // Explorer change → re-resolve all on-chain links live (no refresh needed).
      if (p.key.startsWith('CARDANO_EXPLORER')) invalidateConfig();
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('failed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">{t('Platform setup')}</h2>
        <p className="text-sm text-neutral-500">
          {t('Governance parameters (§6/§28). Changes apply to subsequent actions; defaults shown for reference.')}
        </p>
      </div>
      {error ? <div className="text-sm text-red-600">{error}</div> : null}
      {msg ? <div className="text-sm text-emerald-600">{msg}</div> : null}

      {/* §18 — the anchor hot wallet is managed by platform admins in the admin area, not here. */}
      <p className="text-xs text-neutral-500">
        {t('Platform wallets (the anchor hot wallet + treasury) are managed by platform administrators in the admin area — DReps and the board don’t handle the hot-wallet key.')}
      </p>
      {!params ? (
        <p className="text-sm text-neutral-500">{t('Loading…')}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500 dark:bg-neutral-900">
              <tr>
                <th className="px-3 py-2">{t('Parameter')}</th>
                <th className="px-3 py-2">{t('New value')}</th>
                <th className="px-3 py-2">{t('Saved')}</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {params.map((p) => {
                const dirty = edits[p.key] !== String(p.value);
                const ctrlKey = CONTROLLED_BY[p.key];
                // A controlled param is shadowed when its switch is currently off (live, from edits).
                const gatedOff = !!ctrlKey && edits[ctrlKey] !== 'true';
                const isSwitch = p.key.startsWith('ENTRY_REQUIRE_');
                const inputCls = 'w-40 rounded-md border border-neutral-300 px-2 py-1 text-sm disabled:bg-neutral-100 disabled:text-neutral-400 dark:border-neutral-700 dark:bg-neutral-900 dark:disabled:bg-neutral-800';
                return (
                  <tr
                    key={p.key}
                    className={`border-t border-neutral-200 align-top dark:border-neutral-800 ${
                      ctrlKey ? 'border-l-2 border-l-emerald-300 dark:border-l-emerald-800' : ''
                    } ${gatedOff ? 'opacity-40' : ''} ${isSwitch ? 'bg-emerald-50/40 dark:bg-emerald-950/20' : ''}`}
                  >
                    <td className="px-3 py-1.5">
                      <div className="font-mono text-xs">{ctrlKey ? '↳ ' : ''}{p.key}{isSwitch ? ' (switch)' : ''}</div>
                      {p.description ? (
                        <div className="mt-0.5 max-w-xs text-xs font-normal text-neutral-500">{p.description}</div>
                      ) : null}
                      {ctrlKey ? (
                        <div className="mt-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                          {gatedOff ? `${t('not applied — enable')} ${ctrlKey}` : `${t('applied')} (${ctrlKey} ${t('on')})`}
                        </div>
                      ) : null}
                      {NOT_YET_WIRED[p.key] ? (
                        <div className="mt-0.5 text-[10px] font-medium text-amber-600" title={t('Saved, but no feature reads this value yet.')}>
                          ⏳ {t('not yet wired —')} {NOT_YET_WIRED[p.key]}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-1.5">
                      {p.type === 'boolean' ? (
                        <select
                          value={edits[p.key] ?? 'false'}
                          onChange={(e) => setEdits((s) => ({ ...s, [p.key]: e.target.value }))}
                          disabled={gatedOff}
                          className={inputCls}
                        >
                          <option value="true">{t('Enabled')}</option>
                          <option value="false">{t('Disabled')}</option>
                        </select>
                      ) : p.key === 'TX_SIGNING_PROCESS' ? (
                        <div>
                          <select
                            value={edits[p.key] ?? '1_PHASE'}
                            onChange={(e) => setEdits((s) => ({ ...s, [p.key]: e.target.value }))}
                            className={inputCls + ' w-auto'}
                          >
                            {SIGNING_PROCESS_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>{t(o.label)}</option>
                            ))}
                          </select>
                          <div className="mt-0.5 max-w-xs text-[10px] text-neutral-500">
                            {t('1-Phase (default): every board member signs once — requires the')} <strong>Eternl</strong> {t('wallet.')}
                            {' '}{t('If a member’s wallet can’t sign, switch to 2-Phase (the backup — works with any CIP-30 wallet).')}
                          </div>
                        </div>
                      ) : p.key === 'CARDANO_EXPLORER' ? (
                        <select
                          value={edits[p.key] ?? ''}
                          onChange={(e) => setEdits((s) => ({ ...s, [p.key]: e.target.value }))}
                          className={inputCls}
                        >
                          {EXPLORER_OPTIONS.map((o) => (
                            <option key={o} value={o}>{o}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          value={edits[p.key] ?? ''}
                          onChange={(e) => setEdits((s) => ({ ...s, [p.key]: e.target.value }))}
                          inputMode={p.type === 'number' ? 'decimal' : 'text'}
                          disabled={gatedOff}
                          className={inputCls}
                        />
                      )}
                    </td>
                    {/* Current SAVED value (updates after Save), with the default as a hint. */}
                    <td className="px-3 py-1.5 text-xs">
                      <span className="font-medium text-neutral-700 dark:text-neutral-300">
                        {p.type === 'boolean' ? (p.value ? t('Enabled') : t('Disabled')) : String(p.value)}
                      </span>
                      <span className="ml-1 text-neutral-400">
                        ({t('default')} {p.type === 'boolean' ? (p.default ? t('Enabled') : t('Disabled')) : String(p.default)})
                      </span>
                    </td>
                    <td className="px-3 py-1.5">
                      <button
                        onClick={() => save(p)}
                        disabled={busy === p.key || !dirty || gatedOff}
                        className="rounded-md border border-emerald-500 px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950"
                      >
                        {busy === p.key ? t('Saving…') : t('Save')}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <EntryGatingTester />
      <RequestTypesManager />
      <SubcategoryManager />
    </div>
  );
}

// §14.1 — board tester: type a DRep ID (and optionally its own stake address) and VERIFY whether that
// DRep would pass the on-chain entry gates as currently SAVED. Sits right under the parameter table so
// the board can set the gates above, then check a concrete DRep against them.
function EntryGatingTester() {
  const t = useT();
  const [drepId, setDrepId] = useState('');
  const [stake, setStake] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<EntryTestResult | null>(null);

  const verify = async () => {
    setBusy(true);
    setErr(null);
    setRes(null);
    try {
      setRes(await governanceApi.entryTest(drepId.trim(), stake.trim() || undefined));
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 pt-4">
      <div>
        <h3 className="font-semibold">{t('Entry eligibility tester')}</h3>
        <p className="text-sm text-neutral-500">
          {t('Check whether a specific DRep would be allowed to join the Council under the entry gates above. Save your changes first — the test uses the currently saved values. Enter a DRep ID and click Verify.')}
        </p>
      </div>
      {err ? <div className="text-sm text-red-600">{err}</div> : null}
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs">
          <span className="mb-0.5 block text-neutral-500">{t('DRep ID')}</span>
          <input
            value={drepId}
            onChange={(e) => setDrepId(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && drepId.trim()) verify(); }}
            placeholder="drep1… / 56-hex key hash"
            className="w-96 max-w-full rounded-md border border-neutral-300 px-2 py-1 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900"
          />
        </label>
        <label className="text-xs">
          <span className="mb-0.5 block text-neutral-500">{t('Stake address (optional — enables the own-voting-power check)')}</span>
          <input
            value={stake}
            onChange={(e) => setStake(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && drepId.trim()) verify(); }}
            placeholder="stake1…"
            className="w-96 max-w-full rounded-md border border-neutral-300 px-2 py-1 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900"
          />
        </label>
        <button
          type="button"
          onClick={verify}
          disabled={busy || !drepId.trim()}
          className="rounded-md border border-emerald-500 px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950"
        >
          {busy ? t('Verifying…') : t('Verify')}
        </button>
      </div>

      {res ? (
        <div className="space-y-2">
          {/* On-chain DRep identity (CIP-119), for confirmation that the right DRep was looked up. */}
          <div className="flex items-center gap-2">
            {res.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={res.image}
                alt=""
                className="h-9 w-9 shrink-0 rounded-full object-cover"
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-dashed border-neutral-300 text-[10px] text-neutral-400 dark:border-neutral-700">
                {t('DRep')}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-sm font-medium">{res.name || t('(no on-chain name set)')}</div>
              <div className="truncate font-mono text-[10px] text-neutral-500">{res.drepId}</div>
            </div>
          </div>

          {/* Gating off → still show how the DRep would measure against the saved gates (a what-if),
              prefaced by a note that no gate is live right now. Gating on → the result is the live check. */}
          {res.hypothetical ? (
            <div className="rounded-md border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-800 dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-200">
              {t('Entry gating is currently off, so every registered DRep can join right now. Below is how this DRep would measure against the gates you have configured, if you switched gating on.')}
            </div>
          ) : null}
          {res.requirements.length ? (
          <div
            className={`rounded-md border px-3 py-2 text-sm ${
              res.eligible
                ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/30'
                : 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30'
            }`}
          >
            <div className="font-medium">
              {res.eligible
                ? t('This DRep would be allowed to join the Council.')
                : t('This DRep would NOT be allowed to join the Council yet.')}
            </div>
            <ul className="mt-1.5 space-y-1">
              {res.requirements.map((r) => (
                <li key={r.group} className="flex gap-2">
                  <span className={r.met ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                    {r.met ? '✓' : '✗'}
                  </span>
                  <span>
                    <strong>{r.label}:</strong> {r.detail}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * §R — the board's price list for PAID request types (name + price in ADA).
 * When no active type exists, every submitter request is free. Types already used
 * by a request are deactivated instead of deleted, so history keeps its price.
 */
function RequestTypesManager() {
  const t = useT();
  const [types, setTypes] = useState<RequestTypeView[] | null>(null);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = () => requestsApi.types(true).then(setTypes).catch(() => setTypes([]));
  useEffect(() => {
    load();
  }, []);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 pt-4">
      <div>
        <h3 className="font-semibold">{t('Paid request types')}</h3>
        <p className="text-sm text-neutral-500">
          {t('Request types submitters must pay for (e.g. “Request to assess proposal — 5000 ADA”). A paid request enters the DReps’ queue only after its fee is verified on-chain. With no active types, all requests are free.')}
        </p>
      </div>
      {err ? <div className="text-sm text-red-600">{err}</div> : null}
      {types === null ? (
        <p className="text-sm text-neutral-500">{t('Loading…')}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500 dark:bg-neutral-900">
              <tr>
                <th className="px-3 py-2">{t('Name')}</th>
                <th className="px-3 py-2">{t('Price (ADA)')}</th>
                <th className="px-3 py-2">{t('Status')}</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {types.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-2 text-sm text-neutral-500">
                    {t('No paid types — every request is currently free.')}
                  </td>
                </tr>
              ) : null}
              {types.map((x) => (
                <tr key={x.id} className={`border-t border-neutral-200 dark:border-neutral-800 ${x.active ? '' : 'opacity-50'}`}>
                  <td className="px-3 py-1.5">{x.name}</td>
                  <td className="px-3 py-1.5">{x.priceAda.toLocaleString()} ₳</td>
                  <td className="px-3 py-1.5 text-xs">{x.active ? t('Active') : t('Inactive')}</td>
                  <td className="px-3 py-1.5">
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => run(() => requestsApi.updateType(x.id, { active: !x.active }))}
                        disabled={busy}
                        className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800"
                      >
                        {x.active ? t('Deactivate') : t('Activate')}
                      </button>
                      <button
                        onClick={() => run(() => requestsApi.deleteType(x.id))}
                        disabled={busy}
                        className="rounded-md border border-rose-300 px-2.5 py-1 text-xs text-rose-700 hover:bg-rose-50 disabled:opacity-40 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950"
                      >
                        {t('Delete')}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">{t('Name')}</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('e.g. Request to assess proposal')}
            className="w-64 rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">{t('Price (ADA)')}</span>
          <input
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            inputMode="decimal"
            placeholder="5000"
            className="w-28 rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          />
        </label>
        <button
          onClick={() =>
            run(async () => {
              await requestsApi.createType({ name: name.trim(), priceAda: Number(price) });
              setName('');
              setPrice('');
            })
          }
          disabled={busy || !name.trim() || !(Number(price) > 0)}
          className="rounded-md border border-emerald-500 px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950"
        >
          {t('Add type')}
        </button>
      </div>
    </div>
  );
}

// §5.3 — board-configurable expertise subcategories: the tags DReps/experts pick on their profile.
// Adding/removing here updates the picker everywhere (via invalidateSubcategories()).
function SubcategoryManager() {
  const t = useT();
  const [subs, setSubs] = useState<Subcategory[] | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = () => subcategoriesApi.listAll().then(setSubs).catch((e) => setErr(e instanceof Error ? e.message : 'failed'));
  useEffect(() => { load(); }, []);

  const run = async (fn: () => Promise<Subcategory[]>) => {
    setBusy(true); setErr(null);
    try { setSubs(await fn()); invalidateSubcategories(); }
    catch (e) { setErr(e instanceof Error ? e.message : t('failed')); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-3 pt-4">
      <div>
        <h3 className="font-semibold">{t('Expertise subcategories')}</h3>
        <p className="text-sm text-neutral-500">
          {t('The expertise tags DReps and experts choose on their profile. Add ones that fit your community, or remove those you don’t use. Removing a tag hides it from the picker; profiles that already selected it keep it until edited.')}
        </p>
      </div>
      {err ? <div className="text-sm text-red-600">{err}</div> : null}
      {subs === null ? (
        <p className="text-sm text-neutral-500">{t('Loading…')}</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {subs.map((s) => (
            <span key={s.id} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs ${s.active ? 'border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300' : 'border-neutral-300 text-neutral-400 line-through dark:border-neutral-700'}`}>
              {s.label}
              <button
                type="button"
                onClick={() => run(() => (s.active ? subcategoriesApi.remove(s.id) : subcategoriesApi.setActive(s.id, true)))}
                disabled={busy}
                title={s.active ? t('Remove') : t('Restore')}
                className="ml-0.5 text-neutral-400 hover:text-rose-600 disabled:opacity-40 dark:hover:text-rose-400"
              >
                {s.active ? '×' : '↺'}
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs">
          <span className="mb-0.5 block text-neutral-500">{t('New subcategory')}</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) run(() => subcategoriesApi.create(name.trim()).then((r) => { setName(''); return r; })); }}
            placeholder={t('e.g. Strategic Planning')}
            className="w-56 rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          />
        </label>
        <button
          type="button"
          onClick={() => run(() => subcategoriesApi.create(name.trim()).then((r) => { setName(''); return r; }))}
          disabled={busy || name.trim().length < 2}
          className="rounded-md border border-emerald-500 px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950"
        >
          {t('Add subcategory')}
        </button>
      </div>
    </div>
  );
}
