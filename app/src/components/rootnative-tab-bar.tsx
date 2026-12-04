import { NavigationBar } from '@rootnative/components';
import { SymbolView } from 'expo-symbols';
import type { ReactElement, ReactNode } from 'react';

import { KlippColors } from '@/lib/brand';

type RootTabRoute = {
  key: string;
  name: string;
  params?: object;
};

type RootTabOptions = {
  tabBarLabel?: unknown;
  title?: string;
  tabBarIcon?: (props: { focused: boolean; color: string; size: number }) => ReactNode;
};

type RootTabNavigation = {
  emit: (event: { type: 'tabPress'; target: string; canPreventDefault: true }) => { defaultPrevented: boolean };
  navigate: (name: string, params?: object) => void;
};

type RootNativeTabBarProps = {
  state: { index: number; routes: RootTabRoute[] };
  descriptors: Record<string, { options: RootTabOptions }>;
  navigation: unknown;
  visibleRouteNames: readonly string[];
  accentColor: string;
  accentSoftColor: string;
};

export function RootNativeTabBar({ state, descriptors, navigation, visibleRouteNames, accentColor, accentSoftColor }: RootNativeTabBarProps) {
  const navigationApi = navigation as RootTabNavigation;
  const routes = state.routes.filter((route) => visibleRouteNames.includes(route.name));
  const focusedRoute = routes.find((route) => route.key === state.routes[state.index]?.key) ?? routes[0];

  const items = routes.map((route) => {
    const options = descriptors[route.key].options;
    const label = typeof options.tabBarLabel === 'string' ? options.tabBarLabel : options.title ?? route.name;
    const icon = (focused: boolean): ReactElement => {
      const rendered = options.tabBarIcon?.({
        focused,
        color: focused ? accentColor : KlippColors.muted,
        size: 22,
      });
      return rendered ? rendered as ReactElement : (
        <SymbolView
          name={{ ios: 'circle', android: 'circle', web: 'circle' }}
          tintColor={focused ? accentColor : KlippColors.muted}
          size={22}
        />
      );
    };

    return {
      value: route.key,
      label,
      icon: icon(false),
      selectedIcon: icon(true),
      accessibilityLabel: label,
    };
  });

  return (
    <NavigationBar
      items={items}
      value={focusedRoute?.key}
      onValueChange={(key) => {
        const route = routes.find((candidate) => candidate.key === key);
        if (!route) return;
        const event = navigationApi.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
        if (state.routes[state.index]?.key !== route.key && !event.defaultPrevented) {
          navigationApi.navigate(route.name, route.params);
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
