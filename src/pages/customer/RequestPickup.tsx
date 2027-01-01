import { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, ArrowRight, CreditCard, Loader2, LocateFixed, MapPin, Package, Plus, RotateCcw, Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader, LocationPickerModal } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { PromoCodeInput } from '@/components/checkout/PromoCodeInput';
import { useAuth } from '@/hooks/useAuth';
import { GOOGLE_MAPS_KEY } from '@/hooks/useGoogleMaps';
import { draftFromOrder, isItemComplete, newDraft, newDraftItem, usePickupDraft, type DraftItem } from '@/hooks/usePickupDraft';
import { useActiveZones } from '@/hooks/useZones';
import { getLocalDateString, parseQuickBookingSearch } from '@/lib/quickBooking';
import { cn } from '@/lib/utils';
import { extractZoneFromAddress, getAddresses } from '@/services/addressService';
import { calculateETA, calculateItemPrice, createOrder, getCustomerOrders, getOrderById } from '@/services/orderService';
import { initiateSTKPush, isValidPhoneNumber } from '@/services/paymentService';
import { calculateServerPrice } from '@/services/pricingService';

const STEPS = [
  { key: 'items', label: 'Items' },
  { key: 'collection', label: 'Collection' },
  { key: 'review', label: 'Review' },
] as const;

const ITEM_TYPES = [
  { value: 'carpet', label: 'Carpet' },
  { value: 'rug', label: 'Rug' },
  { value: 'curtain', label: 'Curtain' },
  { value: 'sofa', label: 'Sofa' },
  { value: 'mattress', label: 'Mattress' },
  { value: 'chair', label: 'Chair' },
  { value: 'pillow', label: 'Pillow' },
  { value: 'other', label: 'Other' },
];

const COMMON_SIZES: Record<string, [string, number, number][]> = {
  carpet: [['5 x 8 ft', 96, 60], ['6 x 9 ft', 108, 72], ['8 x 10 ft', 120, 96], ['9 x 12 ft', 144, 108]],
  rug: [['3 x 5 ft', 60, 36], ['4 x 6 ft', 72, 48], ['5 x 8 ft', 96, 60]],
  mattress: [['4 x 6 ft', 72, 48], ['5 x 6 ft', 72, 60], ['6 x 6 ft', 72, 72]],
};

const typeLabel = (value: string) => ITEM_TYPES.find((type) => type.value === value)?.label ?? 'Item';
const money = (value: number) => `KES ${value.toLocaleString()}`;

const estimate = (items: DraftItem[]) =>
  items.filter(isItemComplete).reduce(
    (sum, item) => sum + calculateItemPrice(item.itemType, Number(item.lengthInches), Number(item.widthInches), item.quantity).totalPrice,
    0,
  );

export const RequestPickup = () => {
  const { step } = useParams<{ step: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { draft, update, setDraft, clear } = usePickupDraft(user?.id ?? 'guest');
  const [submitting, setSubmitting] = useState<'now' | 'later' | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [locating, setLocating] = useState(false);

  const { data: zones = [] } = useActiveZones();
  const { data: addresses = [] } = useQuery({
    queryKey: ['addresses', user?.id],
    queryFn: () => getAddresses(user!.id),
    enabled: !!user?.id,
  });
  const { data: lastOrders } = useQuery({
    queryKey: ['customer', 'orders', user?.id, 'last'],
    queryFn: () => getCustomerOrders(user!.id, { page: 1, limit: 1 }),
    enabled: !!user?.id,
  });
  const lastOrder = lastOrders?.data[0];

  // What the landing page or "order again" sent along.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const repeat = params.get('repeat');
    const quick = parseQuickBookingSearch(location.search);
    if (repeat) {
      getOrderById(repeat).then((order) => {
        if (order) setDraft(draftFromOrder(order));
      });
    } else if (quick.service || quick.zone || quick.pickupDate) {
      setDraft((current) => ({
        ...current,
        items: quick.service && !current.items.some(isItemComplete) ? [newDraftItem(quick.service)] : current.items,
        zone: quick.zone || current.zone,
        pickupDate: quick.pickupDate || current.pickupDate,
      }));
    } else {
      return;
    }
    navigate(location.pathname, { replace: true });
  }, [location.search, location.pathname, navigate, setDraft]);

  // Start from the saved address, so most people only check it.
  useEffect(() => {
    if (draft.pickupAddress || addresses.length === 0) return;
    const address = addresses.find((entry) => entry.isDefault) ?? addresses[0];
    if (draft.zone && address.zone !== draft.zone) return;
    update({ pickupAddress: address.addressLine, zone: address.zone, pickupLat: address.latitude, pickupLng: address.longitude });
  }, [addresses, draft.pickupAddress, draft.zone, update]);

  const itemsReady = draft.items.every(isItemComplete);
  const zoneKnown = zones.length === 0 || zones.some((zone) => zone.name === draft.zone);
  const collectionReady =
    draft.pickupAddress.trim() !== '' && draft.zone !== '' && zoneKnown && draft.pickupDate >= getLocalDateString();

  const priceItems = useMemo(
    () => draft.items.filter(isItemComplete).map((item) => ({
      item_type: item.itemType,
      length_inches: Number(item.lengthInches),
      width_inches: Number(item.widthInches),
      quantity: item.quantity,
    })),
    [draft.items],
  );
  const price = useQuery({
    queryKey: ['pickup-price', priceItems, draft.zone, draft.promoCode, draft.serviceType, user?.id],
    queryFn: () => calculateServerPrice(priceItems, draft.zone, draft.promoCode ?? undefined, user!.id, draft.serviceType),
    enabled: step === 'review' && itemsReady && collectionReady && !!user?.id,
    staleTime: 0,
  });
  const eta = useQuery({
    queryKey: ['pickup-eta', draft.zone, draft.pickupDate],
    queryFn: () => calculateETA(draft.zone, draft.pickupDate),
    enabled: step !== 'items' && collectionReady,
  });

  const index = STEPS.findIndex((entry) => entry.key === step);
  if (index === -1) return <Navigate to={`/portal/request-pickup/items${location.search}`} replace />;
  if (index > 0 && !itemsReady) return <Navigate to="/portal/request-pickup/items" replace />;
  if (index > 1 && !collectionReady) return <Navigate to="/portal/request-pickup/collection" replace />;

  const go = (next: (typeof STEPS)[number]['key']) => {
    navigate(`/portal/request-pickup/${next}`);
    window.scrollTo({ top: 0 });
  };
  const updateItem = (id: string, changes: Partial<DraftItem>) =>
    update({ items: draft.items.map((item) => (item.id === id ? { ...item, ...changes } : item)) });

  const shareLocation = () => {
    if (!navigator.geolocation) return void toast.error('This browser cannot share a location');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        update({ pickupLat: coords.latitude, pickupLng: coords.longitude });
        toast.success('Your location is saved with this pickup');
      },
      () => {
        setLocating(false);
        toast.error('We could not get your location. The address is enough.');
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const placeOrder = async (pay: 'now' | 'later') => {
    setSubmitting(pay);
    const result = await createOrder({
      items: draft.items.map((item) => ({
        name: item.name.trim() || typeLabel(item.itemType),
        itemType: item.itemType,
        quantity: item.quantity,
        lengthInches: Number(item.lengthInches),
        widthInches: Number(item.widthInches),
      })),
      zone: draft.zone,
      pickupAddress: draft.pickupAddress.trim(),
      pickupDate: draft.pickupDate,
      pickupLat: draft.pickupLat,
      pickupLng: draft.pickupLng,
      notes: draft.notes.trim() || undefined,
      serviceType: draft.serviceType,
      promoCode: draft.promoCode ?? undefined,
      requestId: draft.requestId,
    });
    if (!result.success || !result.order?.id) {
      setSubmitting(null);
      toast.error(result.error ?? 'Your order was not placed. Please try again.');
      return;
    }
    const { order } = result;
    clear();
    queryClient.invalidateQueries({ queryKey: ['customer', 'orders'] });
    toast.success(`Order ${order.trackingCode} is placed`);
    if (pay === 'later') {
      setDraft(newDraft());
      navigate(`/portal/orders/${order.trackingCode}`, { replace: true });
      return;
    }
    const phone = user?.phone ?? '';
    if (isValidPhoneNumber(phone)) {
      const payment = await initiateSTKPush({
        phoneNumber: phone,
        amount: order.total ?? 0,
        accountReference: order.id!,
        transactionDesc: `Payment for ${order.trackingCode}`,
      });
      if (payment.success && payment.redirectUrl) {
        window.location.assign(payment.redirectUrl);
        return;
      }
    }
    navigate(`/portal/orders/${order.trackingCode}/pay`, { replace: true });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-24 sm:pb-6">
      <PageHeader title="Request a pickup" description="Three short steps. Your answers are kept if you leave the page." />

      <ol className="grid grid-cols-3 gap-2" aria-label="Steps">
        {STEPS.map((entry, position) => {
          const open = position === 0 || (position === 1 && itemsReady) || (position === 2 && itemsReady && collectionReady);
          return (
            <li key={entry.key}>
              <button
                type="button"
                disabled={!open}
                aria-current={position === index ? 'step' : undefined}
                onClick={() => go(entry.key)}
                className={cn(
                  'w-full rounded-xl border px-3 py-2 text-left text-sm disabled:opacity-60',
                  position === index ? 'border-primary bg-primary/5 font-semibold text-primary' : 'text-muted-foreground',
                )}
              >
                {position + 1}. {entry.label}
              </button>
            </li>
          );
        })}
      </ol>

      {step === 'items' && (
        <>
          {lastOrder && !draft.items.some(isItemComplete) && (
            <Card className="border-primary/30 bg-primary/5">
              <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm">
                  <p className="font-semibold">Same as last time?</p>
                  <p className="text-muted-foreground">
                    {lastOrder.items.map((item) => `${item.quantity} x ${item.name}`).join(', ')}
                  </p>
                </div>
                <Button
                  variant="outline"
                  onClick={() => {
                    setDraft(draftFromOrder(lastOrder));
                    toast.success('Your last order is filled in. Check it and place the order.');
                    go('review');
                  }}
                >
                  <RotateCcw className="mr-2 h-4 w-4" /> Repeat last order
                </Button>
              </CardContent>
            </Card>
          )}

          {draft.items.map((item, position) => (
            <Card key={item.id}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Package className="h-4 w-4 text-primary" /> Item {position + 1}
                </CardTitle>
                {draft.items.length > 1 && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove item ${position + 1}`}
                    onClick={() => update({ items: draft.items.filter((entry) => entry.id !== item.id) })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap gap-2" role="group" aria-label="What is it?">
                  {ITEM_TYPES.map((type) => (
                    <Button
                      key={type.value}
                      type="button"
                      size="sm"
                      variant={item.itemType === type.value ? 'default' : 'outline'}
                      aria-pressed={item.itemType === type.value}
                      onClick={() => updateItem(item.id, { itemType: type.value })}
                    >
                      {type.label}
                    </Button>
                  ))}
                </div>
                {COMMON_SIZES[item.itemType] && (
                  <div className="space-y-2">
                    <Label>Common sizes</Label>
                    <div className="flex flex-wrap gap-2">
                      {COMMON_SIZES[item.itemType].map(([label, length, width]) => {
                        const chosen = item.lengthInches === String(length) && item.widthInches === String(width);
                        return (
                          <Button
                            key={label}
                            type="button"
                            size="sm"
                            variant={chosen ? 'secondary' : 'outline'}
                            aria-pressed={chosen}
                            onClick={() => updateItem(item.id, { lengthInches: String(length), widthInches: String(width) })}
                          >
                            {label}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <Label htmlFor={`length-${item.id}`}>Length (inches)</Label>
                    <Input
                      id={`length-${item.id}`} type="number" inputMode="decimal" min="1" value={item.lengthInches}
                      onChange={(event) => updateItem(item.id, { lengthInches: event.target.value })}
                    />
                  </div>
                  <div>
                    <Label htmlFor={`width-${item.id}`}>Width (inches)</Label>
                    <Input
                      id={`width-${item.id}`} type="number" inputMode="decimal" min="1" value={item.widthInches}
                      onChange={(event) => updateItem(item.id, { widthInches: event.target.value })}
                    />
                  </div>
                  <div>
                    <Label htmlFor={`quantity-${item.id}`}>How many</Label>
                    <Input
                      id={`quantity-${item.id}`} type="number" inputMode="numeric" min="1" max="50" value={item.quantity}
                      onChange={(event) => updateItem(item.id, { quantity: Math.max(1, parseInt(event.target.value, 10) || 1) })}
                    />
                  </div>
                </div>
                <div>
                  <Label htmlFor={`name-${item.id}`}>Name it (optional)</Label>
                  <Input
                    id={`name-${item.id}`} value={item.name} maxLength={80} placeholder="Living room carpet"
                    onChange={(event) => updateItem(item.id, { name: event.target.value })}
                  />
                </div>
              </CardContent>
            </Card>
          ))}

          <Button variant="outline" className="w-full" onClick={() => update({ items: [...draft.items, newDraftItem()] })}>
            <Plus className="mr-2 h-4 w-4" /> Add another item
          </Button>
          <p className="text-sm text-muted-foreground">
            A guess is fine. The driver measures at your door and you see the final price before anything is washed.
          </p>
          <div className="flex items-center justify-between gap-4 rounded-xl border bg-card p-4">
            <div>
              <p className="text-sm text-muted-foreground">Cleaning, estimated</p>
              <p className="text-lg font-bold">{money(estimate(draft.items))}</p>
            </div>
            <Button size="lg" disabled={!itemsReady} onClick={() => go('collection')}>
              Next <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </>
      )}

      {step === 'collection' && (
        <>
          <Card>
            <CardContent className="space-y-5 pt-6">
              {addresses.length > 0 && (
                <div className="space-y-2">
                  <Label>Saved addresses</Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {addresses.map((address) => (
                      <button
                        key={address.id}
                        type="button"
                        aria-pressed={draft.pickupAddress === address.addressLine}
                        onClick={() => update({
                          pickupAddress: address.addressLine, zone: address.zone,
                          pickupLat: address.latitude, pickupLng: address.longitude,
                        })}
                        className={cn(
                          'rounded-xl border p-3 text-left text-sm',
                          draft.pickupAddress === address.addressLine && 'border-primary bg-primary/5',
                        )}
                      >
                        <span className="font-semibold">{address.label}</span>
                        <span className="block text-muted-foreground">{address.addressLine}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="pickup-address">Pickup address</Label>
                <Input
                  id="pickup-address" value={draft.pickupAddress} autoComplete="street-address"
                  placeholder="45 Namanga Road, Kitengela"
                  onChange={(event) => update({ pickupAddress: event.target.value, pickupLat: undefined, pickupLng: undefined })}
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={shareLocation} disabled={locating}>
                    {locating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LocateFixed className="mr-2 h-4 w-4" />}
                    {draft.pickupLat ? 'Location added' : 'I am at this address now'}
                  </Button>
                  {GOOGLE_MAPS_KEY && (
                    <Button type="button" size="sm" variant="outline" onClick={() => setMapOpen(true)}>
                      <MapPin className="mr-2 h-4 w-4" /> Pick on the map
                    </Button>
                  )}
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="pickup-zone">Area</Label>
                  <Select value={draft.zone} onValueChange={(zone) => update({ zone })}>
                    <SelectTrigger id="pickup-zone"><SelectValue placeholder="Choose your area" /></SelectTrigger>
                    <SelectContent>
                      {zones.map((zone) => (
                        <SelectItem key={zone.id} value={zone.name}>
                          {zone.name} ({money(zone.base_delivery_fee)})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pickup-date">Pickup day</Label>
                  <Input
                    id="pickup-date" type="date" value={draft.pickupDate} min={getLocalDateString()}
                    onChange={(event) => update({ pickupDate: event.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label>How fast?</Label>
                <div className="grid grid-cols-2 gap-2">
                  {(['standard', 'express'] as const).map((service) => (
                    <button
                      key={service}
                      type="button"
                      aria-pressed={draft.serviceType === service}
                      onClick={() => update({ serviceType: service })}
                      className={cn(
                        'rounded-xl border p-3 text-left text-sm',
                        draft.serviceType === service && 'border-primary bg-primary/5',
                      )}
                    >
                      <span className="font-semibold">{service === 'standard' ? 'Standard' : 'Express'}</span>
                      <span className="block text-muted-foreground">
                        {service === 'standard' ? 'Our usual time' : 'First in the queue, for a small fee shown next'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="pickup-notes">Note for the driver (optional)</Label>
                <Textarea
                  id="pickup-notes" rows={2} maxLength={500} value={draft.notes} placeholder="Gate code or landmark"
                  onChange={(event) => update({ notes: event.target.value })}
                />
              </div>
            </CardContent>
          </Card>
          <div className="flex justify-between gap-3">
            <Button variant="outline" size="lg" onClick={() => go('items')}>
              <ArrowLeft className="mr-2 h-4 w-4" /> Items
            </Button>
            <Button size="lg" disabled={!collectionReady} onClick={() => go('review')}>
              See the price <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </>
      )}

      {step === 'review' && (
        <>
          <Card>
            <CardContent className="space-y-4 pt-6 text-sm">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-semibold">{draft.pickupAddress}</p>
                  <p className="text-muted-foreground">
                    {draft.zone}, pickup on{' '}
                    {new Date(`${draft.pickupDate}T00:00`).toLocaleDateString('en-KE', { weekday: 'long', day: 'numeric', month: 'long' })}
                  </p>
                  {eta.data && <p className="text-muted-foreground">Expected back: {eta.data.label} ({eta.data.date})</p>}
                </div>
                <Button variant="ghost" size="sm" onClick={() => go('collection')}>Change</Button>
              </div>
              <Separator />
              <div className="flex items-start justify-between gap-4">
                <ul className="space-y-1">
                  {draft.items.map((item) => (
                    <li key={item.id}>
                      {item.quantity} x {item.name.trim() || typeLabel(item.itemType)}{' '}
                      <span className="text-muted-foreground">({item.lengthInches}" x {item.widthInches}")</span>
                    </li>
                  ))}
                </ul>
                <Button variant="ghost" size="sm" onClick={() => go('items')}>Change</Button>
              </div>
              <Separator />
              {price.isPending ? (
                <Skeleton className="h-28" />
              ) : price.isError ? (
                <div className="space-y-2">
                  <p className="text-destructive">{price.error.message}</p>
                  <Button variant="outline" size="sm" onClick={() => price.refetch()}>Try again</Button>
                </div>
              ) : (
                <dl className="space-y-2">
                  {([
                    ['Cleaning', price.data.subtotal],
                    ['Pickup and delivery', price.data.delivery_fee],
                    ...(draft.serviceType === 'express' ? [['Express', price.data.express_surcharge ?? 0]] : []),
                    ...(price.data.discount > 0 ? [['Discount', -price.data.discount]] : []),
                    ['VAT (16%)', price.data.vat_amount],
                  ] as [string, number][]).map(([label, amount]) => (
                    <div key={label} className="flex justify-between">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd>{amount === 0 ? 'Free' : amount < 0 ? `- ${money(-amount)}` : money(amount)}</dd>
                    </div>
                  ))}
                  <div className="flex justify-between border-t pt-3 text-lg font-bold">
                    <dt>Total</dt>
                    <dd>{money(price.data.total)}</dd>
                  </div>
                </dl>
              )}
              <PromoCodeInput subtotal={price.data?.subtotal ?? 0} onApply={(code) => update({ promoCode: code })} />
            </CardContent>
          </Card>
          <p className="text-sm text-muted-foreground">
            Pay now and this price is fixed. Pay later and the driver confirms the sizes at pickup, and you are told right away if the price changes.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Button size="lg" variant="outline" disabled={!price.data || !!submitting} onClick={() => placeOrder('later')}>
              {submitting === 'later' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Place order, pay later
            </Button>
            <Button size="lg" disabled={!price.data || !!submitting} onClick={() => placeOrder('now')}>
              {submitting === 'now' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CreditCard className="mr-2 h-4 w-4" />}
              Place order and pay now
            </Button>
          </div>
        </>
      )}

      {GOOGLE_MAPS_KEY && (
        <LocationPickerModal
          open={mapOpen}
          onOpenChange={setMapOpen}
          onSelect={({ address, lat, lng }) => {
            const zone = extractZoneFromAddress(address);
            update({
              pickupAddress: address, pickupLat: lat, pickupLng: lng,
              ...(zone && zones.some((entry) => entry.name === zone) ? { zone } : {}),
            });
          }}
          initialCenter={draft.pickupLat && draft.pickupLng ? { lat: draft.pickupLat, lng: draft.pickupLng } : undefined}
          initialAddress={draft.pickupAddress}
        />
      )}
    </div>
  );
};

export default RequestPickup;
