import { AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui';

export function DisposalPendingBadge() {
  return (
    <Badge tone="warning" icon={<AlertTriangle className="size-3" aria-hidden />}>
      Disposal pending
    </Badge>
  );
}
