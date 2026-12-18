import { Suspense } from 'react';
import { ScanScreen } from '@/components/assets/scan-screen';

export const metadata = { title: 'Scan' };

export default function ScanPage() {
  return (
    <Suspense>
      <ScanScreen />
    </Suspense>
  );
}
