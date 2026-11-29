import { ScreenEntrance } from '@/components/ui-primitives';
import { RoleGuard } from '@/components/role-guard';
import { AdminScreen } from '@/components/admin-screen';

export default function AdminRoute() {
  return <RoleGuard role="admin"><ScreenEntrance style={{ flex: 1 }}><AdminScreen /></ScreenEntrance></RoleGuard>;
}
