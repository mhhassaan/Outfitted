import { Suspense } from 'react';
import { ReportLoading, ReportScreen } from '@/components/reports/report-screen';

export default async function ReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <Suspense fallback={<ReportLoading />}>
      <ReportScreen slug={slug} />
    </Suspense>
  );
}
