import { FileQuestion } from 'lucide-react';
import { EmptyState, LinkButton } from '@/components/ui';

export default function NotFound() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <EmptyState
        icon={<FileQuestion aria-hidden />}
        title="Page not found"
        description="This page does not exist, or has not been built yet."
        action={
          <LinkButton href="/dashboard" variant="primary">
            Go to dashboard
          </LinkButton>
        }
      />
    </div>
  );
}
