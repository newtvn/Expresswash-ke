-- Migration 103: A role for the person who keeps the books of every business.
-- In its own file because a new enum value cannot be used in the same transaction.
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'finance';
