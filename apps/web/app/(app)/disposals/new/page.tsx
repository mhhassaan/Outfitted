import { Suspense } from 'react';
import { ProposeDisposal } from '@/components/disposals/propose-disposal';

export default function NewDisposalPage() {
  return (
    <Suspense>
      <ProposeDisposal />
    </Suspense>
  );
}
