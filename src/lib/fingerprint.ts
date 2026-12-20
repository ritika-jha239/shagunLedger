export function makeFingerprint(
  eventId: string,
  householdId: string,
  amount: number,
  envelopeNumber = 1,
): string {
  if (!Number.isSafeInteger(envelopeNumber) || envelopeNumber < 1) {
    throw new RangeError('Envelope number must be a positive integer.');
  }

  const base = `${eventId}#${householdId}#${amount}`;
  return envelopeNumber === 1 ? base : `${base}#${envelopeNumber}`;
}
