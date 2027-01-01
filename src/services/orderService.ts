import { supabase } from '@/lib/supabase';
import { Order, OrderItem, TrackingResponse, PaginatedResponse, OrderSource } from '@/types';
import { retrySupabaseQuery } from '@/lib/retryUtils';
import { orderLogger } from '@/lib/logger';
import { getHolidayDates } from './holidayService';
import { ORDER_STATUS } from '@/constants/orderStatus';

export interface OrderListFilters {
  status?: number;
  zone?: string;
  search?: string;
  customerId?: string;
  page: number;
  limit: number;
}

export interface PickupRequestItem {
  name: string;
  itemType: string;
  quantity: number;
  lengthInches: number;
  widthInches: number;
}

/** What the customer chose. The server works out every price. */
export interface CreateOrderPayload {
  items: PickupRequestItem[];
  zone: string;
  pickupAddress: string;
  pickupDate: string;
  pickupLat?: number;
  pickupLng?: number;
  notes?: string;
  serviceType?: 'standard' | 'express';
  promoCode?: string;
  /** The same id sent twice gives one order. */
  requestId?: string;
  /** Office only: a walk-in, phone or WhatsApp order for someone else. */
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  orderSource?: OrderSource;
}

function mapOrder(row: Record<string, unknown>, items: Record<string, unknown>[]): Order {
  return {
    id: row.id as string,
    trackingCode: row.tracking_code as string,
    customerId: (row.customer_id as string) ?? undefined,
    customerName: row.customer_name as string,
    customerPhone: (row.customer_phone as string) ?? undefined,
    status: row.status as number,
    items: items.map((i) => ({
      name: i.name as string,
      quantity: i.quantity as number,
      itemType: (i.item_type as string) ?? undefined,
      lengthInches: (i.length_inches as number) ?? undefined,
      widthInches: (i.width_inches as number) ?? undefined,
      unitPrice: (i.unit_price as number) ?? undefined,
      totalPrice: (i.total_price as number) ?? undefined,
    })),
    pickupDate: row.pickup_date as string,
    estimatedDelivery: row.estimated_delivery as string,
    zone: row.zone as string,
    pickupAddress: (row.pickup_address as string) ?? undefined,
    subtotal: (row.subtotal as number) ?? undefined,
    deliveryFee: (row.delivery_fee as number) ?? undefined,
    expressFee: Number(row.express_fee ?? 0),
    discount: Number(row.discount ?? 0),
    promoCode: (row.promo_code as string) ?? undefined,
    serviceType: (row.service_type as string) ?? 'standard',
    paymentStatus: (row.payment_status as string) ?? undefined,
    pickupLat: (row.pickup_lat as number) ?? undefined,
    pickupLng: (row.pickup_lng as number) ?? undefined,
    driverStartedAt: (row.driver_started_at as string) ?? undefined,
    measuredAt: (row.measured_at as string) ?? undefined,
    vat: (row.vat as number) ?? undefined,
    total: (row.total as number) ?? undefined,
    notes: (row.notes as string) ?? undefined,
    driverName: (row.driver_name as string) ?? undefined,
    driverPhone: (row.driver_phone as string) ?? undefined,
    driverId: (row.driver_id as string) ?? undefined,
    orderSource: ((row.order_source as OrderSource) ?? 'app'),
    createdAt: (row.created_at as string) ?? undefined,
    updatedAt: (row.updated_at as string) ?? undefined,
  };
}

// Calculate ETA based on zone with business day logic
// Rules:
// - Kitengela/Athi River: Same day delivery (if ordered early) or next business day
// - Greater Nairobi (Westlands, etc.): 2 business days (48 hours, skip weekends and holidays)
// - Deliveries only Monday to Friday (excluding holidays)
// - Example: Order Monday in Nairobi → Delivered Wednesday (if no holidays)
export async function calculateETA(
  zone: string,
  pickupDate?: string,
): Promise<{ label: string; date: string }> {
  const now = new Date();
  const requestedPickup = pickupDate
    ? new Date(`${pickupDate}T12:00:00`)
    : null;
  const startsOnFuturePickup = requestedPickup !== null
    && !Number.isNaN(requestedPickup.getTime())
    && requestedPickup > now;
  // Cleaning cannot finish before the items have been collected. Use noon for
  // date-only pickup values so timezone conversion cannot shift the day.
  const processingStart = startsOnFuturePickup ? requestedPickup : now;
  const z = zone.toLowerCase();

  let businessDaysToAdd = 0;
  let label = '';

  // Determine business days based on zone
  if (z.includes('kitengela') || z.includes('athi river')) {
    businessDaysToAdd = 0; // Same day / Next business day
    label = 'Same Day / Next Business Day';
  } else if (z.includes('syokimau')) {
    businessDaysToAdd = 1; // 1 business day
    label = '1 Business Day';
  } else if (z.includes('nairobi') || z.includes('westlands') || z.includes('karen') ||
             z.includes('ngong') || z.includes('langata')) {
    businessDaysToAdd = 2; // 2 business days (48 hours)
    label = '2 Business Days (48 hours)';
  } else {
    // Other zones - 3 business days
    businessDaysToAdd = 3;
    label = '3 Business Days';
  }

  // Fetch holidays within the next 30 days with error handling
  const endDate = new Date(processingStart);
  endDate.setDate(endDate.getDate() + 30);
  const holidays = await getHolidayDates(
    new Date(processingStart),
    endDate
  ).catch(err => {
    orderLogger.warn('Failed to fetch holidays for ETA calculation', err);
    return []; // Continue without holidays if fetch fails
  });
  const holidaySet = new Set(holidays.map(h => h.toISOString().split('T')[0]));

  // Helper function to check if a date is a holiday
  const isHoliday = (date: Date): boolean => {
    return holidaySet.has(date.toISOString().split('T')[0]);
  };

  // Helper function to check if a date is a business day (Mon-Fri, not holiday)
  const isBusinessDay = (date: Date): boolean => {
    return date.getDay() !== 0 && date.getDay() !== 6 && !isHoliday(date);
  };

  // Calculate delivery date, adding only business days (Mon-Fri, excluding holidays)
  const eta = new Date(processingStart);
  let addedDays = 0;

  while (addedDays < businessDaysToAdd) {
    eta.setDate(eta.getDate() + 1);

    // Skip weekends and holidays
    if (isBusinessDay(eta)) {
      addedDays++;
    }
  }

  // If same day delivery but it's already late, weekend, or holiday, move to next business day
  if (businessDaysToAdd === 0) {
    // The 2 PM cut-off applies only to a pickup happening today. Future pickups
    // remain eligible for same-day delivery on the selected pickup date.
    const afterSameDayCutoff = !startsOnFuturePickup && now.getHours() >= 14;
    if (afterSameDayCutoff) {
      eta.setDate(eta.getDate() + 1);
    }
  }

  // Final check: ensure delivery is on a business day (with safety limit)
  let safety = 0;
  while (!isBusinessDay(eta) && safety++ < 365) {
    eta.setDate(eta.getDate() + 1);
  }

  return { label, date: eta.toISOString().split('T')[0] };
}

// Pricing constants
export const PRICING = {
  pricePerSqInch: {
    carpet: 0.35,
    rug: 0.40,
    curtain: 0.30,
    sofa: 0.50,
    mattress: 0.25,
    chair: 0.45,
    pillow: 0.20,
    other: 0.35,
  } as Record<string, number>,
  deliveryFees: {
    kitengela: 300,
    'athi river': 300,
    syokimau: 350,
    nairobi: 500,
    other: 600,
  } as Record<string, number>,
  vatRate: 0.16,
  minimumOrder: 500,
};

export function getDeliveryFee(zone: string, loyaltyTier?: string): number {
  if (loyaltyTier === 'gold' || loyaltyTier === 'platinum') return 0;
  const z = zone.toLowerCase();
  for (const [key, fee] of Object.entries(PRICING.deliveryFees)) {
    if (z.includes(key)) return fee;
  }
  return PRICING.deliveryFees.other;
}

export function getPricePerSqInch(itemType: string): number {
  const t = itemType.toLowerCase();
  return PRICING.pricePerSqInch[t] ?? PRICING.pricePerSqInch.other;
}

export function calculateItemPrice(
  itemType: string,
  lengthInches: number,
  widthInches: number,
  quantity: number,
): { sqInches: number; pricePerSqInch: number; unitPrice: number; totalPrice: number } {
  const sqInches = lengthInches * widthInches;
  const pricePerSqInch = getPricePerSqInch(itemType);
  const unitPrice = Math.round(sqInches * pricePerSqInch);
  const totalPrice = unitPrice * quantity;
  return { sqInches, pricePerSqInch, unitPrice, totalPrice };
}

export const createOrder = async (
  payload: CreateOrderPayload,
): Promise<{ success: boolean; order?: Order; error?: string }> => {
  try {
    const eta = await calculateETA(payload.zone, payload.pickupDate);
    const { data, error } = await supabase.rpc('place_order', {
      p_order: {
        items: payload.items.map((item) => ({
          name: item.name,
          item_type: item.itemType,
          length_inches: item.lengthInches,
          width_inches: item.widthInches,
          quantity: item.quantity,
        })),
        zone: payload.zone,
        pickup_date: payload.pickupDate,
        pickup_address: payload.pickupAddress,
        pickup_lat: payload.pickupLat ?? null,
        pickup_lng: payload.pickupLng ?? null,
        notes: payload.notes ?? null,
        service_type: payload.serviceType ?? 'standard',
        promo_code: payload.promoCode ?? null,
        estimated_delivery: eta.date,
        request_id: payload.requestId ?? null,
        ...(payload.orderSource
          ? {
              order_source: payload.orderSource,
              customer_id: payload.customerId ?? null,
              customer_name: payload.customerName ?? null,
              customer_phone: payload.customerPhone ?? null,
            }
          : {}),
      },
    });
    if (error || !data) {
      orderLogger.warn('Order not placed', { error: error?.message });
      return { success: false, error: error?.message ?? 'Your order was not placed. Please try again.' };
    }
    return { success: true, order: mapOrder(data as Record<string, unknown>, []) };
  } catch (error) {
    orderLogger.error('Unexpected error placing order', error instanceof Error ? error : new Error(String(error)));
    return { success: false, error: 'Your order was not placed. Check your connection and try again.' };
  }
};

/** Public tracking shows progress only: no address, phone number or price. */
export const trackOrder = async (trackingCode: string): Promise<TrackingResponse> => {
  const { data, error } = await retrySupabaseQuery(
    () => supabase.rpc('track_order', { p_code: trackingCode.trim() }),
    { maxRetries: 2 },
  );
  if (error) return { success: false, error: 'Tracking is not available right now. Please try again shortly.' };
  if (!data) return { success: false, error: 'Order not found. Please check your tracking code.' };
  const row = data as Record<string, unknown>;
  return {
    success: true,
    order: {
      ...mapOrder({ ...row, customer_name: '', driver_name: row.driver_first_name }, (row.items as Record<string, unknown>[]) ?? []),
      history: (row.history as Order['history']) ?? [],
    },
  };
};

export const getOrders = async (
  filters: OrderListFilters = { page: 1, limit: 10 },
): Promise<PaginatedResponse<Order>> => {
  // Use Supabase join to fetch orders with items in single query
  let query = supabase.from('orders').select('*, order_items(*)', { count: 'exact' });

  if (filters.status !== undefined) {
    query = query.eq('status', filters.status);
  }
  if (filters.customerId) {
    query = query.eq('customer_id', filters.customerId);
  }
  if (filters.zone) {
    query = query.ilike('zone', filters.zone);
  }
  if (filters.search) {
    query = query.or(
      `tracking_code.ilike.%${filters.search}%,customer_name.ilike.%${filters.search}%,zone.ilike.%${filters.search}%`,
    );
  }

  const start = (filters.page - 1) * filters.limit;
  query = query.range(start, start + filters.limit - 1).order('created_at', { ascending: false });

  const { data: ordersWithItems, count, error } = await query;

  if (error || !ordersWithItems) {
    return { data: [], total: 0, page: filters.page, limit: filters.limit, totalPages: 0 };
  }

  // Map orders with their embedded items
  const data = ordersWithItems.map((orderData) => {
    const { order_items, ...order } = orderData as Record<string, unknown> & { order_items: Record<string, unknown>[] };
    return mapOrder(order, order_items ?? []);
  });
  const total = count ?? 0;

  return {
    data,
    total,
    page: filters.page,
    limit: filters.limit,
    totalPages: Math.ceil(total / filters.limit),
  };
};

export const getCustomerOrders = async (
  customerId: string,
  filters: Omit<OrderListFilters, 'page' | 'limit'> & { page?: number; limit?: number } = {},
): Promise<PaginatedResponse<Order>> => {
  const page = filters.page ?? 1;
  const limit = filters.limit ?? 10;

  // Use Supabase join to fetch orders with items in single query
  let query = supabase
    .from('orders')
    .select('*, order_items(*)', { count: 'exact' })
    .eq('customer_id', customerId);

  if (filters.status !== undefined) query = query.eq('status', filters.status);
  if (filters.search) {
    query = query.or(`tracking_code.ilike.%${filters.search}%`);
  }

  const start = (page - 1) * limit;
  query = query.range(start, start + limit - 1).order('created_at', { ascending: false });

  const { data: ordersWithItems, count, error } = await query;
  if (error || !ordersWithItems) {
    return { data: [], total: 0, page, limit, totalPages: 0 };
  }

  // Map orders with their embedded items
  const data = ordersWithItems.map((orderData) => {
    const { order_items, ...order } = orderData as Record<string, unknown> & { order_items: Record<string, unknown>[] };
    return mapOrder(order, order_items ?? []);
  });
  const total = count ?? 0;

  return {
    data,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Takes the tracking code from a web address. An older link can hold the order id. */
export const getOrderById = async (trackingCode: string): Promise<Order | null> => {
  if (UUID.test(trackingCode)) return getOrderByUUID(trackingCode);

  // Use JOIN to fetch order and items in a single query (optimized!)
  const { data: order } = await supabase
    .from('orders')
    .select('*, order_items(*)')
    .ilike('tracking_code', trackingCode)
    .maybeSingle();

  if (!order) return null;

  // Extract items from the joined data
  const items = (order.order_items as Record<string, unknown>[]) ?? [];
  // Remove the nested items from order object before mapping
  const { order_items, ...orderData } = order;

  return mapOrder(orderData, items);
};

export const getOrderByUUID = async (orderId: string): Promise<Order | null> => {
  // Use JOIN to fetch order and items in a single query (optimized!)
  const { data: order } = await supabase
    .from('orders')
    .select('*, order_items(*)')
    .eq('id', orderId)
    .single();

  if (!order) return null;

  // Extract items from the joined data
  const items = (order.order_items as Record<string, unknown>[]) ?? [];
  // Remove the nested items from order object before mapping
  const { order_items, ...orderData } = order;

  return mapOrder(orderData, items);
};

export const updateOrderStatus = async (
  orderIdentifier: string,
  newStatus: number,
): Promise<{ success: boolean; order?: Order; error?: string }> => {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    .test(orderIdentifier);
  const lookup = supabase.from('orders').select('id, tracking_code');
  const { data: existing } = isUuid
    ? await lookup.eq('id', orderIdentifier).single()
    : await lookup.ilike('tracking_code', orderIdentifier).single();

  if (!existing) return { success: false, error: 'Order not found' };

  const { error } = await supabase
    .from('orders')
    .update({ status: newStatus, updated_at: new Date().toISOString() })
    .eq('id', existing.id);

  if (error) return { success: false, error: error.message };

  const order = await getOrderByUUID(existing.id);
  return { success: true, order: order ?? undefined };
};

export const bulkUpdateOrderStatus = async (
  orderIds: string[],
  newStatus: number,
): Promise<{ success: boolean; updated: number; error?: string }> => {
  const { data: updated, error } = await supabase
    .from('orders')
    .update({ status: newStatus, updated_at: new Date().toISOString() })
    .in('id', orderIds)
    .select('id');

  if (error) return { success: false, updated: 0, error: error.message };
  return { success: true, updated: updated?.length ?? orderIds.length };
};

export const assignDriverToOrder = async (
  orderId: string,
  driverId: string,
): Promise<{ success: boolean; error?: string }> => {
  const { error } = await supabase.rpc('assign_order_driver', { p_order_id: orderId, p_driver_id: driverId });
  return error ? { success: false, error: error.message } : { success: true };
};

export const cancelOrder = async (
  trackingCode: string,
): Promise<{ success: boolean; message: string }> => {
  const order = await getOrderById(trackingCode);
  if (!order) {
    return { success: false, message: 'Order not found' };
  }
  if (order.status >= ORDER_STATUS.PICKED_UP) {
    return { success: false, message: 'Your items have already been collected, so please call us to cancel' };
  }

  const { error } = await supabase
    .from('orders')
    .update({ status: ORDER_STATUS.CANCELLED, updated_at: new Date().toISOString() })
    .ilike('tracking_code', trackingCode);

  if (error) return { success: false, message: error.message || 'The order was not cancelled' };
  return { success: true, message: 'Order cancelled successfully' };
};

export const getOrdersByCustomer = async (
  customerId: string,
  filters: Omit<OrderListFilters, 'customerId'> = { page: 1, limit: 20 },
): Promise<PaginatedResponse<Order>> => {
  return getOrders({ ...filters, customerId });
};

export const getOrderStats = async (): Promise<{
  total: number;
  pending: number;
  inProgress: number;
  delivered: number;
  cancelled: number;
  byStatus: Record<number, number>;
}> => {
  const { data, error } = await supabase.rpc('get_order_stats');
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) {
    return { total: 0, pending: 0, inProgress: 0, delivered: 0, cancelled: 0, byStatus: {} };
  }

  const rawByStatus = (row.by_status ?? {}) as Record<string, number>;
  const byStatus = Object.fromEntries(
    Object.entries(rawByStatus).map(([status, count]) => [Number(status), Number(count)]),
  ) as Record<number, number>;

  return {
    total: Number(row.total) || 0,
    pending: Number(row.pending) || 0,
    inProgress: Number(row.in_progress) || 0,
    delivered: Number(row.delivered) || 0,
    cancelled: Number(row.cancelled) || 0,
    byStatus,
  };
};

/**
 * Fetch all active orders assigned to a specific driver directly from the orders table.
 * This is the primary data source for the driver dashboard/pickup pages.
 */
export const getDriverAssignedOrders = async (driverId: string): Promise<Order[]> => {
  const { data, error } = await supabase
    .from('orders')
    .select('*, order_items(*)')
    .eq('driver_id', driverId)
    .not('status', 'in', `(${ORDER_STATUS.CANCELLED},${ORDER_STATUS.DELIVERED},${ORDER_STATUS.REFUNDED})`)
    .order('created_at', { ascending: false });

  if (error || !data) return [];

  return data.map((orderData) => {
    const { order_items, ...order } = orderData as Record<string, unknown> & { order_items: Record<string, unknown>[] };
    return mapOrder(order, order_items ?? []);
  });
};

/** What a driver may see before accepting: the area, not the customer. */
export interface AvailablePickup {
  id: string;
  trackingCode: string;
  zone: string;
  area: string;
  pickupDate: string;
  serviceType: string;
  itemCount: number;
  sameZone: boolean;
}

export const getAvailablePickups = async (): Promise<AvailablePickup[]> => {
  const { data, error } = await supabase.rpc('list_available_pickups');
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    id: row.id as string,
    trackingCode: row.tracking_code as string,
    zone: row.zone as string,
    area: (row.area as string) ?? '',
    pickupDate: row.pickup_date as string,
    serviceType: (row.service_type as string) ?? 'standard',
    itemCount: Number(row.item_count ?? 0),
    sameZone: Boolean(row.same_zone),
  }));
};

/** First driver to accept gets the order. */
export const acceptOrderPickup = async (orderId: string): Promise<{ success: boolean; error?: string }> => {
  const { error } = await supabase.rpc('accept_order', { p_order_id: orderId });
  return error ? { success: false, error: error.message } : { success: true };
};

/** Confirms the sizes at the door. The server sets the new price and tells the customer. */
export const pickUpOrder = async (
  orderId: string,
  items: PickupRequestItem[],
): Promise<{ total: number; previousTotal: number; repriced: boolean }> => {
  const { data, error } = await supabase.rpc('pick_up_order', {
    p_order_id: orderId,
    p_items: items.map((item) => ({
      name: item.name,
      item_type: item.itemType,
      length_inches: item.lengthInches,
      width_inches: item.widthInches,
      quantity: item.quantity,
    })),
  });
  if (error) throw new Error(error.message);
  const row = data as Record<string, unknown>;
  return {
    total: Number(row.total ?? 0),
    previousTotal: Number(row.previous_total ?? row.total ?? 0),
    repriced: Boolean(row.repriced),
  };
};

export interface OrderLive {
  status: number;
  onTheWay: boolean;
  startedAt?: string;
  driverName: string;
  driverPhone?: string;
  vehiclePlate?: string;
  driver?: { lat: number; lng: number };
  seenAt?: string;
  destination?: { lat: number; lng: number };
  address?: string;
}

/** The driver is visible only while on the way to this customer. */
export const getOrderLive = async (orderId: string): Promise<OrderLive | null> => {
  const { data, error } = await supabase.rpc('get_order_live', { p_order_id: orderId });
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data as Record<string, unknown>;
  const point = (lat: unknown, lng: unknown) =>
    typeof lat === 'number' && typeof lng === 'number' ? { lat, lng } : undefined;
  return {
    status: row.status as number,
    onTheWay: Boolean(row.on_the_way),
    startedAt: (row.started_at as string) ?? undefined,
    driverName: (row.driver_name as string) ?? '',
    driverPhone: (row.driver_phone as string) ?? undefined,
    vehiclePlate: (row.vehicle_plate as string) ?? undefined,
    driver: point(row.lat, row.lng),
    seenAt: (row.seen_at as string) ?? undefined,
    destination: point(row.to_lat, row.to_lng),
    address: (row.address as string) ?? undefined,
  };
};
