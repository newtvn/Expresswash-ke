import { supabase } from '@/lib/supabase';
import { retrySupabaseQuery } from '@/lib/retryUtils';
import {
  LoyaltyAccount,
  LoyaltyTransaction,
  Reward,
  Referral,
} from '@/types';

// ── Helpers ───────────────────────────────────────────────────────────

function mapLoyaltyAccount(row: Record<string, unknown>): LoyaltyAccount {
  return {
    customerId: row.customer_id as string,
    customerName: row.customer_name as string,
    points: row.points as number,
    tier: row.tier as LoyaltyAccount['tier'],
    tierProgress: row.tier_progress as number,
    lifetimePoints: row.lifetime_points as number,
    nextTier: (row.next_tier as LoyaltyAccount['tier']) ?? undefined,
    pointsToNextTier: (row.points_to_next_tier as number) ?? undefined,
  };
}

function mapTransaction(row: Record<string, unknown>): LoyaltyTransaction {
  return {
    id: row.id as string,
    customerId: row.customer_id as string,
    points: row.points as number,
    type: row.type as LoyaltyTransaction['type'],
    description: row.description as string,
    orderId: (row.order_id as string) ?? undefined,
    balanceAfter: row.balance_after as number,
    createdAt: row.created_at as string,
  };
}

function mapReward(row: Record<string, unknown>): Reward {
  return {
    id: row.id as string,
    name: row.name as string,
    description: row.description as string,
    pointsCost: row.points_cost as number,
    discountType: row.discount_type as Reward['discountType'],
    discountValue: row.discount_value as number,
    isActive: row.is_active as boolean,
    validUntil: (row.valid_until as string) ?? undefined,
  };
}

function mapReferral(row: Record<string, unknown>): Referral {
  return {
    id: row.id as string,
    referrerId: row.referrer_id as string,
    referrerName: row.referrer_name as string,
    refereeId: (row.referee_id as string) ?? undefined,
    refereeName: (row.referee_name as string) ?? undefined,
    refereeEmail: row.referee_email as string,
    referralCode: row.referral_code as string,
    status: row.status as Referral['status'],
    pointsEarned: row.points_earned as number,
    createdAt: row.created_at as string,
    completedAt: (row.completed_at as string) ?? undefined,
  };
}

// ── Public API ────────────────────────────────────────────────────────

export const getLoyaltyAccount = async (
  customerId: string,
): Promise<LoyaltyAccount | null> => {
  const { data } = await retrySupabaseQuery(
    () => supabase.from('loyalty_accounts').select('*').eq('customer_id', customerId).maybeSingle(),
    { maxRetries: 2 }
  );

  return data ? mapLoyaltyAccount(data) : null;
};

export const getLoyaltyTransactions = async (
  customerId: string,
): Promise<LoyaltyTransaction[]> => {
  const { data, error } = await retrySupabaseQuery(
    () => supabase
      .from('loyalty_transactions')
      .select('*')
      .eq('customer_id', customerId)
      .order('created_at', { ascending: false }),
    { maxRetries: 2 }
  );

  if (error || !data) return [];
  return data.map(mapTransaction);
};

export const getRewards = async (): Promise<Reward[]> => {
  const { data, error } = await retrySupabaseQuery(
    () => supabase.from('rewards').select('*').order('points_cost', { ascending: true }),
    { maxRetries: 2 }
  );

  if (error || !data) return [];
  return data.map(mapReward);
};

export const redeemReward = async (
  customerId: string,
  rewardId: string,
): Promise<{ success: boolean; message: string; remainingPoints?: number }> => {
  // Use atomic DB function to prevent balance/ledger drift
  const { data, error } = await supabase.rpc('redeem_loyalty_reward', {
    p_customer_id: customerId,
    p_reward_id: rewardId,
  });

  if (error) {
    return { success: false, message: error.message };
  }

  return {
    success: data.success as boolean,
    message: data.message as string,
    remainingPoints: (data.remaining_points as number) ?? undefined,
  };
};

export const getReferrals = async (
  customerId?: string,
): Promise<Referral[]> => {
  let query = supabase
    .from('referrals')
    .select('*')
    .order('created_at', { ascending: false });

  if (customerId) {
    query = query.eq('referrer_id', customerId);
  }

  const { data, error } = await retrySupabaseQuery(() => query, { maxRetries: 2 });
  if (error || !data) return [];
  return data.map(mapReferral);
};

/** The server checks the address, makes the code and queues the email. */
async function sendReferralInvite(email: string | null, referralId: string | null) {
  const { data, error } = await supabase.rpc('send_referral_invite', { p_email: email, p_referral_id: referralId });
  if (error || !data) return { success: false, message: error?.message ?? 'The invitation was not sent' };
  const result = data as { success: boolean; message: string; referral?: Record<string, unknown> };
  return {
    success: result.success,
    message: result.message,
    referral: result.referral ? mapReferral(result.referral) : undefined,
    referralCode: result.referral?.referral_code as string | undefined,
  };
}

export const createReferral = async (
  email: string,
): Promise<{ success: boolean; referral?: Referral; message: string; referralCode?: string }> => {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return { success: false, message: 'Please enter a valid email address' };
  }
  return sendReferralInvite(email.trim(), null);
};

export const resendReferralInvite = (referralId: string): Promise<{ success: boolean; message: string }> =>
  sendReferralInvite(null, referralId);
