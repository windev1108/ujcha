'use client';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth-store';
import {
  fetchReferralMyStats,
  fetchReferralMyInvitations,
  fetchReferralPublicConfig,
  fetchClaimedMilestones,
  fetchLeaderboard,
  claimMilestone,
  lookupReferrer,
  type MilestoneTierId,
} from './api';

export function useReferralStatsQuery() {
  const accessToken = useAuthStore((s) => s.accessToken);
  return useQuery({
    queryKey: ['referral-my-stats'],
    queryFn: fetchReferralMyStats,
    staleTime: 30_000,
    enabled: !!accessToken,
  });
}

export function useReferralInvitationsQuery() {
  const accessToken = useAuthStore((s) => s.accessToken);
  return useQuery({
    queryKey: ['referral-my-invitations'],
    queryFn: fetchReferralMyInvitations,
    staleTime: 30_000,
    enabled: !!accessToken,
  });
}

export function useReferralPublicConfigQuery() {
  return useQuery({
    queryKey: ['referral-public-config'],
    queryFn: fetchReferralPublicConfig,
    staleTime: 5 * 60_000,
  });
}

export function useClaimedMilestonesQuery() {
  const accessToken = useAuthStore((s) => s.accessToken);
  return useQuery({
    queryKey: ['referral-claimed-milestones'],
    queryFn: fetchClaimedMilestones,
    staleTime: 60_000,
    enabled: !!accessToken,
  });
}

export function useReferralLeaderboardQuery() {
  return useQuery({
    queryKey: ['referral-leaderboard'],
    queryFn: fetchLeaderboard,
    staleTime: 2 * 60_000,
  });
}

export function useClaimMilestoneMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (tier: MilestoneTierId) => claimMilestone(tier),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['referral-claimed-milestones'] });
      void qc.invalidateQueries({ queryKey: ['referral-my-stats'] });
    },
  });
}

/** Tra người giới thiệu theo SĐT (đã chuẩn hoá E.164) — chờ người dùng ngừng gõ 400ms mới gọi. */
export function useReferrerLookupQuery(phone: string | null) {
  const [debounced, setDebounced] = useState(phone);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(phone), 400);
    return () => clearTimeout(id);
  }, [phone]);
  const query = useQuery({
    queryKey: ['referral-lookup', debounced],
    queryFn: () => lookupReferrer(debounced!),
    enabled: !!debounced,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return { ...query, isPending: !!phone && (phone !== debounced || query.isFetching) };
}
