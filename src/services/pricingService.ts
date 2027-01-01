import { supabase } from '@/lib/supabase';
import { retrySupabaseQuery } from '@/lib/retryUtils';

export interface PricingConfig {
  pricePerSqInch: {
    carpet: number;
    rug: number;
    curtain: number;
    sofa: number;
    mattress: number;
    chair: number;
    pillow: number;
    other: number;
  };
  deliveryFees: {
    kitengela: number;
    'athi river': number;
    syokimau: number;
    nairobi: number;
    other: number;
  };
  vatRate: number;
  minimumOrder: number;
  /** Added when the customer picks express. 500 when not set. */
  expressFee?: number;
}

export interface PricingConfigResponse {
  id: string;
  config: PricingConfig;
  updated_at: string;
  updated_by: string;
}

// Validation constants
const MIN_PRICE_PER_SQ_INCH = 0.1; // KES
const MAX_PRICE_PER_SQ_INCH = 10.0; // KES
const MIN_DELIVERY_FEE = 100; // KES
const MAX_DELIVERY_FEE = 2000; // KES
const MIN_VAT_RATE = 0.0; // 0%
const MAX_VAT_RATE = 0.3; // 30%
const MIN_ORDER_AMOUNT = 100; // KES

/**
 * Validate pricing configuration before saving
 */
export function validatePricingConfig(config: PricingConfig): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  // Validate item prices
  Object.entries(config.pricePerSqInch).forEach(([key, value]) => {
    if (value < MIN_PRICE_PER_SQ_INCH || value > MAX_PRICE_PER_SQ_INCH) {
      errors.push(`${key} price must be between ${MIN_PRICE_PER_SQ_INCH} and ${MAX_PRICE_PER_SQ_INCH} KES`);
    }
  });

  // Validate delivery fees
  Object.entries(config.deliveryFees).forEach(([key, value]) => {
    if (value < MIN_DELIVERY_FEE || value > MAX_DELIVERY_FEE) {
      errors.push(`${key} delivery fee must be between ${MIN_DELIVERY_FEE} and ${MAX_DELIVERY_FEE} KES`);
    }
  });

  // Validate VAT rate
  if (config.vatRate < MIN_VAT_RATE || config.vatRate > MAX_VAT_RATE) {
    errors.push(`VAT rate must be between ${MIN_VAT_RATE * 100}% and ${MAX_VAT_RATE * 100}%`);
  }

  if (config.expressFee !== undefined && !(config.expressFee >= 0 && config.expressFee <= 10000)) {
    errors.push('The express fee must be between 0 and 10,000 KES');
  }

  // Validate minimum order
  if (config.minimumOrder < MIN_ORDER_AMOUNT) {
    errors.push(`Minimum order must be at least ${MIN_ORDER_AMOUNT} KES`);
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Get the current pricing configuration
 */
export async function getPricingConfig(): Promise<{ success: boolean; config?: PricingConfig; error?: string }> {
  try {
    const { data, error } = await retrySupabaseQuery(
      () => supabase
        .from('system_config')
        .select('*')
        .eq('id', 'pricing')
        .maybeSingle(),
      { maxRetries: 2 }
    );

    if (error || !data) {
      return { success: false, error: 'Failed to fetch pricing configuration' };
    }

    return { success: true, config: data.config as PricingConfig };
  } catch (error) {
    return { success: false, error: 'An unexpected error occurred' };
  }
}

/**
 * Update pricing configuration
 * Requires super_admin role
 */
export async function updatePricingConfig(
  config: PricingConfig,
  userId: string,
): Promise<{ success: boolean; message?: string; errors?: string[] }> {
  // Validate configuration
  const validation = validatePricingConfig(config);
  if (!validation.valid) {
    return { success: false, errors: validation.errors };
  }

  try {
    const { error } = await retrySupabaseQuery(
      () => supabase
        .from('system_config')
        .upsert({
          id: 'pricing',
          config,
          updated_at: new Date().toISOString(),
          updated_by: userId,
        }),
      { maxRetries: 3 }
    );

    if (error) {
      return { success: false, message: error.message };
    }

    // Log the pricing change to audit logs
    const { data: profile } = await supabase
      .from('profiles')
      .select('name, role')
      .eq('id', userId)
      .single();

    // Non-critical audit log - don't let it break the save
    try {
      await supabase.from('audit_logs').insert({
        user_id: userId,
        user_name: profile?.name ?? 'Unknown',
        user_role: profile?.role ?? 'admin',
        action: 'update_pricing',
        entity: 'system_config',
        entity_id: 'pricing',
        details: JSON.stringify({ config }),
        ip_address: 'client',
        timestamp: new Date().toISOString(),
      });
    } catch {
      // Audit log failure is non-critical
    }

    return { success: true, message: 'Pricing configuration updated successfully' };
  } catch (error) {
    return { success: false, message: 'An unexpected error occurred while updating pricing' };
  }
}

// ── Server-Side Pricing Validation ───────────────────────────────────

export interface ServerPriceItem {
  item_type: string;
  length_inches: number;
  width_inches: number;
  quantity: number;
}

export interface ServerPriceResult {
  subtotal: number;
  delivery_fee: number;
  express_surcharge?: number;
  discount: number;
  vat_rate: number;
  vat_amount: number;
  total: number;
  zone: string;
  promo_code: string | null;
  items: Array<{
    item_type: string;
    length_inches: number;
    width_inches: number;
    quantity: number;
    rate: number;
    sq_inches: number;
    unit_price: number;
    total: number;
  }>;
}

/**
 * Call the server-side calculate_order_pricing() function
 * for authoritative price validation.
 *
 * @param customerId - Optional customer UUID for per-customer promo usage checks.
 *                     When provided, the server enforces usage_per_customer limits.
 */
export async function calculateServerPrice(
  items: ServerPriceItem[],
  zoneName: string,
  promoCode?: string,
  customerId?: string,
  serviceType?: string,
): Promise<ServerPriceResult> {
  const { data, error } = await supabase.rpc('calculate_order_pricing', {
    p_items: items,
    p_zone_name: zoneName,
    p_promo_code: promoCode ?? null,
    p_customer_id: customerId ?? null,
    p_service_type: serviceType ?? null,
  });

  if (error) {
    throw new Error(error.message ?? 'Server pricing calculation failed');
  }

  return data as ServerPriceResult;
}

/**
 * Get pricing change history from audit logs
 */
export async function getPricingHistory(limit = 10): Promise<{
  success: boolean;
  history?: Array<{
    id: string;
    userId: string;
    userName: string;
    timestamp: string;
    changes: PricingConfig;
  }>;
}> {
  try {
    const { data, error } = await retrySupabaseQuery(
      () => supabase
        .from('audit_logs')
        .select('*')
        .eq('action', 'update_pricing')
        .order('timestamp', { ascending: false })
        .limit(limit),
      { maxRetries: 2 }
    );

    if (error || !data) {
      return { success: false };
    }

    const history = data.map((log) => ({
      id: log.id as string,
      userId: log.user_id as string,
      userName: (log.user_name as string) ?? 'Unknown',
      timestamp: log.timestamp as string,
      changes: (() => { try { return JSON.parse(log.details as string)?.config; } catch { return null; } })() as PricingConfig,
    }));

    return { success: true, history };
  } catch (error) {
    return { success: false };
  }
}
