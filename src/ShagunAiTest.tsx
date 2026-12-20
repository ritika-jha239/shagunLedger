import { useState, type ChangeEvent } from 'react';
import { extractName } from './lib/shagunAi';

export function ShagunAiTest() {
  const [result, setResult] = useState<Awaited<ReturnType<typeof extractName>>>();
  const [elapsed, setElapsed] = useState<number>();
  const [error, setError] = useState('');
  const [testing, setTesting] = useState(false);

  async function runTest(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const started = performance.now();
    setResult(undefined);
    setElapsed(undefined);
    setError('');
    setTesting(true);
    try {
      setResult(await extractName(file));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Name extraction failed.');
    } finally {
      setElapsed(Math.round(performance.now() - started));
      setTesting(false);
    }
  }

  return (
    <section className="mt-4 rounded-xl border border-amber-200 bg-white p-4">
      <h2 className="font-semibold text-[#7C1D26]">Test name extraction</h2>
      <label className="mt-2 block text-sm">
        Envelope image
        <input
          type="file"
          accept="image/*"
          disabled={testing}
          onChange={runTest}
          className="mt-1 block w-full text-sm file:min-h-[44px] file:rounded-lg file:bg-amber-100 file:px-3"
        />
      </label>
      {testing && <p role="status" className="mt-2 text-sm">Reading envelope…</p>}
      {elapsed !== undefined && <p className="mt-2 text-sm">Elapsed time {elapsed} ms</p>}
      {result && <pre className="mt-2 overflow-auto rounded-lg bg-amber-50 p-3 text-sm">{JSON.stringify(result, null, 2)}</pre>}
      {error && <p role="alert" className="mt-2 break-words text-sm text-[#7C1D26]">{error}</p>}
    </section>
  );
}
