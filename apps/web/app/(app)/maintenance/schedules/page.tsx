import { RequireAccess } from '@/components/domain/require-access';
import { SchedulesScreen } from '@/components/maintenance/schedules-screen';

export default function Page() {
  return (
    <RequireAccess perm="tickets.manage" title="Maintenance schedules">
      <SchedulesScreen />
    </RequireAccess>
  );
}
