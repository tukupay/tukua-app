import React from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { LoginScreen } from '../screens/LoginScreen';
import { RegisterScreen } from '../screens/RegisterScreen';
import { ResetPasswordScreen } from '../screens/ResetPasswordScreen';
import { GuestTabsScreen, type GuestTabsParams } from '../screens/public/GuestTabsScreen';
import { MainTabs } from './MainTabs';
import { RootStackParamList } from './types';
import { rootNavigationRef } from './rootNavigation';
import { useAuth } from '../context/AuthContext';
import { useDeskAuth } from '../context/DeskAuthContext';
import { useAppTheme } from '../context/AppThemeContext';
import { MobileErrorBoundary } from '../components/MobileErrorBoundary';
import { DashboardBackground } from '../components/dashboard/DashboardBackground';
import { PermissionWizard } from '../components/onboarding/PermissionWizard';
import { currentRouteName } from './currentRoute';
import { setUsageRole, trackScreen } from '../lib/appUsage';
import { setErrorContext } from '../lib/errorStore';
import { ActivationPrompt } from '../components/activation/ActivationPrompt';

/** The signed-out front door (Sign in · Pay fees · Create account) is a root route too. */
type AppStackParamList = RootStackParamList & { Guest: GuestTabsParams };

const Stack = createNativeStackNavigator<AppStackParamList>();

const linking = {
  prefixes: [
    'tukua://',
    'https://tukua.ai',
    'https://www.tukua.ai',
    ...(typeof window !== 'undefined' && window.location?.origin
      ? [window.location.origin]
      : ['http://localhost:8081', 'http://127.0.0.1:8081']),
  ],
  config: {
    screens: {
      ResetPassword: {
        path: 'reset-password',
        parse: {
          token: (v: string) => v,
          type: (v: string) => v,
          expires_at: (v: string) => v,
          email: (v: string) => v,
        },
      },
      // Signed-out front door; tukua://welcome/fees opens the Pay fees page.
      Guest: 'welcome/:tab?',
      Login: 'sign-in',
      Register: 'register',
      Main: {
        path: '',
      },
    },
  },
};

function RootNavigator() {
  const { isAuthenticated: hasSession, sessionUnlocked, loading } = useAuth();
  // No auto sign-in (owner, 5 Dec 2026): a stored session waits on Sign in until the person signs in. AuthContext.
  const isAuthenticated = hasSession && sessionUnlocked;
  // Desk (Nest) is optional — only Dashboard uses it. Chat login is Nest JWT (+ optional WebViews).
  // School picker overlays inside MainTabs so header + bottom nav stay mounted.
  const { deskReady, schoolsReady } = useDeskAuth();

  if (loading || !deskReady || (isAuthenticated && !schoolsReady)) {
    return (
      <View style={styles.gate}>
        <DashboardBackground patternOnly liquid />
        <ActivityIndicator size="large" color="#15411D" />
      </View>
    );
  }

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        statusBarHidden: Platform.OS !== 'web',
        statusBarTranslucent: Platform.OS !== 'web',
        statusBarAnimation: 'fade',
      }}>
      {isAuthenticated ? (
        <Stack.Screen name="Main" component={MainTabs} />
      ) : (
        <>
          {/* First signed-out screen: the book-pager front door. Login/Register stay for deep links and pushes. */}
          <Stack.Screen name="Guest" component={GuestTabsScreen} />
          <Stack.Screen name="Login" component={LoginScreen} />
          <Stack.Screen name="Register" component={RegisterScreen} />
        </>
      )}
      {/* Always reachable via App Links / tukua:// whether logged in or out */}
      <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
    </Stack.Navigator>
  );
}

export function AppNavigator() {
  const { navigationTheme, palette } = useAppTheme();
  const { selectedRole } = useDeskAuth();
  // Parent app usage: the role on the events, and every screen that comes into view (one hook, no calls in screens).
  React.useEffect(() => {
    setUsageRole(selectedRole);
    setErrorContext({ role: selectedRole ? String(selectedRole).slice(0, 30) : null });
  }, [selectedRole]);
  const onNavChange = React.useCallback(() => {
    const name = currentRouteName(rootNavigationRef.getRootState());
    trackScreen(name);
    setErrorContext({ screen: name ? String(name).slice(0, 60) : null });
  }, []);
  return (
    <View style={[styles.root, { backgroundColor: palette.muted }]}>
      <NavigationContainer ref={rootNavigationRef} linking={linking} theme={navigationTheme} onReady={onNavChange} onStateChange={onNavChange}>
        <MobileErrorBoundary>
          <RootNavigator />
        </MobileErrorBoundary>
      </NavigationContainer>
      {/* First run only: one calm card per permission, over everything (nothing else asks at start-up). */}
      <PermissionWizard />
      {/* API refused with account_not_activated / school_not_activated: ask to buy tokens. */}
      <ActivationPrompt />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  gate: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
