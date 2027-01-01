export interface OrderItem {
  name: string;
  quantity: number;
  itemType?: string;
  lengthInches?: number;
  widthInches?: number;
  unitPrice?: number;
  totalPrice?: number;
}

export interface OrderStage {
  id: number;
  name: string;
  icon: string;
  description: string;
}

export type OrderSource = 'app' | 'walkin' | 'call' | 'whatsapp';

export interface Order {
  id?: string;
  trackingCode: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  status: number;
  items: OrderItem[];
  pickupDate: string;
  estimatedDelivery: string;
  zone: string;
  pickupAddress?: string;
  subtotal?: number;
  deliveryFee?: number;
  vat?: number;
  total?: number;
  notes?: string;
  driverName?: string;
  driverPhone?: string;
  driverId?: string;
  orderSource?: OrderSource;
  createdAt?: string;
  updatedAt?: string;
  expressFee?: number;
  discount?: number;
  promoCode?: string;
  serviceType?: string;
  paymentStatus?: string;
  pickupLat?: number;
  pickupLng?: number;
  driverStartedAt?: string;
  measuredAt?: string;
  history?: { status: number; at: string }[];
}

export interface TrackingResponse {
  success: boolean;
  order?: Order;
  error?: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
