import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { GraphQLQuery } from 'aws-amplify/api';
import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../amplify/data/resource';
import { liveEvent } from './lib/demoData';
import { formatCountedTime, householdIdForName, parseAmount } from './lib/countInput';
import { isAuthFailure, isConditionalFailure } from './lib/errors';
import { makeFingerprint } from './lib/fingerprint';
import { matchesFamilyName, normalizeName } from './lib/normalize';
import { PhotoError } from './lib/photo';
import { extractName, matchHousehold } from './lib/shagunAi';

const client = generateClient<Schema>();
const quickAmounts = [501, 1100, 2100, 5100, 11000];
const indianNumber = new Intl.NumberFormat('en-IN');
const sessionExpired = 'Session expired — please sign in again';
const fieldClass = 'mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-base min-h-[44px]';
const buttonClass = 'min-h-[44px] rounded-lg px-4 py-2 font-semibold disabled:opacity-50';

type Entry = Schema['Entry']['type'];
type Household = Schema['Household']['type'];
type DraftEntry = Omit<Schema['Entry']['createType'], 'fingerprint' | 'countedAt'>;
type DataError = { message: string; errorType?: string };
type Duplicate = { previous: Entry | null; draft: DraftEntry; household: Household; exhausted?: boolean };
type SoftDuplicate = { previous: Entry; draft: DraftEntry; household: Household };
type Lookup = {
  name: string;
  household?: Household;
  reason?: string;
  error?: string;
};

function householdNames(household: Household) {
  return [household.displayName, ...(household.aliases ?? [])].map((name) => normalizeName(name ?? ''));
}

function rupees(amount: number) {
  return `₹${indianNumber.format(amount)}`;
}

function householdAlreadyExists(error: unknown) {
  const details = error as { message?: string; errors?: DataError[] } | null;
  if (isConditionalFailure(error)) return true;
  const messages = Array.isArray(details?.errors) ? details.errors.map((item) => item?.message) : [];
  return [details?.message, ...messages].some((message) => typeof message === 'string' && /already exists/i.test(message));
}

async function createHousehold(displayName: string, city: string): Promise<Household> {
  const id = householdIdForName(displayName, city);
  if (!id) throw new Error("Please type the family's name");
  try {
    const result = await client.models.Household.create({ id, displayName, city: city || null });
    if (!householdAlreadyExists(result)) {
      if (!result.errors?.length && result.data) return result.data;
      throw new Error(result.errors?.[0]?.message ?? 'AppSync did not return the new family.', { cause: result });
    }
  } catch (error) {
    if (!householdAlreadyExists(error)) throw error;
  }

  const existing = await client.models.Household.get({ id });
  if (existing.errors?.length || !existing.data) {
    throw new Error(existing.errors?.[0]?.message ?? 'Could not load the existing family. Try saving again.', { cause: existing });
  }
  return existing.data;
}

async function createEntry(draft: DraftEntry, envelopeNumber: number) {
  const fingerprint = makeFingerprint(draft.eventId, draft.householdId, draft.amount, envelopeNumber);
  const countedAt = new Date().toISOString();
  try {
    const result = await client.models.Entry.create({ ...draft, fingerprint, countedAt });
    if (isConditionalFailure(result)) return { duplicateFingerprint: fingerprint };
    if (result.errors?.length || !result.data) {
      throw new Error(result.errors?.[0]?.message ?? 'AppSync did not return the saved entry.', { cause: result });
    }
    if (result.data.countedBy !== draft.countedBy || Date.parse(result.data.countedAt) !== Date.parse(countedAt)) {
      return { duplicateFingerprint: fingerprint };
    }
    return { entry: result.data };
  } catch (error) {
    if (isConditionalFailure(error)) return { duplicateFingerprint: fingerprint };
    throw error;
  }
}

async function findPreviousEntry(householdId: string): Promise<Entry | null> {
  let nextToken: string | null | undefined;
  do {
    const page = await client.models.Entry.list({
      filter: { eventId: { eq: liveEvent.id }, householdId: { eq: householdId } },
      nextToken,
    });
    if (page.errors?.length) throw new Error(page.errors[0].message, { cause: page });
    if (page.data.length) return page.data[0];
    nextToken = page.nextToken;
  } while (nextToken);
  return null;
}

async function addAlias(household: Household, name: string): Promise<Household> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (household.aliases?.includes(name)) return household;

    try {
      const result = await client.graphql<GraphQLQuery<{ updateHousehold: Pick<Household, 'aliases' | 'updatedAt'> | null }>>({
        query: `mutation AppendAlias($input: UpdateHouseholdInput!, $condition: ModelHouseholdConditionInput) {
          updateHousehold(input: $input, condition: $condition) { aliases updatedAt }
        }`,
        variables: {
          input: { id: household.id, aliases: [...(household.aliases ?? []), name] },
          condition: { updatedAt: { eq: household.updatedAt } },
        },
      });
      if (!result.data.updateHousehold) throw new Error('AppSync did not return the updated family.');
      return { ...household, ...result.data.updateHousehold };
    } catch (error) {
      const errors = (error as { errors?: DataError[] } | null)?.errors;
      if (!errors?.length || !errors.every(isConditionalFailure)) {
        throw new Error(errors?.[0]?.message ?? (error instanceof Error ? error.message : 'Could not add the name to the family.'));
      }
    }

    const latest = await client.models.Household.get({ id: household.id });
    if (latest.errors?.length || !latest.data) {
      throw new Error(latest.errors?.[0]?.message ?? 'Could not reload the matched family.');
    }
    household = latest.data;
  }
  if (!household.aliases?.includes(name)) {
    throw new Error('Someone else updated this family at the same time.');
  }
  return household;
}

export function CountTab({ countedByName, demoVersion = 0, onSignOut }: {
  countedByName: string;
  demoVersion?: number;
  onSignOut?: () => void;
}) {
  const [eventState, setEventState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [synced, setSynced] = useState(false);
  const [liveError, setLiveError] = useState(false);
  const [syncAttempt, setSyncAttempt] = useState(0);
  const [rawName, setRawName] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [city, setCity] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [amountTouched, setAmountTouched] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [duplicate, setDuplicate] = useState<Duplicate | null>(null);
  const [softDuplicate, setSoftDuplicate] = useState<SoftDuplicate | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [status, setStatus] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanMessage, setScanMessage] = useState('');
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [households, setHouseholds] = useState<Household[] | null>(null);
  const [householdError, setHouseholdError] = useState('');
  const [choice, setChoice] = useState<Household | 'new' | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [familySearch, setFamilySearch] = useState('');
  const saveInProgress = useRef(false);
  const scanInput = useRef<HTMLInputElement>(null);
  const edits = useRef(0);
  const scanRequest = useRef(0);
  const envelopeName = rawName.trim();
  const normalizedName = normalizeName(envelopeName);
  const localMatches = normalizedName
    ? households?.filter((household) => householdNames(household).includes(normalizedName)) ?? []
    : [];
  const currentLookup = lookup?.name === envelopeName ? lookup : null;
  const match = choice === 'new' ? undefined : choice ?? (
    localMatches.length === 1 ? localMatches[0] : localMatches.length === 0 ? currentLookup?.household : undefined
  );
  const showNewFamily = choice === 'new';
  const matching = Boolean(normalizedName && households && !choice && !localMatches.length && !currentLookup);
  const amount = parseAmount(amountInput);
  const invalidFamily = showNewFamily && !normalizeName(familyName);
  const readyToSave = Boolean(normalizedName && (match || (showNewFamily && !invalidFamily)) && amount !== null);
  const searchTerm = normalizeName(familySearch);
  const familyOptions = pickerOpen
    ? households?.filter((household) => !familySearch.trim() || matchesFamilyName(household, searchTerm)) ?? []
    : choice === null && localMatches.length > 1 ? localMatches : [];

  useEffect(() => {
    let cancelled = false;
    async function loadEvent() {
      try {
        const result = await client.models.Event.get({ id: liveEvent.id });
        if (!cancelled) setEventState(result.errors?.length ? 'error' : result.data ? 'ready' : 'missing');
      } catch {
        if (!cancelled) setEventState('error');
      }
    }
    void loadEvent();
    return () => { cancelled = true; };
  }, [demoVersion]);

  useEffect(() => {
    if (eventState !== 'ready') return;
    const timer = window.setTimeout(() => setLiveError(true), 8_000);
    const subscription = client.models.Entry.observeQuery({
      filter: { eventId: { eq: liveEvent.id } },
    }).subscribe({
      next: ({ items, isSynced }) => {
        window.clearTimeout(timer);
        setEntries([...items]);
        setSynced(isSynced);
        setLiveError(false);
      },
      error: () => {
        window.clearTimeout(timer);
        setLiveError(true);
      },
    });
    return () => {
      window.clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [eventState, syncAttempt]);

  useEffect(() => {
    if (eventState !== 'ready') return;
    let cancelled = false;
    async function loadHouseholds() {
      try {
        const items: Household[] = [];
        let nextToken: string | null | undefined;
        do {
          const page = await client.models.Household.list({ nextToken });
          if (cancelled) return;
          if (page.errors?.length) throw new Error(page.errors[0].message);
          items.push(...page.data);
          nextToken = page.nextToken;
        } while (nextToken);
        setHouseholds(items);
      } catch (error) {
        if (!cancelled) setHouseholdError(error instanceof Error ? error.message : 'Could not load families.');
      }
    }
    void loadHouseholds();
    return () => { cancelled = true; };
  }, [demoVersion, eventState]);

  useEffect(() => {
    if (!normalizedName || !households || localMatches.length || choice) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const result = await matchHousehold(envelopeName, households);
        if (cancelled) return;
        const household = households.find(({ id }) => id === result.householdId);
        setLookup({ name: envelopeName, household, reason: result.reason });
      } catch {
        if (cancelled) return;
        setLookup({ name: envelopeName, error: 'AI unavailable — type the name' });
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [envelopeName, normalizedName, choice, households, localMatches.length]);

  function editName(value: string) {
    edits.current += 1;
    setNameTouched(true);
    setRawName(value);
    if (value.trim() !== envelopeName) {
      setLookup(null);
    }
  }

  async function scanEnvelope(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const request = ++scanRequest.current;
    const editAtStart = edits.current;
    setRawName('');
    setNameTouched(false);
    setLookup(null);
    setChoice(null);
    setPickerOpen(false);
    setFamilySearch('');
    setFamilyName('');
    setCity('');
    setDuplicate(null);
    setSoftDuplicate(null);
    setSaveError('');
    setScanning(true);
    setScanMessage('');
    setStatus('');
    try {
      const result = await extractName(file);
      if (scanRequest.current !== request || edits.current !== editAtStart) return;
      if (result.name) setRawName(result.name);
      else setScanMessage("Couldn't read, please type the name");
    } catch (error) {
      if (scanRequest.current === request) {
        setScanMessage(error instanceof PhotoError ? error.message : 'AI unavailable — type the name');
      }
    } finally {
      if (scanRequest.current === request) setScanning(false);
    }
  }

  function resetForm(message: string) {
    scanRequest.current += 1;
    setScanning(false);
    setRawName('');
    setFamilyName('');
    setCity('');
    setAmountInput('');
    setAmountTouched(false);
    setNameTouched(false);
    setDuplicate(null);
    setSoftDuplicate(null);
    setSaveError('');
    setScanMessage('');
    setLookup(null);
    setChoice(null);
    setPickerOpen(false);
    setFamilySearch('');
    setStatus(message);
  }

  async function finishSaved(household: Household, name: string) {
    resetForm('Envelope saved.');
    try {
      const updated = await addAlias(household, name);
      setHouseholds((current) => [
        ...(current ?? []).filter(({ id }) => id !== updated.id),
        updated,
      ]);
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Please try again later.';
      setSaveError(`Envelope saved. Could not add the alias. ${detail}`);
    }
  }

  async function saveEnvelope(confirmed?: SoftDuplicate) {
    if (saveInProgress.current || duplicate || (softDuplicate && !confirmed)) return;
    saveInProgress.current = true;
    setIsSaving(true);
    setSaveError('');
    setStatus('');
    try {
      const eventResult = await client.models.Event.get({ id: liveEvent.id });
      if (eventResult.errors?.length) throw new Error(eventResult.errors[0].message, { cause: eventResult });
      if (!eventResult.data) {
        setEventState('missing');
        return;
      }

      let household: Household;
      let draft: DraftEntry;
      if (confirmed) {
        ({ household, draft } = confirmed);
      } else {
        if (amount === null) return;
        household = match ?? await createHousehold(familyName.trim(), city.trim());
        draft = {
          eventId: liveEvent.id,
          householdId: household.id,
          rawName: envelopeName,
          amount,
          countedBy: countedByName,
        };
        const previous = await findPreviousEntry(household.id);
        if (previous) {
          setSoftDuplicate({ previous, household, draft });
          return;
        }
      }
      const result = await createEntry(draft, 1);
      if (result.duplicateFingerprint) {
        const existing = await client.models.Entry.get({ fingerprint: result.duplicateFingerprint }).catch(() => null);
        setSoftDuplicate(null);
        setDuplicate({ previous: existing?.data ?? null, draft, household });
      } else {
        await finishSaved(household, draft.rawName);
      }
    } catch (error) {
      setSaveError(isAuthFailure(error) ? sessionExpired : 'retry');
    } finally {
      saveInProgress.current = false;
      setIsSaving(false);
    }
  }

  function submitEnvelope(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (saveInProgress.current || duplicate || softDuplicate) return;
    if (!readyToSave || amount === null) {
      setNameTouched(true);
      setAmountTouched(true);
      return;
    }
    if (!countedByName) {
      setSaveError('Enter your name in the header before saving.');
      return;
    }
    if (amount > 100_000 && !window.confirm(`Confirm ${rupees(amount)}?`)) return;
    void saveEnvelope();
  }

  async function saveDifferentEnvelope() {
    if (!duplicate || duplicate.exhausted || saveInProgress.current) return;
    saveInProgress.current = true;
    setIsSaving(true);
    setSaveError('');
    try {
      for (let envelopeNumber = 2; envelopeNumber <= 10; envelopeNumber += 1) {
        const result = await createEntry(duplicate.draft, envelopeNumber);
        if (result.entry) {
          await finishSaved(duplicate.household, duplicate.draft.rawName);
          return;
        }
      }
      setDuplicate({ ...duplicate, exhausted: true });
      setSaveError('Envelopes #2 through #10 are already counted. This envelope could not be saved.');
    } catch (error) {
      setSaveError(isAuthFailure(error) ? sessionExpired : 'retry');
    } finally {
      saveInProgress.current = false;
      setIsSaving(false);
    }
  }

  const total = entries.reduce((sum, entry) => sum + entry.amount, 0);
  const recent = [...entries].sort((left, right) =>
    Date.parse(right.countedAt) - Date.parse(left.countedAt),
  ).slice(0, 5);

  if (eventState !== 'ready') {
    return (
      <p role="status" className="rounded-xl border border-amber-200 bg-white p-4 text-[#7C1D26]">
        {eventState === 'missing' ? 'No wedding set up yet' : eventState === 'error'
          ? "Couldn't load the wedding. Reopen Count to retry." : 'Loading wedding…'}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-amber-200 bg-white p-4 shadow-sm">
        <h2 className="font-semibold text-[#7C1D26]">{liveEvent.name}</h2>
        <p className="mt-1 text-2xl font-bold">
          {indianNumber.format(entries.length)} {entries.length === 1 ? 'envelope' : 'envelopes'} · {rupees(total)}
        </p>
        {liveError && (
          <p role="alert" className="mt-2 text-sm text-[#7C1D26]">
            Couldn't sync —{' '}
            <button type="button" className="min-h-[44px] px-2 font-semibold underline" onClick={() => {
              setLiveError(false);
              setSynced(false);
              setSyncAttempt((attempt) => attempt + 1);
            }}>
              Retry
            </button>
          </p>
        )}
        {!liveError && !synced && <p role="status" className="mt-2 text-sm">Syncing envelopes…</p>}
        {recent.length > 0 && (
          <ul aria-label="Last five envelopes" className="mt-2 divide-y divide-amber-100">
            {recent.map((entry) => (
              <li key={entry.fingerprint} className="flex justify-between gap-3 py-2 text-sm">
                <span className="break-all">{entry.rawName}</span>
                <span className="shrink-0 font-semibold">{rupees(entry.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <form onSubmit={submitEnvelope} noValidate className="rounded-xl border border-amber-200 bg-white p-4 shadow-sm">
        <div className="mb-4">
          <input
            ref={scanInput}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={scanEnvelope}
          />
          <button
            type="button"
            disabled={isSaving}
            onClick={() => scanInput.current?.click()}
            className={`${buttonClass} w-full bg-[#7C1D26] text-white`}
          >
            📷 Scan envelope
          </button>
          {scanning && <p role="status" className="mt-2 text-sm">Reading envelope…</p>}
          {scanMessage && <p role="status" className="mt-2 break-words text-sm text-[#7C1D26]">{scanMessage}</p>}
        </div>
        <fieldset disabled={isSaving || Boolean(duplicate || softDuplicate)} className="space-y-4">
          <label className="block font-medium">
            Name
            <input required value={rawName} aria-invalid={nameTouched && !normalizedName} onChange={(event) => editName(event.target.value)} className={fieldClass} />
          </label>
          {nameTouched && !normalizedName && <p role="alert" className="text-sm text-[#7C1D26]">Please type the family's name</p>}

          {matching && <p role="status" className="text-sm">Matching family…</p>}
          {match && (
            <div className="flex flex-wrap items-center gap-x-3">
              <span className="rounded-full bg-amber-100 px-3 py-1 font-semibold text-[#7C1D26]">
                Matched ✓ {[match.displayName, match.city].filter(Boolean).join(', ')}
              </span>
              <button type="button" onClick={() => { setChoice('new'); setPickerOpen(false); }} className="min-h-[44px] px-2 text-sm font-semibold text-[#7C1D26] underline">
                Not them
              </button>
              {choice === null && !localMatches.length && currentLookup?.reason && <p className="w-full text-sm">{currentLookup.reason}</p>}
            </div>
          )}
          {currentLookup?.error && (
            <p role="status" className="break-words text-sm text-[#7C1D26]">{currentLookup.error}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-expanded={pickerOpen} onClick={() => setPickerOpen(!pickerOpen)} className={`${buttonClass} border border-amber-300`}>
              Choose existing family
            </button>
            <button type="button" aria-pressed={showNewFamily} onClick={() => { setChoice('new'); setPickerOpen(false); }} className={`${buttonClass} border border-amber-300`}>
              New family
            </button>
          </div>
          {pickerOpen && (
            <label className="block font-medium">
              Search by family name or alias
              <input type="search" value={familySearch} onChange={(event) => setFamilySearch(event.target.value)} className={fieldClass} />
            </label>
          )}
          {pickerOpen && !households && (
            <p role="status" className="text-sm">{householdError || 'Loading families…'}</p>
          )}
          {pickerOpen && households && !familyOptions.length && <p className="text-sm">No matching families.</p>}
          {familyOptions.length > 0 && (
            <ul aria-label={pickerOpen ? 'Existing families' : 'Families matching this name'} className="divide-y divide-amber-100">
              {familyOptions.map((household) => (
                <li key={household.id}>
                  <button type="button" onClick={() => { setChoice(household); setPickerOpen(false); }} className="min-h-[44px] w-full px-2 text-left font-semibold text-[#7C1D26]">
                    {[household.displayName, household.city].filter(Boolean).join(', ')}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {showNewFamily && (
            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
              <h3 className="font-semibold text-[#7C1D26]">New family</h3>
              <label className="block text-sm font-medium">
                Family name
                <input required value={familyName} onChange={(event) => setFamilyName(event.target.value)} className={fieldClass} />
              </label>
              {invalidFamily && (nameTouched || familyName.length > 0) && <p role="alert" className="text-sm text-[#7C1D26]">Please type the family's name</p>}
              <label className="block text-sm font-medium">
                City
                <input value={city} onChange={(event) => setCity(event.target.value)} className={fieldClass} />
              </label>
            </div>
          )}

          <div>
            <label className="block font-medium">
              Amount (₹)
              <input
                type="text"
                inputMode="numeric"
                required
                aria-invalid={amountTouched && amount === null}
                value={amountInput}
                onBlur={() => setAmountTouched(true)}
                onChange={(event) => { setAmountTouched(true); setAmountInput(event.target.value); }}
                className={`${fieldClass} min-h-[56px] text-2xl font-semibold`}
              />
            </label>
            {amountTouched && amount === null && <p role="alert" className="mt-1 text-sm text-[#7C1D26]">Enter a positive whole rupee amount.</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              {quickAmounts.map((amount) => (
                <button
                  key={amount}
                  type="button"
                  aria-pressed={amountInput === String(amount)}
                  onClick={() => setAmountInput(String(amount))}
                  className={`${buttonClass} border border-amber-300 aria-pressed:bg-amber-200`}
                >
                  {indianNumber.format(amount)}
                </button>
              ))}
            </div>
          </div>

          <button type="submit" className={`${buttonClass} w-full bg-[#7C1D26] text-white`}>
            {isSaving && !duplicate ? 'Saving…' : 'Save'}
          </button>
        </fieldset>

        {softDuplicate && (
          <div className="mt-4 rounded-lg border border-amber-400 bg-amber-100 p-4">
            <p role="status" className="font-semibold">
              {softDuplicate.household.displayName} already has {rupees(softDuplicate.previous.amount)} in this wedding (counted by {softDuplicate.previous.countedBy}, {formatCountedTime(softDuplicate.previous.countedAt)}). Save anyway?
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={isSaving} onClick={() => void saveEnvelope(softDuplicate)} className={`${buttonClass} bg-[#7C1D26] text-white`}>
                Save anyway
              </button>
              <button type="button" disabled={isSaving} onClick={() => { setSoftDuplicate(null); setSaveError(''); }} className={`${buttonClass} border border-amber-500`}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {duplicate && (
          <div className="mt-4 rounded-lg border border-amber-400 bg-amber-100 p-4">
            <p role="alert" className="font-semibold">
              {duplicate.previous
                ? `Already counted by ${duplicate.previous.countedBy} at ${formatCountedTime(duplicate.previous.countedAt)}, ${rupees(duplicate.previous.amount)}`
                : 'This envelope looks already counted'}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={isSaving} onClick={() => resetForm('Envelope skipped.')} className={`${buttonClass} border border-amber-500`}>
                OK, skip
              </button>
              <button type="button" disabled={isSaving || duplicate.exhausted} onClick={saveDifferentEnvelope} className={`${buttonClass} bg-[#7C1D26] text-white`}>
                {isSaving ? 'Saving…' : "It's a different envelope"}
              </button>
            </div>
          </div>
        )}
        {saveError && (
          <p role="alert" className="mt-3 text-sm text-[#7C1D26]">
            {saveError === 'retry' ? (
              <>
                Couldn't save —{' '}
                <button type="button" disabled={isSaving} className="min-h-11 px-2 font-semibold underline" onClick={() => {
                  if (duplicate) void saveDifferentEnvelope();
                  else if (softDuplicate) void saveEnvelope(softDuplicate);
                  else submitEnvelope();
                }}>Retry</button>
              </>
            ) : saveError}
            {saveError === sessionExpired && <button type="button" onClick={onSignOut} className="min-h-11 px-2 font-semibold underline">Sign out</button>}
          </p>
        )}
        {status && <p role="status" className="mt-3 text-sm">{status}</p>}
      </form>
    </div>
  );
}
