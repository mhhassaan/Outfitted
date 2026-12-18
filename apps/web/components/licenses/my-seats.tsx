'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { Badge, Button, Card, CardBody, DateText, EmptyState, notify } from '@/components/ui';
import { licensesApi } from '@/lib/api/licenses';

export interface MySeat {
  seatId: string;
  licenseId: string;
  product: string;
  licenseType: string;
  vendor: string | null;
  assignedAt: string;
  accessGrantedAt: string | null;
  lastUsedAt: string | null;
  reclaim: 'NONE' | 'NOTICE_OPEN' | 'TASK_OPEN' | 'REPLIED';
  reclaimNoticeAt: string | null;
  reclaimReply: string | null;
}

/** License part of My items (SCR-09): my seats, and the "I still need it" reply to a reclaim notice (FR-LIC-025). */
export function MySeats({ seats }: { seats: Record<string, unknown>[] }) {
  const qc = useQueryClient();
  const reply = useMutation({
    mutationFn: (seatId: string) => licensesApi.reply(seatId),
    onSuccess: () => {
      notify.success('Thanks, the seat stays with you');
      void qc.invalidateQueries({ queryKey: ['my-items'] });
    },
    onError: (e) => notify.error(e),
  });
  const rows = seats as unknown as MySeat[];
  if (rows.length === 0) return <EmptyState title="No software seats" description="Seats assigned to you will be listed here." icon={<KeyRound aria-hidden />} />;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((s) => (
        <li key={s.seatId}>
          <Card className="h-full">
            <CardBody className="flex h-full flex-col gap-3">
              <div>
                <p className="text-sm font-semibold">{s.product}</p>
                {s.vendor && <p className="text-xs text-fg-muted">{s.vendor}</p>}
              </div>
              <dl className="grid grid-cols-2 gap-2 text-[13px]">
                <div>
                  <dt className="text-xs text-fg-muted">Assigned</dt>
                  <dd>
                    <DateText value={s.assignedAt} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-fg-muted">Last used</dt>
                  <dd>
                    <DateText value={s.lastUsedAt} />
                  </dd>
                </div>
              </dl>
              {s.accessGrantedAt ? (
                <Badge tone="success" className="self-start">
                  Access ready
                </Badge>
              ) : (
                <Badge tone="warning" className="self-start">
                  Access being set up
                </Badge>
              )}
              {(s.reclaim === 'NOTICE_OPEN' || s.reclaim === 'TASK_OPEN') && (
                <div className="mt-auto flex flex-col gap-2 rounded-control border border-warning-border bg-warning-bg p-2.5 text-[13px]">
                  <p>
                    This seat looks unused. IT asked on <DateText value={s.reclaimNoticeAt} /> whether you still need it.
                  </p>
                  <Button variant="primary" size="lg" loading={reply.isPending} onClick={() => reply.mutate(s.seatId)}>
                    I still need it
                  </Button>
                </div>
              )}
            </CardBody>
          </Card>
        </li>
      ))}
    </ul>
  );
}
