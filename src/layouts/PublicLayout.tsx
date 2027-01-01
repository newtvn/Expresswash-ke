import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import WhatsAppFloat from '@/components/shared/WhatsAppFloat';

/** A new page starts at its top. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

const PublicLayout = () => (
  <div className="min-h-screen flex flex-col">
    <ScrollToTop />
    <Header />
    <main className="flex-1">
      <ErrorBoundary fullPage={true} showHomeButton={true} fallbackTitle="Page Error">
        <Outlet />
      </ErrorBoundary>
    </main>
    <Footer />
    <WhatsAppFloat />
  </div>
);

export default PublicLayout;
