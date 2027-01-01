import { supabase } from '@/lib/supabase';

export const RECEIPT_CATEGORIES = {
  fuel: 'Fuel',
  maintenance: 'Vehicle or equipment repair',
  supplies: 'Supplies',
  utilities: 'Water, power or internet',
  rent: 'Rent',
  marketing: 'Marketing',
  salary: 'Salary',
  other: 'Something else',
} as const;
export type ReceiptCategory = keyof typeof RECEIPT_CATEGORIES;
export const DRIVER_CATEGORIES: ReceiptCategory[] = ['fuel', 'maintenance', 'supplies', 'other'];

export const PAID_WITH = {
  company_card: 'Company card',
  company_mpesa: 'Company M-Pesa',
  collected_cash: 'Cash I collected',
  own_money: 'My own money',
} as const;
export type PaidWith = keyof typeof PAID_WITH;

/** What finance should look at twice. */
export const RECEIPT_CHECKS: Record<string, string> = {
  amount_differs: 'The amount is not the one read from the photo',
  date_differs: 'The date is not the one read from the photo',
  old_receipt: 'The receipt is more than two weeks old',
  litres_do_not_match: 'Litres times price does not match the amount',
  odometer_went_back: 'The odometer is lower than last time',
};

export interface ReceiptFields {
  category?: ReceiptCategory | null;
  supplier?: string | null;
  receipt_number?: string | null;
  receipt_date?: string | null;
  amount?: number | null;
  vat_amount?: number | null;
  litres?: number | null;
  price_per_litre?: number | null;
  vehicle_plate?: string | null;
  odometer?: number | null;
  unsure?: string[];
}

export interface ExpenseReceipt {
  id: string;
  business: string;
  uploadedBy: string;
  uploadedByName?: string;
  path: string;
  status: 'waiting' | 'approved' | 'declined';
  category: ReceiptCategory;
  supplier?: string;
  receiptNumber?: string;
  receiptDate: string;
  amount: number;
  vatAmount: number;
  litres?: number;
  pricePerLitre?: number;
  vehiclePlate?: string;
  odometer?: number;
  paidWith: PaidWith;
  note?: string;
  checks: string[];
  decisionNote?: string;
  reimbursedAt?: string;
  createdAt: string;
}

const optional = <T>(value: unknown) => (value ?? undefined) as T | undefined;
const number = (value: unknown) => (value == null ? undefined : Number(value));

export const mapReceipt = (row: Record<string, unknown>): ExpenseReceipt => ({
  id: row.id as string,
  business: row.business as string,
  uploadedBy: row.uploaded_by as string,
  uploadedByName: optional(row.uploaded_by_name),
  path: row.path as string,
  status: row.status as ExpenseReceipt['status'],
  category: row.category as ReceiptCategory,
  supplier: optional(row.supplier),
  receiptNumber: optional(row.receipt_number),
  receiptDate: row.receipt_date as string,
  amount: Number(row.amount),
  vatAmount: Number(row.vat_amount ?? 0),
  litres: number(row.litres),
  pricePerLitre: number(row.price_per_litre),
  vehiclePlate: optional(row.vehicle_plate),
  odometer: number(row.odometer),
  paidWith: row.paid_with as PaidWith,
  note: optional(row.note),
  checks: (row.checks as string[]) ?? [],
  decisionNote: optional(row.decision_note),
  reimbursedAt: optional(row.reimbursed_at),
  createdAt: row.created_at as string,
});

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const LONGEST_SIDE = 2000;

/** Phone photos are large. A smaller copy is just as readable and sends faster. */
async function shrinkPhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') && file.type !== '') return file;
  try {
    const image = await createImageBitmap(file);
    const scale = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height));
    if (scale === 1 && ALLOWED.includes(file.type) && file.size < 1_500_000) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return blob ?? file;
  } catch {
    return file;
  }
}

/** Saves the photo privately and returns its path. */
export async function uploadReceiptPhoto(file: File, userId: string): Promise<string> {
  const photo = await shrinkPhoto(file);
  if (!ALLOWED.includes(photo.type)) throw new Error('Use a photo or a PDF');
  if (photo.size > 10 * 1024 * 1024) throw new Error('The file is larger than 10 MB');
  const path = `${userId}/${crypto.randomUUID()}`;
  const { error } = await supabase.storage.from('receipts').upload(path, photo, { contentType: photo.type });
  if (error) throw new Error('The photo was not saved. Check your connection and try again.');
  return path;
}

/** Reads the figures from the photo. Without an answer the person types them. */
export async function readReceiptPhoto(path: string): Promise<ReceiptFields | null> {
  const { data, error } = await supabase.functions.invoke('read-receipt', { body: { path } });
  if (error || !data?.available) return null;
  return data.fields as ReceiptFields;
}

export async function submitReceipt(receipt: Record<string, unknown>): Promise<ExpenseReceipt> {
  const { data, error } = await supabase.rpc('submit_receipt', { p: receipt });
  if (error) throw new Error(error.message);
  return mapReceipt(data as Record<string, unknown>);
}

export async function getMyReceipts(userId: string): Promise<ExpenseReceipt[]> {
  const { data, error } = await supabase
    .from('expense_receipts')
    .select('*')
    .eq('uploaded_by', userId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []).map(mapReceipt);
}

export async function getRecentReceipts(business?: string, limit = 10): Promise<ExpenseReceipt[]> {
  let query = supabase.from('expense_receipts').select('*').order('created_at', { ascending: false }).limit(limit);
  if (business) query = query.eq('business', business);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []).map(mapReceipt);
}

export async function getReceipt(id: string): Promise<ExpenseReceipt | null> {
  const { data, error } = await supabase.from('expense_receipts').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? mapReceipt(data) : null;
}

/** A private link that works for ten minutes. */
export async function getReceiptPhoto(path: string): Promise<{ url: string; isPdf: boolean }> {
  const { data, error } = await supabase.storage.from('receipts').createSignedUrl(path, 600);
  if (error || !data) throw new Error('The photo could not be opened');
  const response = await fetch(data.signedUrl, { headers: { Range: 'bytes=0-0' } }).catch(() => null);
  return { url: data.signedUrl, isPdf: response?.headers.get('content-type') === 'application/pdf' };
}
