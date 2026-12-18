import Link from 'next/link';
import { FileQuestion } from 'lucide-react';
import { Button, EmptyState } from '@/components/ui';

export default function NotFound() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <EmptyState
        icon={<FileQuestion aria-hidden />}
        title="Page not found"
        description="This page does not exist, or has not been built yet."
        action={
          <Link href="/dashboard">
            <Button variant="primary">Go to dashboard</Button>
          </Link>
        }
      />
    </div>
  );
}
