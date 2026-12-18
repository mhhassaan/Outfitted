import { AuditDetailScreen } from '@/components/assets/audits-screens';

export default async function AuditDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AuditDetailScreen id={id} />;
}
