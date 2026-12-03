import { ScreenEntrance } from '@/components/ui-primitives';
import { RoleGuard } from '@/components/role-guard';
import { SupportScreen } from '@/components/support-screen';

export default function SupportRoute() {
  return (
    <RoleGuard roles={['client', 'pro']}>
      <ScreenEntrance style={{ flex: 1 }}>
        <SupportScreen />
      </ScreenEntrance>
    </RoleGuard>
  );
}
