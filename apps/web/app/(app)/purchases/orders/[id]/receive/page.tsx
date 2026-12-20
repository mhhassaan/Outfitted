import { RecordReceiptScreen } from '@/components/purchases/receipt-form';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RecordReceiptScreen id={id} />;
}
