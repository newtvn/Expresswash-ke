import type { BusinessSlug } from './lib';

export interface HomeRow {
  business: BusinessSlug; name: string; cash: { key: string; name: string; balance: number }[];
  income: number; costs: number; owed_to_us: number; we_owe: number;
  waiting: number; receipts: number; stuck: number; unmatched: number; last_close: string | null; to_close: string | null;
}
export interface Waiting {
  kind: 'expense' | 'journal' | 'bill' | 'bill_payment' | 'refund' | 'transfer' | 'cash_handin';
  id: string; business: string; title: string; detail: string; amount: number; who: string | null; day: string; at: string; needs_owner: boolean; mine: boolean;
}
export interface Stuck { kind: 'event' | 'payment' | 'expense' | 'daily_total'; id: string; business: string; title: string; detail: string; amount: number; day: string }
export interface MoneyIn {
  id: string; kind: 'payment' | 'event'; business: string; at: string; who: string | null; what: string | null; method: string | null; reference: string | null;
  amount: number; entry_id: string | null; order_id: string | null; invoice_id: string | null; on_statement: boolean;
}
export interface Paged<T> { count: number; total?: number; rows: T[] }
export interface EntryLine { code: string; account: string; debit: number; credit: number; description: string | null }
export interface Entry {
  id: string; number: string; date: string; business: string; memo: string | null; status: string; source: string; source_id: string | null;
  reversed_by: string | null; created_at: string; created_by: string | null; amount: number; lines: EntryLine[];
}
export interface OwedRow {
  id: string; business: string; invoice_number: string; customer_name: string; customer_email: string | null; customer_phone: string | null; order_tracking_code: string | null;
  total: number; balance: number; paid_amount: number; subtotal: number; vat_amount: number; discount: number; due_on: string; issued_at: string; days_late: number; last_reminder_at: string | null;
  status: string; entry_id: string | null; notes: string | null; items: Record<string, unknown>[];
}
export interface MoneyOwed { total: number; ages: { d30: number; d60: number; d90: number; over: number }; rows: OwedRow[] }
export interface Account { id: string; code: string; name: string; account_type: string; system_key: string | null; active: boolean }
export interface Contact { id: string; business: string; contact_type: 'customer' | 'supplier' | 'both'; name: string; phone: string | null; email: string | null; tax_pin: string | null; app_user_id: string | null }
export interface BillLine { id: string; description_snapshot: string; quantity: number; unit_price: number; tax_amount: number; line_total: number }
export interface Bill {
  id: string; business: string; bill_number: string; status: string; issue_date: string; due_date: string | null; total: number; tax_total: number; amount_paid: number; balance_due: number;
  notes: string | null; posted_journal_entry_id: string | null; metadata: { supplier_number?: string; receipt_id?: string }; contacts: { name: string } | null; bill_lines?: BillLine[];
}
export interface Settings { business: BusinessSlug; approval_limit: number; vat_registered: boolean; vat_rate: number; vat_pin: string | null; ledger_start_date: string | null }
export interface MonthCheck {
  business: string; month: string; status: 'open' | 'waiting' | 'closed'; ready: boolean; checks: { key: string; label: string; open: number; path: string | null }[];
  prepared_by: string | null; prepared_at: string | null; signed_by: string | null; signed_at: string | null; reopened_at: string | null; reopen_reason: string | null;
  figures: { profit: number; assets: number };
}
export interface StatementLine { id: string; business: string; line_date: string; description: string; reference: string | null; amount: number }
export interface LedgerLine { id: string; business: string; account_key: string; entry_id: string; entry_number: string; entry_date: string; memo: string | null; amount: number; reference: string | null }
export interface Reconcile { ledger_balance: number; matched: number; statement: StatementLine[]; ledger: LedgerLine[] }
