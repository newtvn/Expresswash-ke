import { describe, expect, it } from 'vitest';
import { distanceKm, nearestFirst, timeAgo } from '@/lib/geo';

describe('geo', () => {
  const kitengela = { lat: -1.4769, lng: 36.9561 };
  const athi = { lat: -1.4563, lng: 36.9785 };
  const nairobi = { lat: -1.2864, lng: 36.8172 };

  it('measures distance', () => {
    expect(distanceKm(kitengela, nairobi)).toBeGreaterThan(24);
    expect(distanceKm(kitengela, nairobi)).toBeLessThan(28);
  });

  it('puts the nearest stop first and stops without a location last', () => {
    const order = nearestFirst(kitengela, [{ id: 'x' }, { id: 'n', position: nairobi }, { id: 'a', position: athi }] as { id: string; position?: typeof athi }[]);
    expect(order.map((stop) => stop.id)).toEqual(['a', 'n', 'x']);
  });

  it('says how long ago', () => {
    const now = Date.parse('2027-01-01T10:00:00Z');
    expect(timeAgo('2027-01-01T09:59:40Z', now)).toBe('just now');
    expect(timeAgo('2027-01-01T09:50:00Z', now)).toBe('10 min ago');
  });
});
