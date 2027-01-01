import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { Loader2 } from '@/components/icons';
import { isBusiness } from './lib';
import { Layout } from './Layout';
import { SessionProvider, useSession } from './session';

const page = <T extends string>(load: () => Promise<Record<T, React.ComponentType>>, name: T) => lazy(async () => ({ default: (await load())[name] }));
const SignIn = page(() => import('./pages/SignIn'), 'SignIn');
const SignInCode = page(() => import('./pages/SignIn'), 'SignInCode');
const Home = page(() => import('./pages/Home'), 'Home');
const MoneyInList = page(() => import('./pages/MoneyIn'), 'MoneyInList');
const MoneyInRecord = page(() => import('./pages/MoneyIn'), 'MoneyInRecord');
const MoneyOut = page(() => import('./pages/MoneyOut'), 'MoneyOut');
const NewExpense = page(() => import('./pages/MoneyOut'), 'NewExpense');
const ExpenseRecord = page(() => import('./pages/MoneyOut'), 'ExpenseRecord');
const NewTransfer = page(() => import('./pages/MoneyOut'), 'NewTransfer');
const Receipts = page(() => import('./pages/Receipts'), 'Receipts');
const ReceiptRecord = page(() => import('./pages/Receipts'), 'ReceiptRecord');
const NewReceipt = page(() => import('./pages/Receipts'), 'NewReceipt');
const NewBill = page(() => import('./pages/Bills'), 'NewBill');
const BillRecord = page(() => import('./pages/Bills'), 'BillRecord');
const MoneyOwedPage = page(() => import('./pages/MoneyOwed'), 'MoneyOwedPage');
const InvoiceRecord = page(() => import('./pages/MoneyOwed'), 'InvoiceRecord');
const Approvals = page(() => import('./pages/Approvals'), 'Approvals');
const ApprovalRecord = page(() => import('./pages/Approvals'), 'ApprovalRecord');
const ReconcilePage = page(() => import('./pages/Reconcile'), 'ReconcilePage');
const Ledger = page(() => import('./pages/Ledger'), 'Ledger');
const NewEntry = page(() => import('./pages/Ledger'), 'NewEntry');
const EntryRecord = page(() => import('./pages/Ledger'), 'EntryRecord');
const Reports = page(() => import('./pages/Reports'), 'Reports');
const MonthClose = page(() => import('./pages/MonthClose'), 'MonthClose');
const Contacts = page(() => import('./pages/Contacts'), 'Contacts');
const ContactRecord = page(() => import('./pages/Contacts'), 'ContactRecord');
const SettingsPage = page(() => import('./pages/Settings'), 'SettingsPage');
const History = page(() => import('./pages/Settings'), 'History');

const Waiting = () => <div className="grid min-h-[50vh] place-items-center" role="status" aria-label="Loading"><Loader2 className="h-6 w-6 animate-spin" /></div>;

function Private() {
  const { step } = useSession();
  const location = useLocation();
  if (step === 'loading') return <Waiting />;
  if (step !== 'in') return <Navigate to={step === 'code' ? '/sign-in/code' : '/sign-in'} replace state={{ from: location.pathname + location.search }} />;
  return <Layout><Suspense fallback={<Waiting />}><Outlet /></Suspense></Layout>;
}
function ForBusiness() {
  return isBusiness(useParams().business) ? <Outlet /> : <NotFound />;
}
const NotFound = () => <div className="py-20 text-center"><h1 className="text-2xl font-semibold">This page does not exist</h1><p className="mt-2"><a className="underline underline-offset-4" href="/all/home">Go to Home</a></p></div>;

export function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <Routes>
          <Route path="/sign-in" element={<Suspense fallback={<Waiting />}><SignIn /></Suspense>} />
          <Route path="/sign-in/code" element={<Suspense fallback={<Waiting />}><SignInCode /></Suspense>} />
          <Route element={<Private />}>
            <Route path="/" element={<Navigate to="/all/home" replace />} />
            <Route path="/history" element={<History />} />
            <Route path="/settings" element={<Navigate to="/settings/accounts" replace />} />
            <Route path="/settings/:tab" element={<SettingsPage />} />
            <Route path="/:business" element={<ForBusiness />}>
              <Route index element={<Navigate to="home" replace />} />
              <Route path="home" element={<Home />} />
              <Route path="money-in" element={<MoneyInList />} />
              <Route path="money-in/:payment" element={<MoneyInRecord />} />
              <Route path="money-out" element={<MoneyOut />} />
              <Route path="money-out/expenses/new" element={<NewExpense />} />
              <Route path="money-out/expenses/:expense" element={<ExpenseRecord />} />
              <Route path="money-out/transfers/new" element={<NewTransfer />} />
              <Route path="money-out/receipts" element={<Receipts />} />
              <Route path="money-out/receipts/new" element={<NewReceipt />} />
              <Route path="money-out/receipts/:receipt" element={<ReceiptRecord />} />
              <Route path="money-out/bills/new" element={<NewBill />} />
              <Route path="money-out/bills/:bill" element={<BillRecord />} />
              <Route path="money-owed" element={<MoneyOwedPage />} />
              <Route path="money-owed/:invoice" element={<InvoiceRecord />} />
              <Route path="approvals" element={<Approvals />} />
              <Route path="approvals/:request" element={<ApprovalRecord />} />
              <Route path="reconcile" element={<ReconcilePage />} />
              <Route path="reconcile/:account" element={<ReconcilePage />} />
              <Route path="ledger" element={<Ledger />} />
              <Route path="ledger/new" element={<NewEntry />} />
              <Route path="ledger/:entry" element={<EntryRecord />} />
              <Route path="reports" element={<Navigate to="profit-and-loss" replace />} />
              <Route path="reports/:report" element={<Reports />} />
              <Route path="month-close" element={<MonthClose />} />
              <Route path="month-close/:month" element={<MonthClose />} />
              <Route path="contacts" element={<Contacts />} />
              <Route path="contacts/:contact" element={<ContactRecord />} />
              <Route path="*" element={<NotFound />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </SessionProvider>
    </BrowserRouter>
  );
}
