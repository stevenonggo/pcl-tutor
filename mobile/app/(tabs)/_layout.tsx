import { Redirect, Tabs } from 'expo-router';
import { ActivityIndicator, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useAuth } from '@/stores/AuthProvider';
import { colors, fonts, spacing } from '@/theme';

/**
 * Gate for the main (tabs) route group: unauthenticated visitors are sent to
 * sign-in; while the stored session is being restored a full-screen loader is
 * shown instead of flashing the wrong screen.
 *
 * Navigation is a full-width bottom bar (Home, Find, Requests, Sessions,
 * Profile); the active item carries the green accent. The set is role-based,
 * mirroring the website's role-aware navigation: students get the tutor
 * discovery ("find") entry, tutors manage their workspace from the dashboard
 * and the availability routes instead.
 */
export default function TabsLayout() {
  const { status, profile } = useAuth();
  const isTutor = profile?.role === 'tutor';

  if (status === 'unauthenticated') {
    return <Redirect href="/(auth)/login" />;
  }

  if (status === 'restoring') {
    return (
      <View style={restoringStyles}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.primaryDark,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontFamily: fonts.body, fontSize: 10, fontWeight: '600' },
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          // Do NOT override height / paddingBottom here: react-navigation
          // automatically reserves the OS navigation-bar safe-area inset
          // below the bar, which is what keeps the menu ABOVE the system
          // keys (YouTube-style). Overriding those values is what made the
          // labels get sliced. Compactness comes from the small icon (22px)
          // and 10px label instead.
        },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen
        name="dashboard"
        options={{
          title: 'Home',
          tabBarIcon: (props) => <TabIcon name="grid-outline" {...props} />,
        }}
      />
      {!isTutor ? (
        <Tabs.Screen
          name="find"
          options={{
            title: 'Find',
            tabBarIcon: (props) => <TabIcon name="search-outline" {...props} />,
          }}
        />
      ) : null}
      <Tabs.Screen
        name="requests"
        options={{
          title: 'Requests',
          tabBarIcon: (props) => <TabIcon name="swap-horizontal-outline" {...props} />,
        }}
      />
      <Tabs.Screen
        name="sessions"
        options={{
          title: 'Sessions',
          tabBarIcon: (props) => <TabIcon name="calendar-outline" {...props} />,
        }}
      />
      <Tabs.Screen
        name="me"
        options={{
          title: 'Profile',
          tabBarIcon: (props) => <TabIcon name="person-circle-outline" {...props} />,
        }}
      />
    </Tabs>
  );
}

function TabIcon({
  name,
  color,
}: {
  name: keyof typeof Ionicons.glyphMap;
  color: unknown;
  size: number;
}) {
  // The navigator hands down a ColorValue (string | number | native); Ionicons
  // accepts a concrete string, so normalize it here. The icon renders at a
  // fixed 22px (slightly smaller than the navigator's 24px default) so the
  // compact 44px bar never clips the label underneath.
  const iconColor = typeof color === 'string' ? color : colors.primaryDark;
  return <Ionicons name={name} size={22} color={iconColor} />;
}

const restoringStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  backgroundColor: colors.background,
  flex: 1,
  gap: spacing.sm,
  justifyContent: 'center',
};
