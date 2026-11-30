import { Tabs } from 'expo-router/js-tabs';
import { useWindowDimensions } from 'react-native';
import { TabBar } from '@/components/TabBar';
import { useTheme } from '@/theme/theme';
import { WIDE_BREAKPOINT } from '@/theme/tokens';

export default function TabsLayout() {
  const { colors } = useTheme();
  const wide = useWindowDimensions().width >= WIDE_BREAKPOINT;
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} wide={wide} />}
      screenOptions={{
        headerShown: false,
        tabBarPosition: wide ? 'left' : 'bottom',
        sceneStyle: { backgroundColor: colors.background },
        // Switching tabs shifts the old and new screen slightly left/right (toward the tab tapped),
        // cross-fading them: both pages move together, so there is no blank frame in between.
        animation: wide ? 'fade' : 'shift',
      }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="lists" />
      <Tabs.Screen name="nutrition" />
      <Tabs.Screen name="spending" />
      <Tabs.Screen name="more" />
    </Tabs>
  );
}
