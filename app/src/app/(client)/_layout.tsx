import { Tabs } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import { RoleGuard } from '@/components/role-guard';
import { NotificationTabIcon } from '@/components/notification-tab-icon';
import { KlippRootTabBar } from '@/components/rootnative-tab-bar';
import { RoleThemes } from '@/lib/brand';

export default function ClientLayout() {
  return (
    <RoleGuard role="client">
      <Tabs
        tabBar={(props) => (
          <KlippRootTabBar
            {...props}
            accentColor={RoleThemes.client.accentStrong}
            accentSoftColor={RoleThemes.client.accentSoft}
          />
        )}
        screenOptions={{
          headerShown: false,
          tabBarHideOnKeyboard: true,
          sceneStyle: { backgroundColor: RoleThemes.client.canvas },
          animation: 'fade',
        }}>
        <Tabs.Screen
          name="index"
          options={{
            title: 'Inicio',
            tabBarIcon: ({ color, size }) => <SymbolView name={{ ios: 'house.fill', android: 'home', web: 'home' }} tintColor={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="addresses"
          options={{
            title: 'Direcciones',
            tabBarIcon: ({ color, size }) => <SymbolView name={{ ios: 'mappin.and.ellipse', android: 'location_on', web: 'place' }} tintColor={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="bookings"
          options={{
            title: 'Reservas',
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
        <Tabs.Screen name="new-booking" options={{ href: null, tabBarButton: () => null }} />
        <Tabs.Screen name="tracking" options={{ href: null, tabBarButton: () => null }} />
        <Tabs.Screen name="account" options={{ href: null, tabBarButton: () => null }} />
      </Tabs>
    </RoleGuard>
  );
}
