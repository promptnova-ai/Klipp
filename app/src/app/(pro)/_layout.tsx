import { Tabs } from 'expo-router';

import { RoleGuard } from '@/components/role-guard';
import { ThemeProvider } from '@rootnative/core';
import { RootNativeTabBar } from '@/components/rootnative-tab-bar';
import { SymbolView } from 'expo-symbols';
import { NotificationTabIcon } from '@/components/notification-tab-icon';
import { RoleThemes } from '@/lib/brand';
import { KlippProTheme } from '@/lib/rootnative-theme';

export default function ProLayout() {
  return (
    <ThemeProvider theme={KlippProTheme}>
      <RoleGuard role="pro">
        <Tabs
          tabBar={(props) => (
            <RootNativeTabBar
              {...props}
              visibleRouteNames={['index', 'agenda', 'notifications', 'profile']}
              accentColor={RoleThemes.pro.accentStrong}
              accentSoftColor={RoleThemes.pro.accentSoft}
            />
          )}
          screenOptions={{
            headerShown: false,
            tabBarHideOnKeyboard: true,
            sceneStyle: { backgroundColor: RoleThemes.pro.canvas },
            animation: 'fade',
          }}
        >
          <Tabs.Screen name="index" options={{ title: 'Solicitudes', tabBarIcon: ({ color }) => <SymbolView name={{ ios: 'tray.full.fill', android: 'inbox', web: 'inbox' }} tintColor={String(color)} size={20} /> }} />
          <Tabs.Screen name="agenda" options={{ title: 'Agenda', tabBarIcon: ({ color }) => <SymbolView name={{ ios: 'calendar', android: 'event_note', web: 'event_note' }} tintColor={String(color)} size={20} /> }} />
          <Tabs.Screen name="notifications" options={{ title: 'Avisos', tabBarIcon: ({ color }) => <NotificationTabIcon color={String(color)} /> }} />
          <Tabs.Screen name="profile" options={{ title: 'Mi perfil', tabBarIcon: ({ color }) => <SymbolView name={{ ios: 'person.crop.circle', android: 'person', web: 'person' }} tintColor={String(color)} size={20} /> }} />
        </Tabs>
      </RoleGuard>
    </ThemeProvider>
  );
}
