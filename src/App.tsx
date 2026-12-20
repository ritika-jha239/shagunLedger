import { useEffect, useState } from 'react';
import { Authenticator } from '@aws-amplify/ui-react';
import { Amplify } from 'aws-amplify';
import { fetchAuthSession } from 'aws-amplify/auth';
import { loadDemoData } from './lib/demoData';
import { CountTab } from './CountTab';
import { FamilySearch } from './FamilySearch';
import { ShagunAiTest } from './ShagunAiTest';
import { resolveCountedBy } from './lib/countInput';

type Tab = 'count' | 'search';

const COUNTED_BY_STORAGE_KEY = 'countedByName';

function DemoDataButton({ onLoaded }: { onLoaded: () => void }) {
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState('');

  async function handleLoad() {
    setIsLoading(true);
    setMessage('');
    try {
      await loadDemoData();
      onLoaded();
      setMessage('Demo data is ready.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load demo data. Please try again.');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="mt-4">
      <button
        type="button"
        onClick={handleLoad}
        disabled={isLoading}
        className="min-h-[44px] rounded-lg bg-[#7C1D26] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
      >
        {isLoading ? 'Loading demo data…' : 'Load demo data'}
      </button>
      <p role="status" className="mt-2 text-sm text-[#7C1D26]">{message}</p>
    </div>
  );
}

function LedgerShell({
  onSignOut,
}: {
  onSignOut?: () => void;
}) {
  const [activeTab, setActiveTab] = useState<Tab>('count');
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState(false);
  const [demoVersion, setDemoVersion] = useState(0);
  const [savedName, setSavedName] = useState(() => localStorage.getItem(COUNTED_BY_STORAGE_KEY));
  const countedByName = resolveCountedBy(savedName, email);

  useEffect(() => {
    let cancelled = false;

    async function loadEmail() {
      try {
        const { tokens } = await fetchAuthSession();
        const claim = tokens?.idToken?.payload.email;
        if (cancelled) return;
        if (typeof claim === 'string' && claim.includes('@')) {
          setEmail(claim);
        } else {
          setEmailError(true);
        }
      } catch {
        if (!cancelled) setEmailError(true);
      }
    }

    void loadEmail();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (savedName === null && email && localStorage.getItem(COUNTED_BY_STORAGE_KEY) === null) {
      localStorage.setItem(COUNTED_BY_STORAGE_KEY, countedByName);
    }
  }, [countedByName, email, savedName]);

  const handleNameChange = (value: string) => {
    setSavedName(value);
    localStorage.setItem(COUNTED_BY_STORAGE_KEY, value);
  };

  return (
    <div className="min-h-screen bg-[#FFFBF5] text-[#2A1810]">
      <header className="bg-[#7C1D26] text-white shadow-sm">
        <div className="mx-auto max-w-xl px-4 py-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-[#FDE68A]">
                Shagun Ledger
              </h1>
              <p role="status" className="mt-0.5 text-sm text-amber-100/90 break-all">
                {emailError ? 'Could not read your email. Sign out and sign back in to retry.' : email || 'Loading your email…'}
              </p>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[44px] shrink-0 rounded-lg border border-amber-200/40 bg-[#5F141B] px-4 py-2 text-sm font-semibold text-amber-50 transition hover:bg-[#4A0F15] active:scale-[0.99]"
            >
              Sign out
            </button>
          </div>

          <div className="mt-3">
            <label
              htmlFor="counted-by-name"
              className="block text-xs font-medium uppercase tracking-wide text-amber-100/90"
            >
              Your name
            </label>
            <input
              id="counted-by-name"
              type="text"
              value={savedName ?? countedByName}
              maxLength={30}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Enter your name"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-amber-200/40 bg-white/95 px-3 py-2 text-base text-[#2A1810] placeholder:text-stone-400 focus:border-[#F59E0B] focus:outline-none focus:ring-2 focus:ring-[#F59E0B]/40"
            />
          </div>
        </div>
      </header>

      <nav
        aria-label="Main sections"
        className="border-b border-amber-200 bg-[#FFF5E6]"
      >
        <div className="mx-auto grid max-w-xl grid-cols-2 gap-2 px-4 py-2">
          <button
            type="button"
            aria-pressed={activeTab === 'count'}
            onClick={() => setActiveTab('count')}
            className={`min-h-[48px] rounded-lg px-4 py-2.5 text-base font-semibold transition ${
              activeTab === 'count'
                ? 'bg-[#F59E0B] text-[#2A1810] shadow-sm'
                : 'bg-white text-[#7C1D26] ring-1 ring-amber-200 hover:bg-amber-50'
            }`}
          >
            Count
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'search'}
            onClick={() => setActiveTab('search')}
            className={`min-h-[48px] rounded-lg px-4 py-2.5 text-base font-semibold transition ${
              activeTab === 'search'
                ? 'bg-[#F59E0B] text-[#2A1810] shadow-sm'
                : 'bg-white text-[#7C1D26] ring-1 ring-amber-200 hover:bg-amber-50'
            }`}
          >
            Family Search
          </button>
        </div>
      </nav>

      <main className="mx-auto max-w-xl px-4 py-6">
        {Amplify.getConfig().API?.GraphQL ? (
          activeTab === 'count' ? <CountTab countedByName={countedByName} onSignOut={onSignOut} demoVersion={demoVersion} /> : <FamilySearch />
        ) : (
          <p role="alert" className="text-sm text-[#7C1D26]">
            {activeTab === 'count' ? 'Count' : 'Family Search'} needs the Amplify Data backend. Run the sandbox to refresh amplify_outputs.json.
          </p>
        )}
        {new URLSearchParams(window.location.search).get('admin') === '1' && (
          <>
            <DemoDataButton onLoaded={() => setDemoVersion((version) => version + 1)} />
            <ShagunAiTest />
          </>
        )}
      </main>
    </div>
  );
}

export function App({ isConfigured }: { isConfigured: boolean }) {
  if (!isConfigured) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FFFBF5] px-4 text-[#2A1810]">
        <div className="max-w-md rounded-xl border border-amber-300 bg-white p-6 shadow-sm">
          <h1 className="text-xl font-bold text-[#7C1D26]">Shagun Ledger</h1>
          <p className="mt-2 text-sm text-stone-700">
            Amplify backend configuration (<code>amplify_outputs.json</code>) is
            not generated yet. Start the sandbox first:
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-stone-100 p-3 text-xs text-stone-800">
            npx ampx sandbox
          </pre>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FFFBF5]">
      <Authenticator loginMechanisms={['email']}>
        {({ signOut }) => <LedgerShell onSignOut={signOut} />}
      </Authenticator>
    </div>
  );
}

export default App;
