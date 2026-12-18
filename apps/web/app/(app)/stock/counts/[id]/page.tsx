'use client';

import { use } from 'react';
import { StockCountDetailScreen } from '@/components/stock/counts-screens';

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <StockCountDetailScreen id={id} />;
}
