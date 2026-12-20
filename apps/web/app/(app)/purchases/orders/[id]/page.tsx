import { PurchaseOrderDetail } from '@/components/purchases/order-detail';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PurchaseOrderDetail id={id} />;
}
