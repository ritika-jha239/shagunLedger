import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { resizeImage } from './photo';

const client = generateClient<Schema>();
type Confidence = 'high' | 'medium' | 'low';
type ExtractResult = { name: string | null; confidence: Confidence };
type MatchResult = { householdId: string | null; confidence: Confidence; reason: string };
type HouseholdForMatch = Pick<Schema['Household']['type'], 'id' | 'displayName' | 'city' | 'aliases'>;

function isConfidence(value: unknown): value is Confidence {
  return value === 'high' || value === 'medium' || value === 'low';
}

function parseResult(data: unknown): Record<string, unknown> {
  const result: unknown = typeof data === 'string' ? JSON.parse(data) : data;
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new Error('Shagun AI returned an invalid response.');
  }
  return result as Record<string, unknown>;
}

async function withAiTimeout<Result>(request: Promise<Result>): Promise<Result> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('AI request timed out.')), 12_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function extractName(file: File): Promise<ExtractResult> {
  return withAiTimeout(requestName(file));
}

async function requestName(file: File): Promise<ExtractResult> {
  const imageBase64 = await resizeImage(file);
  if (!client.queries.extractName) throw new Error('Run the sandbox to deploy extractName.');
  const { data, errors } = await client.queries.extractName({ imageBase64 });
  if (errors?.length) throw new Error(errors[0].message);
  const { name, confidence } = parseResult(data);
  if ((name !== null && typeof name !== 'string') || !isConfidence(confidence)) {
    throw new Error('Name extraction returned an invalid response.');
  }
  return { name, confidence };
}

export function matchHousehold(rawName: string, households: HouseholdForMatch[]): Promise<MatchResult> {
  return withAiTimeout(requestHouseholdMatch(rawName, households));
}

async function requestHouseholdMatch(rawName: string, households: HouseholdForMatch[]): Promise<MatchResult> {
  if (!client.queries.matchHousehold) throw new Error('Run the sandbox to deploy matchHousehold.');
  const { data, errors } = await client.queries.matchHousehold({
    rawName,
    householdsJson: JSON.stringify(households.map(({ id, displayName, city, aliases }) => ({
      id, displayName, city, aliases,
    }))),
  });
  if (errors?.length) throw new Error(errors[0].message);
  const { householdId, confidence, reason } = parseResult(data);
  if ((householdId !== null && typeof householdId !== 'string') || !isConfidence(confidence) || typeof reason !== 'string') {
    throw new Error('Household matching returned an invalid response.');
  }
  return { householdId, confidence, reason };
}
