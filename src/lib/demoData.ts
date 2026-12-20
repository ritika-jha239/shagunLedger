import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { makeFingerprint } from './fingerprint';

const pastEvent = { id: 'demo-ritika-wedding', name: "Ritika's wedding", date: '2026-12-12' };
export const liveEvent = { id: 'demo-aman-wedding', name: "Aman's wedding", date: '2026-12-20' };
const firstCountedAt = Date.parse('2026-12-13T01:00:00+05:30');

const households = ([
  ['Gupta', 'Delhi', ['R.K. Gupta', 'Rakesh Gupta', 'Gupta uncle'], [5100, 1100]],
  ['Sharma', 'Meerut', ['R.K. Sharma', 'Sharma ji Meerut wale'], [2100, 501]],
  ['Verma', 'Lucknow', ['Sunil Verma'], [1101, 2100]],
  ['Agarwal', 'Kanpur', ['Neeraj Agarwal'], [5100, 2101]],
  ['Bansal', 'Ghaziabad', ['Anita Bansal'], [2100, 501]],
  ['Khurana', 'Gurugram', ['Manoj Khurana'], [11000, 2100]],
  ['Mehta', 'Faridabad', ['Rajiv Mehta'], [2101, 1100]],
  ['Saxena', 'Bareilly', ['A.K. Saxena'], [1101, 501]],
  ['Singhal', 'Aligarh', ['Pooja Singhal'], [5100, 1101]],
  ['Chauhan', 'Agra', ['Pradeep Chauhan'], [2100, 501]],
  ['Tyagi', 'Muzaffarnagar', ['Sanjay Tyagi'], [1100, 2101]],
  ['Jain', 'Saharanpur', ['Deepak Jain'], [5100, 1100]],
  ['Sethi', 'Chandigarh', ['Gurpreet Sethi'], [2101, 501]],
  ['Kapoor', 'Ludhiana', ['Ritu Kapoor'], [11000, 5100]],
  ['Arora', 'Amritsar', ['Harish Arora'], [2100, 1101]],
  ['Malhotra', 'Jalandhar', ['Pankaj Malhotra'], [5100]],
  ['Chopra', 'Patiala', ['Vijay Chopra'], [2101]],
  ['Tandon', 'Prayagraj', ['Asha Tandon'], [1101]],
  ['Srivastava', 'Varanasi', ['V.K. Srivastava'], [2100]],
  ['Tripathi', 'Gorakhpur', ['Alok Tripathi'], [1100]],
  ['Mishra', 'Ayodhya', ['Renu Mishra'], [501]],
  ['Rastogi', 'Moradabad', ['Ajay Rastogi'], [1101]],
  ['Joshi', 'Dehradun', ['Kavita Joshi'], [2101]],
  ['Rawat', 'Haridwar', ['Neelam Rawat'], [501]],
  ['Mathur', 'Jaipur', ['Vivek Mathur'], [5100]],
] satisfies [string, string, string[], number[]][]).map(([surname, city, aliases, amounts]) => ({
  id: `demo-${surname.toLowerCase()}`,
  displayName: `${surname} family`,
  city,
  aliases,
  amounts,
}));

type CreateResult = {
  data: unknown;
  errors?: readonly { message: string; errorType?: string }[];
};

async function finishCreates(records: string, writes: Promise<CreateResult>[]) {
  const results = await Promise.allSettled(writes);

  for (const result of results) {
    if (result.status === 'rejected') {
      const reason = result.reason instanceof Error ? result.reason.message : String(result.reason);
      throw new Error(`Could not load demo ${records}. ${reason}`);
    }

    const { data, errors } = result.value;
    if (errors?.length) {
      // Stable demo keys let reruns keep existing rows. DynamoDB decides if the key exists.
      const failure = errors.find(({ errorType }) =>
        errorType !== 'DynamoDB:ConditionalCheckFailedException'
        && errorType !== 'ConditionalCheckFailedException',
      );
      if (failure) throw new Error(`Could not load demo ${records}. ${failure.message}`);
    } else if (!data) {
      throw new Error(`Could not load demo ${records}. AppSync returned no record.`);
    }
  }
}

export async function loadDemoData() {
  const { models } = generateClient<Schema>();

  await finishCreates('events', [
    models.Event.create(pastEvent),
    models.Event.create(liveEvent),
  ]);

  await finishCreates('households', households.map(({ id, displayName, city, aliases }) =>
    models.Household.create({ id, displayName, city, aliases }),
  ));

  await finishCreates('entries', households.flatMap((household, householdIndex) =>
    household.amounts.map((amount, giftIndex) =>
      models.Entry.create({
        fingerprint: makeFingerprint(pastEvent.id, household.id, amount),
        eventId: pastEvent.id,
        householdId: household.id,
        rawName: household.aliases[giftIndex] ?? household.displayName,
        amount,
        countedBy: giftIndex === 0 ? 'Rohan' : 'Neha',
        countedAt: new Date(firstCountedAt + householdIndex * 60_000 + giftIndex * 10_000).toISOString(),
      }),
    ),
  ));
}
