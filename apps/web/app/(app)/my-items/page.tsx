import { Suspense } from 'react';
import { MyItemsScreen } from '@/components/assets/my-items-screen';

export const metadata = { title: 'My items' };

export default function MyItemsPage() {
  return (
    <Suspense>
      <MyItemsScreen />
    </Suspense>
  );
}
