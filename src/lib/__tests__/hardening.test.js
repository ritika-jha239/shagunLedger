/* global describe, expect, it */
import { householdIdForName, parseAmount, resolveCountedBy, formatCountedTime } from '../countInput';
import { isAuthFailure } from '../errors';
import { matchesFamilyName, normalizeName } from '../normalize';
import { encodePhoto, isImageFile } from '../photo';
import { latestEventGift, suggestShagun } from '../suggest';
import { extractedName, parseModelObject, canUseFallback } from '../../../amplify/functions/shagun-ai/response';

describe('household names and IDs', () => {
  it.each(['Uncle ji', 'Family', '  '])('rejects stop words or spaces in %j', (name) => {
    expect(normalizeName(name)).toBe('');
    expect(householdIdForName(name, 'Delhi')).toBeNull();
    expect(matchesFamilyName({ displayName: 'Gupta family' }, normalizeName(name))).toBe(false);
  });

  it('preserves Devanagari and hashes short or non-Latin slugs', () => {
    expect(normalizeName('गुप्ता जी')).toBe('गुप्ता जी');
    const id = householdIdForName('गुप्ता परिवार', 'Delhi');
    expect(id).toMatch(/^hh-[0-9a-f]{8}$/);
    expect(householdIdForName(' गुप्ता परिवार ', ' delhi ')).toBe(id);
    expect(householdIdForName('शर्मा परिवार', 'Delhi')).not.toBe(id);
    expect(householdIdForName('गुप्ता परिवार', 'Meerut')).not.toBe(id);
    expect(householdIdForName('G', 'Delhi')).toMatch(/^hh-[0-9a-f]{8}$/);
    expect(householdIdForName('Gupta family', 'Delhi')).toBe('hh-gupta-delhi');
  });

  it.each(['R.K. Gupta', 'rk gupta', 'Gupta ji', 'गुप्ता'])('finds Gupta using %j', (query) => {
    expect(matchesFamilyName({ displayName: 'Gupta family', aliases: ['R.K. Gupta', 'गुप्ता जी'] }, normalizeName(query))).toBe(true);
  });
});

describe('amount parsing', () => {
  it.each([['2,100', 2100], [' 2100 ', 2100], ['₹2100', 2100], ['₹1,00,001', 100001]])('parses %j as %i', (input, amount) => {
    expect(parseAmount(input)).toBe(amount);
  });
  it.each(['', '0', '-2100', '2.10', 'words', '2,10', '1e3', '₹', '2147483648'])('rejects %j', (input) => {
    expect(parseAmount(input)).toBeNull();
  });
});

describe('Bedrock responses', () => {
  it('parses fenced JSON', () => {
    expect(parseModelObject('```json\n{"name":"R.K. Gupta","confidence":"high"}\n```')).toMatchObject({ name: 'R.K. Gupta' });
  });

  it('takes the first object and preserves braces in strings', () => {
    expect(parseModelObject('Result: {"name":"Gupta {Delhi}","nested":{"x":1}}. Other: {"name":"Sharma"}'))
      .toEqual({ name: 'Gupta {Delhi}', nested: { x: 1 } });
  });

  it.each(['Shubh Vivah', 'Best wishes,', 'Shagun', 'With love', 'Congratulations!', 'Happy married life', 'Blessings', 'Uncle ji'])(
    'rejects %j as an envelope name',
    (name) => expect(extractedName(name)).toBeNull(),
  );

  it('handles an empty object and bounds the name length', () => {
    expect(extractedName(parseModelObject('{}')?.name)).toBeNull();
    expect(extractedName('G'.repeat(70))).toHaveLength(60);
    expect(extractedName('गुप्ता जी')).toBe('गुप्ता जी');
  });

  it.each([
    [{ name: 'AccessDeniedException' }, true],
    [{ name: 'ResourceNotFoundException' }, true],
    [{ name: 'ValidationException', message: 'The inference profile is invalid' }, true],
    [{ message: 'Check model access' }, true],
    [{ name: 'ValidationException', message: 'The input image is too large' }, false],
    [{ name: 'ThrottlingException' }, false],
  ])('classifies model fallback for %j', (error, expected) => expect(canUseFallback(error)).toBe(expected));
});

describe('photo limits', () => {
  it('rejects non-images and recognizes HEIC files without a MIME type', () => {
    expect(isImageFile({ name: 'paper.pdf', type: 'application/pdf' })).toBe(false);
    expect(isImageFile({ name: 'photo.HEIC', type: '' })).toBe(true);
  });

  it('encodes at 0.7 then retries at 0.5 only for an oversized photo', () => {
    const prefix = 'data:image/jpeg;base64,';
    const qualities = [];
    const encode = (quality) => {
      qualities.push(quality);
      return prefix + (quality === 0.7 ? 'A'.repeat(1_500_001) : 'ABC');
    };
    expect(encodePhoto(encode)).toBe('ABC');
    expect(qualities).toEqual([0.7, 0.5]);
    expect(encodePhoto(() => prefix + 'A'.repeat(1_500_000))).toHaveLength(1_500_000);
    expect(() => encodePhoto(() => prefix + 'A'.repeat(1_500_001))).toThrow('Photo is too large');
  });
});

describe('save error and counter identity', () => {
  it.each(['Unauthorized', 'token expired', 'NotAuthorizedException'])('recognizes %s', (text) => {
    expect(isAuthFailure({ cause: { errors: [{ errorType: text }] } })).toBe(true);
  });
  it('leaves ordinary network failures eligible for retry', () => {
    expect(isAuthFailure(new Error('Network request timed out'))).toBe(false);
  });
  it('trims, limits, and falls back to the email prefix', () => {
    expect(resolveCountedBy(' Rohan  ', 'other@example.com')).toBe('Rohan');
    expect(resolveCountedBy('   ', 'rohan@example.com')).toBe('rohan');
    expect(resolveCountedBy(null, 'a'.repeat(40) + '@example.com')).toHaveLength(30);
    expect(resolveCountedBy('a'.repeat(40), 'rohan@example.com')).toHaveLength(30);
  });
  it('formats local time as a 12-hour clock', () => {
    expect(formatCountedTime(new Date(2026, 11, 20, 1, 12).toISOString())).toBe('1:12 AM');
  });
});

describe('suggestions by event date', () => {
  const past = { name: "Ritika's wedding", date: '2026-12-12' };
  const live = { name: "Aman's wedding", date: '2026-12-20' };

  it('combines all entries at the most recent event', () => {
    const gift = latestEventGift([{ event: live, gifts: [{ amount: 1100 }, { amount: 1100 }] }]);
    expect(gift).toEqual({ eventName: live.name, amount: 2200 });
    expect(suggestShagun(gift.amount, 'match')).toBe(2201);
  });
  it('uses the event date even when the earlier event was counted later', () => {
    expect(latestEventGift([
      { event: past, gifts: [{ amount: 5100, countedAt: '2026-12-21' }] },
      { event: live, gifts: [{ amount: 1100, countedAt: '2026-12-20' }] },
    ])).toEqual({ eventName: live.name, amount: 1100 });
  });
  it('returns no suggestion base for no entries or unknown event dates', () => {
    expect(latestEventGift([])).toBeNull();
    expect(latestEventGift([{ event: live, gifts: [] }])).toBeNull();
    expect(latestEventGift([{ event: { name: 'Undated' }, gifts: [{ amount: 501 }] }])).toBeNull();
  });
});
