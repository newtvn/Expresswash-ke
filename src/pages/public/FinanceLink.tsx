import { Button } from '@/components/ui/button';

const address = import.meta.env.VITE_FINANCE_URL as string | undefined;

/** The accounts of both businesses live on their own site. */
const FinanceLink = () => (
  <div className="mx-auto max-w-md space-y-4 px-6 py-40 text-center">
    <h1 className="text-2xl font-bold">Your accounts are in the finance portal</h1>
    {address ? <Button asChild><a href={address}>Open the finance portal</a></Button> : <p className="text-muted-foreground">Ask the office for its address.</p>}
  </div>
);

export default FinanceLink;
