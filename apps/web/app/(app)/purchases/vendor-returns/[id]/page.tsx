import { VendorReturnDetail } from '@/components/purchases/vendor-returns';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <VendorReturnDetail id={id} />;
}
