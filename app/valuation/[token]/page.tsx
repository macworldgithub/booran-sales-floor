import type { Metadata } from 'next';
import { ValuationForm } from './valuation-form';

export const metadata: Metadata = {
  title: 'Trade-in valuation · Good Showroom',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function ValuationPage({ params }: { params: Promise<{ token: string }> }) {
  return <ValuationForm token={(await params).token} />;
}
