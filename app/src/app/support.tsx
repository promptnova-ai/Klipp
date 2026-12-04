import { Redirect } from 'expo-router';
import { ScreenEntrance } from '@/components/ui-primitives';
import { RoleGuard } from '@/components/role-guard';
import { SupportScreen } from '@/components/support-screen';
import { useAuth } from '@/components/auth-provider';

export default function SupportRoute() {
  const { profile } = useAuth();
  if (profile?.role === 'admin') return <Redirect href="/admin" />;
  return (
    <RoleGuard role={profile?.role === 'pro' ? 'pro' : 'client'}>
      <ScreenEntrance style={{ flex: 1 }}>
        <SupportScreen />
      </ScreenEntrance>
    </RoleGuard>
  );
}
