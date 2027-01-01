import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { getDriverJobs } from '@/services/driverService';

export function useDriverJobs() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['driver', 'jobs', user?.id],
    queryFn: () => getDriverJobs(user!.id),
    enabled: !!user?.id,
    refetchInterval: 15000,
  });
}
