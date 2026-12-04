import { isValidElement } from 'react';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useNavigation } from 'expo-router';
import { NavigationBar } from '@rootnative/components/navigation-bar';
import { SymbolView } from 'expo-symbols';

import { KlippColors } from '@/lib/brand';

type RootNativeTabBarProps = BottomTabBarProps & {
  accentColor: string;
  accentSoftColor: string;
};

export function KlippRootTabBar({
  state,
  descriptors,
  accentColor,
  accentSoftColor,
}: RootNativeTabBarProps) {
  const navigation = useNavigation<any>();
  // Hidden flow screens remain routable but do not occupy a navigation slot.
  const routes = state.routes.filter((route) => {
    const options = descriptors[route.key].options;
    return options.tabBarButton === undefined;
  });

  const items = routes.map((route) => {
    const options = descriptors[route.key].options;
    const label = typeof options.tabBarLabel === 'string'
      ? options.tabBarLabel
      : options.title ?? route.name;
    const icon = options.tabBarIcon;

    const restingIcon = icon?.({ focused: false, color: KlippColors.muted, size: 23 });
    const activeIcon = icon?.({ focused: true, color: accentColor, size: 23 });
    return {
      value: route.key,
      label,
      icon: isValidElement(restingIcon)
        ? restingIcon
        : <SymbolView name={{ ios: 'circle', android: 'circle', web: 'circle' }} size={22} tintColor={KlippColors.muted} />,
      selectedIcon: isValidElement(activeIcon)
        ? activeIcon
        : <SymbolView name={{ ios: 'circle.fill', android: 'circle', web: 'circle' }} size={22} tintColor={accentColor} />,
    };
  });

  const activeRoute = state.routes[state.index];
  const selectedValue = routes.some((route) => route.key === activeRoute?.key)
    ? activeRoute.key
    : routes.find((route) => route.name === 'index')?.key ?? routes[0]?.key;

  const handleValueChange = (nextKey: string) => {
    const route = state.routes.find((candidate) => candidate.key === nextKey);
    if (!route) return;

    const event = navigation.emit({
      type: 'tabPress',
      target: route.key,
      canPreventDefault: true,
    });

    if (state.routes[state.index]?.key !== route.key && !event.defaultPrevented) {
      navigation.navigate(route.name, route.params);
    }
  };

  if (items.length === 0) return null;

  return (
    <NavigationBar
      items={items}
      value={selectedValue}
      onValueChange={handleValueChange}
      labelVisibility="always"
      insetBottom
      insetSides={false}
      containerColor={KlippColors.white}
      contentColor={KlippColors.muted}
      selectedContentColor={accentColor}
      indicatorColor={accentSoftColor}
      accessibilityLabel="Navegación principal"
      style={{
        borderTopWidth: 1,
        borderTopColor: KlippColors.border,
      }}
    />
  );
}
