import { Outlet, NavLink } from 'react-router-dom';
import { Banknote, Home, PackagePlus, Receipt, Truck } from '@/components/icons';
import { cn } from '@/lib/utils';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { LayoutHeader } from '@/components/layout/LayoutHeader';
import { DriverPresenceProvider } from '@/hooks/useDriverPresence';
import { InstallPrompt } from '@/components/shared/InstallPrompt';

const bottomNavItems = [
  { name: 'Home', href: '/driver/dashboard', icon: Home },
  { name: 'New', href: '/driver/available', icon: PackagePlus },
  { name: 'Jobs', href: '/driver/jobs', icon: Truck },
  { name: 'Cash', href: '/driver/cash', icon: Banknote },
  { name: 'Receipts', href: '/driver/receipts', icon: Receipt },
];

const DriverLayout = () => {
  return (
    <DriverPresenceProvider>
    <div className="flex flex-col min-h-screen bg-background">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 border-b bg-background">
        <LayoutHeader />
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-auto p-4 pb-20">
        <ErrorBoundary fullPage={true} showHomeButton={true} fallbackTitle="Driver Page Error">
          <Outlet />
        </ErrorBoundary>
      </main>

      {/* Bottom Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t bg-background/95 backdrop-blur-lg pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-around h-16">
          {bottomNavItems.map((item) => (
            <NavLink
              key={item.name}
              to={item.href}
              end={item.href === '/driver/dashboard'}
              className={({ isActive }) =>
                cn(
                  'flex flex-col items-center justify-center gap-1 min-w-[3.5rem] min-h-[3rem] px-2 py-2 text-xs font-medium transition-all duration-200 rounded-lg touch-manipulation [-webkit-tap-highlight-color:transparent] active:scale-95 active:bg-primary/5',
                  isActive
                    ? 'text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                )
              }
            >
              {({ isActive }) => (
                <>
                  <div className={cn(
                    'relative flex items-center justify-center transition-all duration-200',
                    isActive && 'scale-110'
                  )}>
                    <item.icon className="h-5 w-5 relative z-10" />
                    {isActive && (
                      <div className="absolute inset-0 -m-1.5 rounded-full bg-primary/10 animate-scale-in" />
                    )}
                  </div>
                  <span className={cn(
                    'transition-all duration-200',
                    isActive ? 'font-semibold' : 'font-medium'
                  )}>
                    {item.name}
                  </span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      <InstallPrompt />
    </div>
    </DriverPresenceProvider>
  );
};

export default DriverLayout;
