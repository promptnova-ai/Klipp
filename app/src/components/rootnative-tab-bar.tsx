import { NavigationBar } from '@rootnative/components';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { SymbolView } from 'expo-symbols';

import { KlippColors } from '@/lib/brand';

type RootNativeTabBarProps = BottomTabBarProps & {
  visibleRouteNames: readonly string[];
  accentColor: string;
  accentSoftColor: string;
};

export function RootNativeTabBar({ state, descriptors, navigation, visibleRouteNames, accentColor, accentSoftColor }: RootNativeTabBarProps) {
  const routes = state.routes.filter((route) => visibleRouteNames.includes(route.name));
  const focusedRoute = routes.find((route) => route.key === state.routes[state.index]?.key) ?? routes[0];
  const items = routes.map((route) => {
    const options = descriptors[route.key].options;
    const label = typeof options.tabBarLabel === 'string' ? options.tabBarLabel : options.title ?? route.name;
    const icon = (focused: boolean) => options.tabBarIcon?.({ focused, color: focused ? accentColor : KlippColors.muted, size: 22 })
      ?? <SymbolView name={{ ios: 'circle', android: 'circle', web: 'circle' }} tintColor={focused ? accentColor : KlippColors.muted} size={22} />;
    return { value: route.key, label, icon: icon(false), selectedIcon: icon(true), accessibilityLabel: label };
  });

  return (
    <NavigationBar
      items={items}
      value={focusedRoute?.key}
      onValueChange={(key) => {
        const route = routes.find((candidate) => candidate.key === key);
        if (!route) return;
        const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
        if (state.routes[state.index]?.key !== route.key && !event.defaultPrevented) {
          navigation.navigate(route.name, route.params);
        }
      }}
      labelVisibility="always"
      insetBottom
      containerColor={KlippColors.white}
      contentColor={KlippColors.muted}
      selectedContentColor={accentColor}
      indicatorColor={accentSoftColor}
      accessibilityLabel="Navegación principal"
      style={{ borderTopWidth: 1, borderTopColor: KlippColors.border }}
    />
  );
}
