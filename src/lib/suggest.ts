export type ShagunPreference = 'match' | 'more';

// suggestShagun(2100, 'match') === 2101
// suggestShagun(2101, 'match') === 2101
// suggestShagun(1100, 'more') === 2101
// suggestShagun(501, 'match') === 501
export function suggestShagun(lastGift: number, preference: ShagunPreference): number {
  const base = lastGift + (preference === 'more' ? 1000 : 0);
  return Math.round(base / 100) * 100 + 1;
}

type GiftGroup = {
  event: { name: string; date?: string | null } | null;
  gifts: readonly { amount: number }[];
};

export function latestEventGift(groups: readonly GiftGroup[]): { eventName: string; amount: number } | null {
  let latestDate = Number.NEGATIVE_INFINITY;
  let gift: { eventName: string; amount: number } | null = null;
  for (const { event, gifts } of groups) {
    if (!event?.date || !gifts.length) continue;
    const date = Date.parse(event.date);
    if (!Number.isFinite(date) || date <= latestDate) continue;
    latestDate = date;
    gift = { eventName: event.name, amount: gifts.reduce((sum, entry) => sum + entry.amount, 0) };
  }
  return gift;
}
