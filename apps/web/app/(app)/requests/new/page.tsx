import { Suspense } from 'react';
import { NewRequestScreen } from '@/components/requests/new-request-screen';

export default function Page() {
  return (
    <Suspense>
      <NewRequestScreen />
    </Suspense>
  );
}
