import { ScreenEntrance } from '@/components/ui-primitives';
import { useAuth } from '@/components/auth-provider';
import { SupportScreen } from '@/components/support-screen';

export default function SupportRoute() {
  const { profile } = useAuth();
  if (profile?.role === 'admin') return null;
  return <ScreenEntrance style={{ flex: 1 }}><SupportScreen /></ScreenEntrance>;
}
