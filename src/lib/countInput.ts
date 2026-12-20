import { normalizeName } from './normalize';

function latinSlug(value: string): string {
  return value.toLowerCase().trim().replace(/[^\p{Script=Latin}0-9]+/gu, '-').replace(/^-|-$/g, '');
}

export function householdIdForName(displayName: string, city: string): string | null {
  const name = normalizeName(displayName);
  if (!name) return null;

  const cityName = city.trim().toLowerCase() || 'na';
  const nameSlug = latinSlug(name);
  if (nameSlug.replaceAll('-', '').length >= 2) {
    const citySlug = cityName.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
    return `hh-${nameSlug}-${citySlug}`;
  }

  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(JSON.stringify([name, cityName]))) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return `hh-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function parseAmount(input: string): number | null {
  const digits = input.trim().replace(/^₹\s*/, '');
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})$/.test(digits)) return null;

  const amount = Number(digits.replaceAll(',', ''));
  return amount > 0 && amount <= 2_147_483_647 ? amount : null;
}

export function resolveCountedBy(name: string | null, email: string): string {
  const value = name?.trim() || email.split('@')[0].trim();
  return Array.from(value).slice(0, 30).join('').trimEnd();
}

const localTime = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

export function formatCountedTime(value: string): string {
  return localTime.format(new Date(value));
}
