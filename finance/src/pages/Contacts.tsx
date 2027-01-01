import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus } from '@/components/icons';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { supabase } from '@/lib/supabase';
import { businessName, day, money, useBusiness, useFilters, words } from '../lib';
import { BusinessName, BusyButton, Choice, Empty, Facts, Load, Page, Pager, Panel, Section, Table, TextField, TextLink } from '../ui';
import type { Contact } from '../types';
import { useBills } from '../data';
import { BillTable } from './Bills';

const COLUMNS = 'id, business, contact_type, name, phone, email, tax_pin, app_user_id';
const TYPES = { customer: 'Customer', supplier: 'Supplier', both: 'Customer and supplier' };
const SIZE = 50;

export function Contacts() {
  const { business, readOnly } = useBusiness();
  const { get, set } = useFilters({});
  const page = Number(get('page')) || 0;
  const type = get('type');
  const search = get('search').replace(/[,()%*\\]/g, ' ').trim();
  const query = useQuery({
    queryKey: ['contacts', business, type, search, page],
    queryFn: async () => {
      let rows = supabase.from('contacts').select(COLUMNS, { count: 'exact' }).eq('active', true).order('name').range(page * SIZE, page * SIZE + SIZE - 1);
      if (business !== 'all') rows = rows.eq('business', business);
      if (type) rows = rows.in('contact_type', [type, 'both']);
      if (search) rows = rows.or(`name.ilike.%${search}%,phone.ilike.%${search}%,email.ilike.%${search}%`);
      const { data, error, count } = await rows;
      if (error) throw new Error(error.message);
      return { rows: data as Contact[], count: count ?? 0 };
    },
  });
  return (
    <Page title="Contacts" sub="Customers and suppliers. Each business keeps its own." actions={business !== 'all' && <ContactDialog business={business} trigger={<Button size="lg"><Plus className="mr-2 h-4 w-4" />Add a contact</Button>} />}>
      <div className="flex flex-wrap items-end gap-3">
        <TextField className="w-full sm:w-72" label="Search" type="search" placeholder="Name, phone or email" defaultValue={get('search')} onValue={(value) => set({ search: value, page: '' })} />
        {([['', 'Everyone'], ['customer', 'Customers'], ['supplier', 'Suppliers']] as const).map(([key, label]) => <Button key={label} className="h-11" variant={type === key ? 'default' : 'outline'} aria-pressed={type === key} onClick={() => set({ type: key, page: '' })}>{label}</Button>)}
      </div>
      <Load query={query}>{({ rows, count }) => <>
        <Table label="Contacts" rows={rows} rowKey={(row) => row.id} empty="No contacts found." columns={[
          { head: 'Name', cell: (row) => <TextLink to={`/${row.business}/contacts/${row.id}`}>{row.name}</TextLink> }, ...(readOnly ? [{ head: 'Business', cell: (row: Contact) => <BusinessName slug={row.business} /> }] : []),
          { head: 'Type', cell: (row) => TYPES[row.contact_type] }, { head: 'Phone', wide: true, cell: (row) => row.phone }, { head: 'Email', wide: true, cell: (row) => row.email }]} />
        <Pager page={page} count={count} onPage={(value) => set({ page: String(value || '') })} />
      </>}</Load>
    </Page>
  );
}

interface Invoice { id: string; business: string; invoice_number: string; issued_at: string; status: string; total: number; balance: number }
export function ContactRecord() {
  const { contact: id } = useParams();
  const { business, readOnly } = useBusiness();
  const query = useQuery({
    queryKey: ['contact', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('contacts').select(COLUMNS).eq('id', id!).maybeSingle();
      if (error) throw new Error(error.message);
      return data as Contact | null;
    },
  });
  const contact = query.data;
  const invoices = useQuery({
    queryKey: ['contact-invoices', id], enabled: !!contact?.app_user_id,
    queryFn: async () => {
      const { data, error } = await supabase.from('invoices').select('id, business, invoice_number, issued_at, status, total, balance').eq('customer_id', contact!.app_user_id!).eq('business', contact!.business).order('issued_at', { ascending: false }).limit(50);
      if (error) throw new Error(error.message);
      return data as Invoice[];
    },
  });
  const bills = useBills({ business: contact?.business ?? business, supplier: id }, !!contact && contact.contact_type !== 'customer');
  return (
    <Page title={contact?.name ?? 'Contact'} back={{ to: `/${business}/contacts`, label: 'Contacts' }} actions={contact && !readOnly && <ContactDialog business={contact.business} contact={contact} trigger={<Button size="lg" variant="outline">Edit</Button>} />}>
      <Load query={query}>{(row) => !row ? <Empty>This contact was not found.</Empty> : <>
        <Panel className="max-w-xl"><Facts rows={[['Business', <BusinessName key="business" slug={row.business} />], ['Type', TYPES[row.contact_type]], ['Phone', row.phone], ['Email', row.email], ['KRA PIN', row.tax_pin]]} /></Panel>
        {row.app_user_id && <Section title="Invoices"><Load query={invoices}>{(rows) => <Table label="Invoices" rows={rows} rowKey={(item) => item.id} empty="No invoices yet." columns={[
          { head: 'Invoice', cell: (item) => <TextLink to={`/${item.business}/money-owed/${item.id}`}>{item.invoice_number}</TextLink> }, { head: 'Date', cell: (item) => day(item.issued_at) }, { head: 'Status', wide: true, cell: (item) => words(item.status) }, { head: 'Total', number: true, cell: (item) => money(item.total) }, { head: 'Left to pay', number: true, cell: (item) => money(item.balance) }]} />}</Load></Section>}
        {row.contact_type !== 'customer' && <Section title="Bills"><Load query={bills}>{(rows) => <BillTable rows={rows} />}</Load></Section>}
      </>}</Load>
    </Page>
  );
}

function ContactDialog({ business, contact, trigger }: { business: string; contact?: Contact; trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  const blank = { name: contact?.name ?? '', contact_type: contact?.contact_type ?? 'supplier', phone: contact?.phone ?? '', email: contact?.email ?? '', tax_pin: contact?.tax_pin ?? '' };
  const [form, setForm] = useState(blank);
  const set = (key: keyof typeof blank) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const save = useMutation({
    mutationFn: async () => {
      const digits = form.phone.replace(/\D/g, '');
      const phone = /^0?[17]\d{8}$/.test(digits) ? `+254${digits.slice(-9)}` : digits ? `+${digits}` : null;
      const values = { name: form.name.trim(), contact_type: form.contact_type, phone, email: form.email.trim().toLowerCase() || null, tax_pin: form.tax_pin.trim().toUpperCase() || null };
      const { error } = contact ? await supabase.from('contacts').update(values).eq('id', contact.id) : await supabase.from('contacts').insert({ ...values, business });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { setOpen(false); toast.success('Saved'); },
  });
  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) setForm(blank); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{contact ? 'Edit contact' : 'Add a contact'}</DialogTitle><DialogDescription>For {businessName(business)}.</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
          <TextField label="Name" required maxLength={200} value={form.name} onValue={set('name')} />
          <Choice label="Type" value={form.contact_type} onValue={set('contact_type')} options={TYPES} />
          <TextField label="Phone (optional)" type="tel" inputMode="tel" pattern="\+?[0-9\s]{9,16}" title="A phone number, such as 0712 345 678" value={form.phone} onValue={set('phone')} />
          <TextField label="Email (optional)" type="email" value={form.email} onValue={set('email')} />
          <TextField label="KRA PIN (optional)" pattern="[A-Za-z][0-9]{9}[A-Za-z]" title="One letter, nine numbers and one letter" value={form.tax_pin} onValue={set('tax_pin')} />
          <BusyButton type="submit" size="lg" className="w-full" busy={save.isPending}>Save</BusyButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
