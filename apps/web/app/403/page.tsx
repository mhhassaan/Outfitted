import { ShieldAlert } from 'lucide-react';
import { EmptyState, LinkButton } from '@/components/ui';

export const metadata = { title: 'No access' };

/** Screens that answer 403 can render this component or link here (UI-009). */
export default function Forbidden() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <EmptyState
        icon={<ShieldAlert aria-hidden />}
        title="You do not have access"
        description="Ask your admin."
        action={
          <LinkButton href="/dashboard" variant="primary">
            Go to dashboard
          </LinkButton>
        }
      />
    </div>
  );
}
