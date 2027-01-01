import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Loader2, Search, X } from '@/components/icons';
import { DataTable, DateRangePicker, ExportButton, PageHeader } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { queryKeys } from '@/config/queryKeys';
import { getSignIns, SIGN_INS_PER_PAGE, type SignInEntry } from '@/services/signInLogService';

const ROLES = [
  ['customer', 'Customers'], ['driver', 'Drivers'], ['warehouse_staff', 'Warehouse'],
  ['finance', 'Finance'], ['admin', 'Admins'], ['super_admin', 'Superadmin'],
];
const time = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Nairobi', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

const columns: Column<SignInEntry>[] = [
  { key: 'signedInAt', header: 'When', render: (row) => <span className="whitespace-nowrap">{time.format(new Date(row.signedInAt))}</span> },
  {
    key: 'name',
    header: 'Who',
    render: (row) => (
      <div className="min-w-0">
        {row.userId
          ? <Link to={`/admin/users/${row.userId}`} className="font-medium hover:underline">{row.name || row.email}</Link>
          : <span className="font-medium">{row.name || row.email}</span>}
        <p className="break-all text-xs text-muted-foreground">{row.email}</p>
      </div>
    ),
  },
  { key: 'role', header: 'Role', render: (row) => <Badge variant="outline" className="capitalize">{row.role.replace('_', ' ')}</Badge> },
  { key: 'method', header: 'How' },
  { key: 'device', header: 'Device' },
  { key: 'ip', header: 'IP address', render: (row) => <span className="break-all">{row.ip}</span> },
];

/** Every sign-in to the app and the finance portal. `?user=` shows one person's. */
export const SignIns = () => {
  const [query, setQuery] = useSearchParams();
  const userId = query.get('user') ?? '';
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('all');
  const [days, setDays] = useState({ from: '', to: '' });

  useEffect(() => {
    const wait = setTimeout(() => setSearch(typed.trim()), 300);
    return () => clearTimeout(wait);
  }, [typed]);

  const filters = { search, role: role === 'all' ? '' : role, userId, ...days };
  const { data, error, isPending, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = useInfiniteQuery({
    queryKey: queryKeys.audit.signIns(filters),
    queryFn: ({ pageParam }) => getSignIns(filters, pageParam),
    initialPageParam: undefined as SignInEntry | undefined,
    getNextPageParam: (page) => (page.length === SIGN_INS_PER_PAGE ? page[page.length - 1] : undefined),
    staleTime: 15_000,
  });
  const rows = data?.pages.flat() ?? [];

  return (
    <div className="space-y-6">
      <PageHeader title="Sign-ins" description="Everyone who signed in, from which device, newest first. Kept for 12 months.">
        <ExportButton data={rows} filename="sign-ins" />
      </PageHeader>

      <div className="flex flex-wrap items-end gap-3">
        <div className="relative w-full sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search sign-ins" placeholder="Name, email or IP address" value={typed} onChange={(e) => setTyped(e.target.value)} className="pl-9" />
        </div>
        <Select value={role} onValueChange={setRole}>
          <SelectTrigger className="w-full sm:w-40" aria-label="Role"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Everyone</SelectItem>
            {ROLES.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
        <DateRangePicker startDate={days.from} endDate={days.to} onRangeChange={(from, to) => setDays({ from, to })} />
        {userId && (
          <Button variant="secondary" size="sm" onClick={() => setQuery({})}>
            One person only <X className="ml-1 h-4 w-4" />
          </Button>
        )}
      </div>

      {error ? (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
          Could not load the sign-ins. <button className="underline" onClick={() => refetch()}>Try again</button>
        </div>
      ) : isPending ? (
        <div className="flex justify-center py-16" role="status" aria-label="Loading"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : (
        <>
          <DataTable data={rows} columns={columns} searchable={false} pageSize={Math.max(rows.length, 1)} emptyMessage="No sign-ins match." />
          {hasNextPage && (
            <div className="text-center">
              <Button variant="outline" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
                {isFetchingNextPage ? 'Loading…' : 'Show older'}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default SignIns;
