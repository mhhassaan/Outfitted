import { Suspense } from 'react';
import { LabelsScreen } from '@/components/assets/labels-screen';

export const metadata = { title: 'Print labels' };

export default function LabelsPage() {
  return (
    <Suspense>
      <LabelsScreen />
    </Suspense>
  );
}
