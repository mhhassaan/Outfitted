import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';
import { Button, EmptyState } from '@/components/ui';

export const metadata = { title: 'No access' };

/** Screens that answer 403 can render this component or link here (UI-009). */
export default function Forbidden() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <EmptyState
        icon={<ShieldAlert aria-hidden />}
        title="You do not have access to this"
        description="Your role does not include this screen. If you need it, ask an administrator."
        action={
          <Link href="/dashboard">
            <Button variant="primary">Go to dashboard</Button>
          </Link>
        }
      />
    </div>
  );
}
