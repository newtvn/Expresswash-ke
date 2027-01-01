/**
 * Supabase Edge Function: Payment Callback/IPN
 *
 * Public provider callback endpoint. For PesaPal, callbacks/IPNs only include
 * identifiers, so this function fetches authoritative transaction status before
 * updating the local payment projection through the idempotent database RPC.
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { logger } from '../_shared/logger.ts';
import { getPaymentProvider, type ProviderPaymentStatus } from '../_shared/paymentProviders.ts';

const allowedIps = (
  Deno.env.get('PAYMENT_CALLBACK_IPS') || ''
)
  .split(',')
  .map((ip) => ip.trim())
  .filter(Boolean);

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface NormalizedCallback {
  provider: 'pesapal';
  final: boolean;
  checkoutRequestId: string;
  merchantRequestId?: string;
  resultCode: number;
  resultDesc: string;
  amount?: number;
  mpesaReceiptNumber?: string;
  paymentMethod?: string;
  payerPhoneNumber?: string;
  notificationType?: string;
  raw: Record<string, unknown>;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function validateCallback(req: Request): boolean {
  const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || req.headers.get('x-real-ip')
    || 'unknown';

  if (allowedIps.length > 0 && !allowedIps.includes(clientIp)) {
    logger.warn('Payment callback from unlisted IP', { clientIp });
    return false;
  }

  return true;
}

async function parseIncomingPayload(req: Request): Promise<Record<string, unknown>> {
  const url = new URL(req.url);
  const queryParams = Object.fromEntries(url.searchParams.entries());

  if (req.method === 'GET') {
    return queryParams;
  }

  const text = await req.text();
  if (!text.trim()) {
    return queryParams;
  }

  const contentType = req.headers.get('content-type') || '';
  let body: Record<string, unknown> = {};

  if (contentType.includes('application/x-www-form-urlencoded')) {
    body = Object.fromEntries(new URLSearchParams(text).entries());
  } else {
    try {
      body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      body = {};
    }
  }

  return { ...body, ...queryParams };
}

function getFirstString(source: Record<string, unknown>, names: string[]): string | undefined {
  const lowered = new Map(
    Object.entries(source).map(([key, value]) => [key.toLowerCase(), value]),
  );

  for (const name of names) {
    const value = source[name] ?? lowered.get(name.toLowerCase());
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      return String(value);
    }
  }

  return undefined;
}

function isPesapalPayload(raw: Record<string, unknown>): boolean {
  return Boolean(getFirstString(raw, ['OrderTrackingId', 'orderTrackingId']));
}

async function normalizePesapalCallback(raw: Record<string, unknown>): Promise<NormalizedCallback> {
  const orderTrackingId = getFirstString(raw, ['OrderTrackingId', 'orderTrackingId']);
  if (!orderTrackingId) {
    throw new Error('Missing PesaPal OrderTrackingId');
  }

  const provider = getPaymentProvider();
  const status: ProviderPaymentStatus = await provider.getPaymentStatus(orderTrackingId);
  const merchantReference = getFirstString(raw, ['OrderMerchantReference', 'orderMerchantReference'])
    || status.providerReference;

  return {
    provider: 'pesapal',
    final: status.final,
    checkoutRequestId: orderTrackingId,
    merchantRequestId: merchantReference,
    resultCode: status.appResultCode,
    resultDesc: status.resultDescription,
    amount: status.amount,
    mpesaReceiptNumber: status.confirmationCode,
    paymentMethod: status.paymentMethod,
    payerPhoneNumber: status.payerPhoneNumber,
    notificationType: getFirstString(raw, ['OrderNotificationType', 'orderNotificationType']),
    raw: {
      callback: raw,
      transactionStatus: status.raw,
      providerStatus: status.providerStatus,
    },
  };
}

function pesapalAcknowledgement(callback: Partial<NormalizedCallback>, status: 200 | 500): Record<string, unknown> {
  return {
    orderNotificationType: callback.notificationType || 'IPNCHANGE',
    orderTrackingId: callback.checkoutRequestId || '',
    orderMerchantReference: callback.merchantRequestId || '',
    status,
  };
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  let callback: NormalizedCallback | null = null;

  try {
    if (!validateCallback(req)) {
      return jsonResponse({ error: 'Not allowed' }, 403);
    }

    const raw = await parseIncomingPayload(req);
    if (!isPesapalPayload(raw)) {
      return jsonResponse({ error: 'OrderTrackingId is required' }, 400);
    }

    // The message only names a payment. Its result is always read from PesaPal.
    callback = await normalizePesapalCallback(raw);
    logger.info('Payment callback checked with provider', {
      checkoutRequestId: callback.checkoutRequestId,
      merchantRequestId: callback.merchantRequestId,
      resultCode: callback.resultCode,
      final: callback.final,
    });

    // The customer is still paying: PesaPal writes again when it is settled.
    if (!callback.final) {
      return jsonResponse(pesapalAcknowledgement(callback, 200));
    }

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: result, error: processError } = await supabase.rpc('process_payment_callback', {
      p_checkout_request_id: callback.checkoutRequestId,
      p_merchant_request_id: callback.merchantRequestId ?? null,
      p_result_code: callback.resultCode,
      p_result_desc: callback.resultDesc,
      p_amount: callback.amount ?? null,
      p_mpesa_receipt_number: callback.mpesaReceiptNumber || null,
      p_provider_payload: callback.raw,
      p_payer_phone_number: callback.payerPhoneNumber || null,
    });
    const processResult = result as { success?: boolean; error?: string } | null;

    if (processError || processResult?.success === false) {
      logger.error('Error processing payment callback', {
        error: processError?.message || processResult?.error || 'Payment callback rejected',
        checkoutRequestId: callback.checkoutRequestId,
      });
      return jsonResponse(pesapalAcknowledgement(callback, 500));
    }

    // The database updates the order, the ledger and the customer's messages.
    return jsonResponse(pesapalAcknowledgement(callback, 200));
  } catch (error) {
    logger.error('Callback processing error', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return callback
      ? jsonResponse(pesapalAcknowledgement(callback, 500))
      : jsonResponse({ error: 'Payment could not be checked. Please try again.' }, 502);
  }
});
