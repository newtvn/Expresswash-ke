import CTA from '@/components/landing/CTA';
import Process from '@/components/landing/Process';
import { useSEO } from '@/hooks/useSEO';

const HowItWorks = () => {
  useSEO({
    title: 'How It Works | Express Carpets & Upholstery',
    description: 'Book a pickup, we collect, clean and bring your carpets, rugs and sofas back. See each step.',
    canonical: 'https://expresscarpets.co.ke/how-it-works',
  });
  return <div className="bg-white pt-24"><Process /><CTA /></div>;
};

export default HowItWorks;
