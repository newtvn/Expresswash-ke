import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Camera, FileUp, Loader2, Sparkles } from '@/components/icons';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getLocalDateString } from '@/lib/quickBooking';
import {
  DRIVER_CATEGORIES, PAID_WITH, RECEIPT_CATEGORIES, readReceiptPhoto, submitReceipt, uploadReceiptPhoto,
  type ExpenseReceipt, type PaidWith, type ReceiptCategory,
} from '@/services/receiptService';

interface ReceiptFormProps {
  userId: string;
  /** Office receipts name the business. A driver's are always Expresswash. */
  business?: string;
  driver?: boolean;
  onSaved: (receipt: ExpenseReceipt) => void;
}

const EMPTY = {
  category: '' as ReceiptCategory | '',
  paid_with: '' as PaidWith | '',
  supplier: '', receipt_number: '', receipt_date: getLocalDateString(), amount: '', vat_amount: '',
  litres: '', price_per_litre: '', vehicle_plate: '', odometer: '', note: '',
};
type Fields = typeof EMPTY;

/** Photo first. It is read straight away, and the person only checks the figures. */
export const ReceiptForm = ({ userId, business, driver = false, onSaved }: ReceiptFormProps) => {
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string>();
  const [path, setPath] = useState<string>();
  const [fields, setFields] = useState<Fields>({ ...EMPTY, category: driver ? 'fuel' : '' });
  const [unsure, setUnsure] = useState<string[]>([]);
  const [readResult, setReadResult] = useState<'read' | 'manual'>();

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const photo = useMutation({
    mutationFn: async (file: File) => {
      setPreview(file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined);
      setReadResult(undefined);
      const saved = await uploadReceiptPhoto(file, userId);
      setPath(saved);
      return readReceiptPhoto(saved);
    },
    onSuccess: (reading) => {
      setReadResult(reading ? 'read' : 'manual');
      if (!reading) return;
      setUnsure(reading.unsure ?? []);
      const allowed = driver ? DRIVER_CATEGORIES : (Object.keys(RECEIPT_CATEGORIES) as ReceiptCategory[]);
      setFields((current) => {
        const next = { ...current };
        for (const key of ['supplier', 'receipt_number', 'receipt_date', 'amount', 'vat_amount', 'litres', 'price_per_litre', 'vehicle_plate', 'odometer'] as const) {
          if (reading[key] != null) next[key] = String(reading[key]);
        }
        if (reading.category && allowed.includes(reading.category)) next.category = reading.category;
        return next;
      });
    },
    onError: (error) => {
      setPreview(undefined);
      toast.error(error.message);
    },
  });

  const save = useMutation({
    mutationFn: () => {
      const numeric = (value: string) => (value === '' ? null : Number(value));
      const fuel = fields.category === 'fuel';
      return submitReceipt({
        path, business, category: fields.category, paid_with: fields.paid_with,
        supplier: fields.supplier, receipt_number: fields.receipt_number, receipt_date: fields.receipt_date,
        amount: numeric(fields.amount), vat_amount: numeric(fields.vat_amount) ?? 0,
        litres: fuel ? numeric(fields.litres) : null,
        price_per_litre: fuel ? numeric(fields.price_per_litre) : null,
        vehicle_plate: fuel ? fields.vehicle_plate : null,
        odometer: fuel && fields.odometer !== '' ? Math.round(Number(fields.odometer)) : null,
        note: fields.note,
      });
    },
    onSuccess: onSaved,
    onError: (error) => toast.error(error.message),
  });

  const pick = (file?: File) => file && photo.mutate(file);
  const set = (key: keyof Fields) => (event: { target: { value: string } }) => {
    setFields((current) => ({ ...current, [key]: event.target.value }));
    setUnsure((current) => current.filter((name) => name !== key));
  };
  const hint = (key: string) => unsure.includes(key) && <p className="mt-1 text-xs text-amber-700">Hard to read. Please check.</p>;
  const categories = driver ? DRIVER_CATEGORIES : (Object.keys(RECEIPT_CATEGORIES) as ReceiptCategory[]);
  const methods = (Object.keys(PAID_WITH) as PaidWith[]).filter((key) => driver || key !== 'collected_cash');
  const ready = path && fields.category && fields.paid_with && Number(fields.amount) > 0 && fields.receipt_date;

  const field = (key: keyof Fields, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div>
      <Label htmlFor={`receipt-${key}`}>{label}</Label>
      <Input id={`receipt-${key}`} value={fields[key]} onChange={set(key)} {...props} />
      {hint(key)}
    </div>
  );
  const figure = { type: 'number', inputMode: 'decimal', min: '0', step: '0.01' } as const;

  return (
    <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
      <Card>
        <CardContent className="space-y-4 pt-6">
          <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(event) => { pick(event.target.files?.[0]); event.target.value = ''; }} />
          <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" aria-label="Receipt file" onChange={(event) => { pick(event.target.files?.[0]); event.target.value = ''; }} />
          {preview && <img src={preview} alt="The receipt" className="mx-auto max-h-64 rounded-xl border object-contain" />}
          {path && !preview && !photo.isPending && <p className="text-center text-sm">The file is saved.</p>}
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" size="lg" variant={path ? 'outline' : 'default'} disabled={photo.isPending} onClick={() => camera.current?.click()}>
              <Camera className="mr-2 h-4 w-4" /> {path ? 'Take again' : 'Take a photo'}
            </Button>
            <Button type="button" size="lg" variant="outline" disabled={photo.isPending} onClick={() => picker.current?.click()}>
              <FileUp className="mr-2 h-4 w-4" /> Choose a file
            </Button>
          </div>
          <p className="text-center text-sm text-muted-foreground" aria-live="polite">
            {photo.isPending
              ? <span className="inline-flex items-center"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {path ? 'Reading the receipt' : 'Saving the photo'}</span>
              : readResult === 'read'
                ? <span className="inline-flex items-center"><Sparkles className="mr-2 h-4 w-4" /> Filled in from the photo. Check the figures.</span>
                : readResult === 'manual' ? 'The photo is saved. Please type the figures.' : 'Lay the receipt flat, with all four corners in the picture.'}
          </p>
        </CardContent>
      </Card>

      {path && !photo.isPending && (
        <>
          <Card>
            <CardContent className="space-y-4 pt-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="receipt-category">What was it for?</Label>
                  <Select value={fields.category} onValueChange={(value) => set('category')({ target: { value } })}>
                    <SelectTrigger id="receipt-category"><SelectValue placeholder="Choose" /></SelectTrigger>
                    <SelectContent>{categories.map((key) => <SelectItem key={key} value={key}>{RECEIPT_CATEGORIES[key]}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                {field('amount', 'Total paid (KES)', figure)}
                {field('receipt_date', 'Date on the receipt', { type: 'date', max: getLocalDateString() })}
                {field('supplier', 'Shop or station', { maxLength: 200 })}
                {field('receipt_number', 'Receipt number', { maxLength: 80 })}
                {field('vat_amount', 'VAT in the total (KES)', figure)}
              </div>
              {fields.category === 'fuel' && (
                <div className="grid grid-cols-2 gap-4">
                  {field('litres', 'Litres', figure)}
                  {field('price_per_litre', 'Price per litre', figure)}
                  {field('vehicle_plate', 'Number plate', { placeholder: driver ? 'Your vehicle' : 'KDA 123A', maxLength: 12 })}
                  {field('odometer', 'Odometer (km)', { type: 'number', inputMode: 'numeric', min: '0' })}
                </div>
              )}
              <div className="space-y-2">
                <Label>How was it paid?</Label>
                <div className="grid grid-cols-2 gap-2">
                  {methods.map((key) => (
                    <Button key={key} type="button" variant={fields.paid_with === key ? 'default' : 'outline'} aria-pressed={fields.paid_with === key} className="h-auto whitespace-normal py-3" onClick={() => set('paid_with')({ target: { value: key } })}>
                      {PAID_WITH[key]}
                    </Button>
                  ))}
                </div>
              </div>
              {field('note', 'Note for finance (optional)', { maxLength: 500 })}
            </CardContent>
          </Card>
          <Button type="submit" size="lg" className="w-full" disabled={!ready || save.isPending}>
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Send to finance
          </Button>
        </>
      )}
    </form>
  );
};
