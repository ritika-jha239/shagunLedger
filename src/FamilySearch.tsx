import { useEffect, useState } from 'react';
import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../amplify/data/resource';
import { latestEventGift, suggestShagun, type ShagunPreference } from './lib/suggest';
import { matchesFamilyName, normalizeName } from './lib/normalize';

const client = generateClient<Schema>();
const preferenceKey = 'shagunSuggestionPreference';
const monthFormat = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const amountFormat = new Intl.NumberFormat('en-IN');

type Household = Schema['Household']['type'];
type Entry = Schema['Entry']['type'];
type Event = Schema['Event']['type'];
type GiftGroup = { event: Event | null; gifts: Entry[] };

function rupees(amount: number) {
  return `₹${amountFormat.format(amount)}`;
}

function eventMonth(date?: string | null) {
  if (!date) return '';
  const timestamp = Date.parse(date);
  return Number.isNaN(timestamp) ? '' : monthFormat.format(timestamp);
}

async function loadHouseholds() {
  const households: Household[] = [];
  let nextToken: string | null | undefined;
  do {
    const page = await client.models.Household.list({ nextToken });
    if (page.errors?.length) throw new Error(page.errors[0].message);
    households.push(...page.data);
    nextToken = page.nextToken;
  } while (nextToken);
  return households.sort((left, right) => left.displayName.localeCompare(right.displayName, 'en-IN'));
}

async function loadGiftGroups(householdId: string): Promise<GiftGroup[]> {
  const gifts: Entry[] = [];
  let nextToken: string | null | undefined;
  do {
    const page = await client.models.Entry.list({ filter: { householdId: { eq: householdId } }, nextToken });
    if (page.errors?.length) throw new Error(page.errors[0].message);
    gifts.push(...page.data);
    nextToken = page.nextToken;
  } while (nextToken);

  const giftsByEvent = new Map<string, Entry[]>();
  gifts.sort((left, right) => Date.parse(right.countedAt) - Date.parse(left.countedAt));
  for (const gift of gifts) {
    const group = giftsByEvent.get(gift.eventId);
    if (group) group.push(gift);
    else giftsByEvent.set(gift.eventId, [gift]);
  }

  return Promise.all([...giftsByEvent].map(async ([id, eventGifts]) => {
    const { data, errors } = await client.models.Event.get({ id });
    if (errors?.length) throw new Error(errors[0].message);
    return { event: data, gifts: eventGifts };
  }));
}

function HouseholdPage({ household, onBack }: { household: Household; onBack: () => void }) {
  const [groups, setGroups] = useState<GiftGroup[] | null>(null);
  const [error, setError] = useState('');
  const [preference, setPreference] = useState<ShagunPreference>(() => {
    try {
      return localStorage.getItem(preferenceKey) === 'more' ? 'more' : 'match';
    } catch {
      return 'match';
    }
  });
  const [preferenceError, setPreferenceError] = useState('');

  useEffect(() => {
    let cancelled = false;
    loadGiftGroups(household.id).then(
      (loaded) => { if (!cancelled) setGroups(loaded); },
      (failure: unknown) => {
        if (cancelled) return;
        const detail = failure instanceof Error ? failure.message : 'Please try again.';
        setError(`Could not load gift history. ${detail}`);
      },
    );
    return () => { cancelled = true; };
  }, [household.id]);

  function updatePreference(value: ShagunPreference) {
    setPreference(value);
    try {
      localStorage.setItem(preferenceKey, value);
      setPreferenceError('');
    } catch {
      setPreferenceError('This browser could not save your preference.');
    }
  }

  const latestGift = latestEventGift(groups ?? []);
  const aliases = household.aliases?.filter((alias): alias is string => Boolean(alias?.trim())) ?? [];

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-amber-200 bg-white p-4 shadow-sm">
        <button type="button" onClick={onBack} className="mb-2 min-h-11 text-sm font-semibold text-[#7C1D26] underline">
          Back to family search
        </button>
        <h2 className="text-xl font-bold text-[#7C1D26]">{household.displayName}</h2>
        {household.city && <p className="mt-1 text-stone-700">{household.city}</p>}
        {aliases.length > 0 && (
          <ul aria-label="Aliases" className="mt-3 flex flex-wrap gap-2">
            {[...new Set(aliases)].map((alias) => (
              <li key={alias} className="rounded-full bg-amber-100 px-3 py-1 text-sm text-[#7C1D26]">{alias}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-amber-200 bg-white p-4 shadow-sm">
        <h3 className="font-semibold text-[#7C1D26]">Gift history</h3>
        {error && <p role="alert" className="mt-2 break-words text-sm text-[#7C1D26]">{error}</p>}
        {!groups && !error && <p role="status" className="mt-2 text-sm">Loading gift history…</p>}
        {groups?.length === 0 && <p className="mt-2 text-sm">No previous shagun recorded</p>}
        {groups && groups.length > 0 && (
          <ul className="mt-2 divide-y divide-amber-100">
            {groups.map(({ event, gifts }) => {
              const title = [event?.name ?? 'Unknown event', eventMonth(event?.date)].filter(Boolean).join(' · ');
              return (
                <li key={gifts[0].eventId} className="py-3">
                  <h4 className="font-semibold">
                    {title}{gifts.length === 1 && ` · ${rupees(gifts[0].amount)}`}
                  </h4>
                  {gifts.length > 1 && (
                    <ul className="mt-1 space-y-1 text-sm">
                      {gifts.map((gift) => <li key={gift.fingerprint}>{rupees(gift.amount)}</li>)}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-amber-300 bg-amber-50 p-4">
        <h3 className="font-semibold text-[#7C1D26]">Suggested shagun for their next function</h3>
        <fieldset className="mt-2 flex flex-wrap gap-2">
          <legend className="sr-only">Suggestion preference</legend>
          <label className="flex min-h-11 items-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm has-checked:bg-amber-200">
            <input type="radio" name="shagun-preference" checked={preference === 'match'} onChange={() => updatePreference('match')} />
            Match their last gift
          </label>
          <label className="flex min-h-11 items-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm has-checked:bg-amber-200">
            <input type="radio" name="shagun-preference" checked={preference === 'more'} onChange={() => updatePreference('more')} />
            Give a little more (+₹1,000)
          </label>
        </fieldset>
        {preferenceError && <p role="alert" className="mt-2 text-sm text-[#7C1D26]">{preferenceError}</p>}
        {latestGift ? (
          <p role="status" className="mt-3 text-sm">
            <strong className="block text-lg">Suggested: {rupees(suggestShagun(latestGift.amount, preference))}.</strong>
            Based on their last gift of {rupees(latestGift.amount)} at {latestGift.eventName}. Suggestion only, your family decides.
          </p>
        ) : (
          Boolean(groups?.length) && <p className="mt-3 text-sm">An event date is needed to suggest shagun.</p>
        )}
      </section>
    </div>
  );
}

export function FamilySearch() {
  const [households, setHouseholds] = useState<Household[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Household | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadHouseholds().then(
      (loaded) => { if (!cancelled) setHouseholds(loaded); },
      (failure: unknown) => {
        if (cancelled) return;
        const detail = failure instanceof Error ? failure.message : 'Please try again.';
        setError(`Could not load families. ${detail}`);
      },
    );
    return () => { cancelled = true; };
  }, []);

  if (selected) {
    return <HouseholdPage household={selected} onBack={() => setSelected(null)} />;
  }

  const term = normalizeName(query);
  const matches = term ? households?.filter((household) => matchesFamilyName(household, term)) : undefined;

  return (
    <section className="rounded-xl border border-amber-200 bg-white p-4 shadow-sm">
      <h2 className="text-xl font-bold text-[#7C1D26]">Family Search</h2>
      <label className="mt-3 block text-sm font-medium">
        Search by family name or alias
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="mt-1 min-h-11 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-base"
        />
      </label>
      {error && <p role="alert" className="mt-3 break-words text-sm text-[#7C1D26]">{error}</p>}
      {!households && !error && <p role="status" className="mt-3 text-sm">Loading families…</p>}
      {!term && <p className="mt-3 text-sm">Type a family name</p>}
      {matches?.length === 0 && <p className="mt-3 text-sm">{households?.length ? 'No matching families.' : 'No families recorded yet.'}</p>}
      {matches && matches.length > 0 && (
        <ul className="mt-3 divide-y divide-amber-100">
          {matches.map((household) => (
            <li key={household.id}>
              <button
                type="button"
                onClick={() => setSelected(household)}
                className="min-h-12 w-full rounded-lg px-2 py-2 text-left hover:bg-amber-50"
              >
                <span className="block font-semibold text-[#7C1D26]">{household.displayName}</span>
                {household.city && <span className="block text-sm text-stone-700">{household.city}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
