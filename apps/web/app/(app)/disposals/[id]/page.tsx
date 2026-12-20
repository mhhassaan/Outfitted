import { DisposalDetail } from '@/components/disposals/disposal-detail';

export default async function DisposalPage({ params }: { params: Promise<{ id: string }> }) {
  return <DisposalDetail id={(await params).id} />;
}
