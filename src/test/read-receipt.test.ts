import { describe, expect, it } from 'vitest';
import { cleanReading, type Reading } from '../../supabase/functions/read-receipt/clean';

const base: Reading = {
  supplier: ' Total   Kitengela ', receipt_number: 'A1', receipt_date: '2026-12-31', amount: 3500, vat_amount: 480,
  litres: 20, price_per_litre: 175, vehicle_plate: 'kda 123a', odometer: 90210.4, category: 'fuel', unsure: [],
};
const now = new Date('2027-01-01T08:00:00Z');

describe('cleanReading', () => {
  it('keeps a good reading', () => {
    expect(cleanReading(base, now)).toMatchObject({ supplier: 'Total Kitengela', vehicle_plate: 'KDA123A', odometer: 90210, unsure: [], amount: 3500 });
  });
  it('drops dates that do not exist or are in the future', () => {
    expect(cleanReading({ ...base, receipt_date: '2026-02-31' }, now).receipt_date).toBeNull();
    expect(cleanReading({ ...base, receipt_date: '2027-01-02' }, now).receipt_date).toBeNull();
  });
  it('points out litres that do not add up and drops odd figures', () => {
    const out = cleanReading({ ...base, litres: 40, vat_amount: 3000, odometer: -4 }, now);
    expect(out.unsure).toContain('litres');
    expect(out.vat_amount).toBeNull();
    expect(out.odometer).toBeNull();
  });
});
