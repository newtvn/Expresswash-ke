import { createRoot } from 'react-dom/client';
import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import { App } from './App';
import './finance.css';

const queryClient: QueryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
  // One saved change can move many figures, so every page reads them again.
  mutationCache: new MutationCache({
    onSuccess: () => { queryClient.invalidateQueries(); },
    onError: (error) => toast.error(error.message),
  }),
});

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <App />
    <Toaster position="top-center" />
  </QueryClientProvider>,
);
