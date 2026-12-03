import { ScreenEntrance } from '@/components/ui-primitives';
import { ProEarningsDashboardScreen } from '@/components/pro-earnings-dashboard-screen';

export default function ProEarningsRoute() {
  return <ScreenEntrance style={{ flex: 1 }}><ProEarningsDashboardScreen /></ScreenEntrance>;
}
