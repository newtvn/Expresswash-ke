import { useCallback, useEffect, useState } from 'react';
import { getLocalDateString } from '@/lib/quickBooking';
import type { Order } from '@/types';

export interface DraftItem {
  id: string;
  name: string;
  itemType: string;
  quantity: number;
  lengthInches: string;
  widthInches: string;
}

export interface PickupDraft {
  items: DraftItem[];
  zone: string;
  pickupAddress: string;
  pickupLat?: number;
  pickupLng?: number;
  pickupDate: string;
  notes: string;
  serviceType: 'standard' | 'express';
  promoCode: string | null;
  /** Kept with the draft so that a second tap cannot make a second order. */
  requestId: string;
}

export const newDraftItem = (itemType = '', name = ''): DraftItem => ({
  id: crypto.randomUUID(),
  name,
  itemType,
  quantity: 1,
  lengthInches: '',
  widthInches: '',
});

export const newDraft = (): PickupDraft => ({
  items: [newDraftItem()],
  zone: '',
  pickupAddress: '',
  pickupDate: getLocalDateString(),
  notes: '',
  serviceType: 'standard',
  promoCode: null,
  requestId: crypto.randomUUID(),
});

/** Fills a draft from an earlier order: same items, same address, new date. */
export const draftFromOrder = (order: Order): PickupDraft => ({
  ...newDraft(),
  items: order.items.map((item) => ({
    id: crypto.randomUUID(),
    name: item.name,
    itemType: item.itemType ?? 'other',
    quantity: item.quantity,
    lengthInches: item.lengthInches ? String(item.lengthInches) : '',
    widthInches: item.widthInches ? String(item.widthInches) : '',
  })),
  zone: order.zone,
  pickupAddress: order.pickupAddress ?? '',
  pickupLat: order.pickupLat,
  pickupLng: order.pickupLng,
  serviceType: order.serviceType === 'express' ? 'express' : 'standard',
});

export const isItemComplete = (item: DraftItem) =>
  item.itemType !== '' && Number(item.lengthInches) > 0 && Number(item.widthInches) > 0 && item.quantity > 0;

const storageKey = (userId: string) => `ew-pickup-draft:${userId}`;

function readDraft(userId: string): PickupDraft | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey(userId)) ?? 'null') as PickupDraft | null;
    if (!saved || !Array.isArray(saved.items) || saved.items.length === 0) return null;
    const today = getLocalDateString();
    return { ...newDraft(), ...saved, pickupDate: saved.pickupDate >= today ? saved.pickupDate : today };
  } catch {
    return null;
  }
}

/** The pickup being put together. It survives a refresh and a trip to another page. */
export function usePickupDraft(userId: string) {
  const [draft, setDraft] = useState<PickupDraft>(() => readDraft(userId) ?? newDraft());

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey(userId), JSON.stringify(draft));
    } catch {
      // Storage can be full or blocked; the form still works without it.
    }
  }, [draft, userId]);

  const update = useCallback((changes: Partial<PickupDraft>) => setDraft((current) => ({ ...current, ...changes })), []);
  const clear = useCallback(() => {
    sessionStorage.removeItem(storageKey(userId));
  }, [userId]);

  return { draft, update, setDraft, clear };
}
