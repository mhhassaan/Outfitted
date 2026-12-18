'use client';

import { use } from 'react';
import { RequestDetailScreen } from '@/components/requests/request-detail';

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <RequestDetailScreen id={id} />;
}
