import { Suspense } from 'react';
import { AssetsScreen } from '@/components/assets/assets-screen';

export const metadata = { title: 'Assets' };

export default function AssetsPage() {
  return (
    <Suspense>
      <AssetsScreen />
    </Suspense>
  );
}
