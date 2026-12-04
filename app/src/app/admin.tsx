import { ThemeProvider } from '@rootnative/core';
import { ScreenEntrance } from '@/components/ui-primitives';
import { RoleGuard } from '@/components/role-guard';
import { AdminScreen } from '@/components/admin-screen';
import { KlippAdminTheme } from '@/lib/rootnative-theme';

export default function AdminRoute() {
  return <ThemeProvider theme={KlippAdminTheme}><RoleGuard role="admin"><ScreenEntrance style={{ flex: 1 }}><AdminScreen /></ScreenEntrance></RoleGuard></ThemeProvider>;
}
