import { Tabs } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import { RoleGuard } from '@/components/role-guard';
import { NotificationTabIcon } from '@/components/notification-tab-icon';
import { KlippRootTabBar } from '@/components/rootnative-tab-bar';
import { RoleThemes } from '@/lib/brand';

export default function ProLayout() {
  return (
    <RoleGuard role="pro">
      <Tabs
        tabBar={(props) => (
          <KlippRootTabBar
            {...props}
            accentColor={RoleThemes.pro.accentStrong}
            accentSoftColor={RoleThemes.pro.accentSoft}
          />
        )}
        screenOptions={{
          headerShown: false,
          tabBarHideOnKeyboard: true,
          sceneStyle: { backgroundColor: RoleThemes.pro.canvas },
          animation: 'fade',
        }}>
        <Tabs.Screen
          name="index"
          options={{
            title: 'Solicitudes',
            tabBarIcon: ({ color, size }) => <SymbolView name={{ ios: 'dot.radiowaves.left.and.right', android: 'radar', web: 'radar' }} tintColor={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="agenda"
          options={{
            title: 'Agenda',
            tabBarIcon: ({ color, size }) => <SymbolView name={{ ios: 'calendar', android: 'calendar_month', web: 'calendar_month' }} tintColor={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="notifications"
          options={{
            title: 'Avisos',
            tabBarIcon: ({ color, size }) => <NotificationTabIcon color={String(color)} size={size} />,
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: 'Perfil',
            tabBarIcon: ({ color, size }) => <SymbolView name={{ ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' }} tintColor={color} size={size} />,
          }}
        />
      </Tabs>
    </RoleGuard>
  );
}
