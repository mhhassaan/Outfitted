import { PurchaseRequestDetail } from '@/components/purchases/request-detail';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PurchaseRequestDetail id={id} />;
}
