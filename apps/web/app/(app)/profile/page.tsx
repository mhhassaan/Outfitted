'use client';

import Link from 'next/link';
import { Badge, Button, Card, CardBody, CardHeader, CardTitle, DateText, PageHeader, Skeleton } from '@/components/ui';
import { useSession } from '@/lib/session';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-3 py-2 text-[13px] sm:grid-cols-[10rem_1fr]">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

export default function ProfilePage() {
  const { me } = useSession();
  return (
    <div className="max-w-2xl">
      <PageHeader
        title="My account"
        actions={
          <>
            <Link href="/profile/sessions">
              <Button>My sessions</Button>
            </Link>
            <Link href="/profile/password">
              <Button>Change password</Button>
            </Link>
          </>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardBody>
          {!me ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <dl className="divide-y divide-border">
              <Row label="Name">{me.user.name}</Row>
              <Row label="Email">{me.user.email}</Row>
              <Row label="Employee code">{me.user.employeeCode ? <span className="font-mono">{me.user.employeeCode}</span> : '—'}</Row>
              <Row label="Job title">{me.user.jobTitle ?? '—'}</Row>
              <Row label="Roles">
                <span className="flex flex-wrap gap-1">
                  {me.roles.map((r) => (
                    <Badge key={r.id}>{r.name}</Badge>
                  ))}
                </span>
              </Row>
              <Row label="Last sign-in">
                <DateText value={me.user.lastLoginAt} withTime />
              </Row>
            </dl>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
