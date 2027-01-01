import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight, Bell, BookOpen, CalendarCheck, CheckCheck, FileBarChart, HandCoins, History, Home, LogOut, Menu, Scale, Settings, Users } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { BUSINESSES, isBusiness, moment, useRpc, useSwitchPath, type BusinessParam } from './lib';
import { useSession } from './session';
import type { HomeRow } from './types';
import { Logo } from './ui';

const LINKS = [
  ['home', 'Home', Home], ['money-in', 'Money in', ArrowDownLeft], ['money-out', 'Money out', ArrowUpRight], ['money-owed', 'Money owed', HandCoins],
  ['approvals', 'Approvals', CheckCheck], ['reconcile', 'Reconcile', Scale], ['ledger', 'Ledger', BookOpen], ['reports', 'Reports', FileBarChart],
  ['month-close', 'Month close', CalendarCheck], ['contacts', 'Contacts', Users],
] as const;
const LAST = 'finance-business';
const itemStyle = ({ isActive }: { isActive: boolean }) => cn('flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm hover:bg-[--side-hover]', isActive && 'bg-[--side-on] font-semibold text-[--side-on-text] hover:bg-[--side-on]');

function Menus({ business, look }: { business: string; look: BusinessParam }) {
  const { person, signOut } = useSession();
  const { data } = useRpc<HomeRow[]>('finance_home', { p_business: business });
  const count: Record<string, number> = { approvals: 0, reconcile: 0 };
  for (const row of data ?? []) { count.approvals += row.waiting; count.reconcile += row.stuck + row.unmatched; }
  return (
    <div className="side flex h-full flex-col overflow-y-auto p-3">
      <div className="flex items-center gap-3 px-2 pb-5 pt-2">
        {(look === 'all' ? ['expresswash', 'goalhub'] : [look]).map((slug) => <span key={slug} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border bg-white"><Logo slug={slug} className="h-7 w-7" /></span>)}
        <p className="brand-head leading-tight">{look === 'all' ? 'Group Finance' : <><span className="block text-lg">{BUSINESSES[look]}</span><span className="block font-sans text-xs font-normal">Group Finance</span></>}</p>
      </div>
      <nav aria-label="Portal" className="space-y-0.5">
        {LINKS.map(([path, label, Icon]) => (
          <NavLink key={path} to={`/${business}/${path}`} className={itemStyle}>
            <Icon className="h-4 w-4" />{label}
            {count[path] > 0 && <span className="ml-auto rounded-full bg-[--side-badge] px-2 py-0.5 text-xs font-semibold text-[--side-badge-text]">{count[path]}</span>}
          </NavLink>
        ))}
        <div className="my-2 border-t border-[--side-line]" />
        <NavLink to="/settings" className={itemStyle}><Settings className="h-4 w-4" />Settings</NavLink>
        <NavLink to="/history" className={itemStyle}><History className="h-4 w-4" />History</NavLink>
      </nav>
      <div className="mt-auto border-t border-[--side-line] px-3 pt-4 text-sm">
        <p className="font-medium">{person?.name}</p>
        <p className="opacity-80">{person?.owner ? 'Owner' : person?.approver ? 'Admin' : 'Finance manager'}</p>
        <Button variant="ghost" className="-ml-3 mt-1 hover:bg-[--side-hover] hover:text-inherit" onClick={() => signOut()}><LogOut className="mr-2 h-4 w-4" />Sign out</Button>
      </div>
    </div>
  );
}

interface Message { id: string; type: string; title: string; message: string; read: boolean; created_at: string }
function Messages({ userId }: { userId: string }) {
  const { data = [] } = useQuery({
    queryKey: ['messages'], refetchInterval: 60_000,
    queryFn: async () => {
      const { data: rows, error } = await supabase.from('notifications').select('id, type, title, message, read, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(15);
      if (error) throw new Error(error.message);
      return rows as Message[];
    },
  });
  const read = useMutation({ mutationFn: async () => { await supabase.from('notifications').update({ read: true }).eq('user_id', userId).eq('read', false); } });
  const unread = data.filter((message) => !message.read).length;
  return (
    <Popover onOpenChange={(open) => { if (!open && unread) read.mutate(); }}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="icon" className="relative h-11 w-11 rounded-xl" aria-label={unread ? `${unread} new messages` : 'Messages'}>
          <Bell className="h-4 w-4" />{unread > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-primary px-1 text-xs text-primary-foreground">{unread}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-96 w-80 overflow-y-auto p-0">
        {data.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">No messages yet.</p>}
        {data.map((message) => (
          <Link key={message.id} to={message.type === 'receipt' ? '/all/money-out/receipts' : '/all/approvals'} className="block border-b p-3 text-sm last:border-0 hover:bg-accent">
            <span className={cn('block', !message.read && 'font-semibold')}>{message.title}</span>
            <span className="block text-muted-foreground">{message.message}</span>
            <span className="text-xs text-muted-foreground">{moment(message.created_at)}</span>
          </Link>
        ))}
      </PopoverContent>
    </Popover>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { person } = useSession();
  const { pathname } = useLocation();
  const switchTo = useSwitchPath();
  const param = useParams().business ?? pathname.split('/')[1];
  const inBusiness = isBusiness(param);
  const business = inBusiness ? param : sessionStorage.getItem(LAST) ?? 'all';
  const look: BusinessParam = inBusiness ? param : 'all';
  const [open, setOpen] = useState(false);

  // On the whole page, so dialogs and menus wear the same look.
  useLayoutEffect(() => { document.documentElement.dataset.brand = look; return () => { delete document.documentElement.dataset.brand; }; }, [look]);

  useEffect(() => { if (inBusiness) sessionStorage.setItem(LAST, business); }, [inBusiness, business]);
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [pathname]);

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Skip to the page</a>
      <aside className="sticky top-0 hidden h-screen border-r lg:block"><Menus business={business} look={look} /></aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-t-4 border-t-[--brand] bg-white/95 px-4 py-3 backdrop-blur sm:px-8">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild><Button variant="outline" size="icon" className="h-11 w-11 rounded-xl lg:hidden" aria-label="Menu"><Menu className="h-5 w-5" /></Button></SheetTrigger>
            <SheetContent side="left" className="w-72 p-0" aria-describedby={undefined}><SheetTitle className="sr-only">Menu</SheetTitle><Menus business={business} look={look} /></SheetContent>
          </Sheet>
          {inBusiness && (
            <nav aria-label="Business" className="order-last flex w-full rounded-xl border p-1 sm:order-none sm:w-auto">
              {Object.entries(BUSINESSES).map(([slug, name]) => (
                <Link key={slug} to={switchTo(slug)} aria-current={slug === business ? 'true' : undefined} className={cn('flex min-h-9 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm sm:px-4', slug === business ? 'bg-accent font-semibold text-accent-foreground ring-2 ring-inset ring-[--brand]' : 'hover:bg-accent')}><Logo slug={slug} className="h-4 w-4 sm:h-5 sm:w-5" />{name}</Link>
              ))}
            </nav>
          )}
          {inBusiness && business === 'all' && <span className="hidden text-sm text-muted-foreground md:inline">View only</span>}
          <span className="ml-auto">{person && <Messages userId={person.id} />}</span>
        </header>
        <main id="content" className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
