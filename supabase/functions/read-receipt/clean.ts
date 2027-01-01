export interface Reading {
  supplier: string | null;
  receipt_number: string | null;
  receipt_date: string | null;
  amount: number | null;
  vat_amount: number | null;
  litres: number | null;
  price_per_litre: number | null;
  vehicle_plate: string | null;
  odometer: number | null;
  category: string | null;
  unsure: string[];
}

/** Keeps only values that can be right, so a misread never fills the form with nonsense. */
export function cleanReading(raw: Reading, now = new Date()): Reading {
  const unsure = new Set(raw.unsure ?? []);
  const number = (value: number | null, max: number) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= max ? Math.round(value * 100) / 100 : null;
  const text = (value: string | null, max: number) => value?.replace(/\s+/g, ' ').trim().slice(0, max) || null;

  const today = new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
  const real = raw.receipt_date && /^\d{4}-\d{2}-\d{2}$/.test(raw.receipt_date) ? new Date(`${raw.receipt_date}T00:00:00Z`) : null;
  const date =
    real && !Number.isNaN(real.getTime()) && real.toISOString().slice(0, 10) === raw.receipt_date && raw.receipt_date <= today
      ? raw.receipt_date
      : null;

  const amount = number(raw.amount, 1_000_000);
  const vat = number(raw.vat_amount, 1_000_000);
  const litres = number(raw.litres, 2_000);
  const price = number(raw.price_per_litre, 1_000);
  if (amount && litres && price && Math.abs(litres * price - amount) > Math.max(20, amount * 0.02)) {
    ['amount', 'litres', 'price_per_litre'].forEach((field) => unsure.add(field));
  }
  return {
    supplier: text(raw.supplier, 200),
    receipt_number: text(raw.receipt_number, 80),
    receipt_date: date,
    amount,
    vat_amount: vat && amount && vat < amount * 0.2 ? vat : null,
    litres,
    price_per_litre: price,
    vehicle_plate: text(raw.vehicle_plate, 12)?.toUpperCase().replace(/\s/g, '') ?? null,
    odometer: number(raw.odometer, 2_000_000) ? Math.round(raw.odometer!) : null,
    category: raw.category,
    unsure: [...unsure],
  };
}
