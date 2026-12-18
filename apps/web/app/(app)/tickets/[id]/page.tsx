'use client';

import { use } from 'react';
import { TicketDetailScreen } from '@/components/maintenance/ticket-detail';

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <TicketDetailScreen id={id} />;
}
