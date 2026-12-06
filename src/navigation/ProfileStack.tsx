import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  BalancesScreen,
  DeleteAccountScreen,
  DocumentsScreen,
  IdVerificationScreen,
  MemoryScreen,
  PortfolioScreen,
  PreferencesScreen,
  ProfileEditScreen,
  ProfileHomeScreen,
  ThemesScreen,
} from '../screens/profile/ProfileScreens';
import ConnectedAssistantsScreen from '../screens/profile/ConnectedAssistantsScreen';
import { useAppTheme } from '../context/AppThemeContext';

export type ProfileStackParamList = {
  ProfileHome: undefined;
  ProfileEdit: undefined;
  Documents: undefined;
  Portfolio: undefined;
  Memory: undefined;
  Preferences: undefined;
  ProfileThemes: undefined;
  Balances: undefined;
  IdVerification: undefined;
  DeleteAccount: undefined;
  ConnectedAssistants: undefined;
};

const Stack = createNativeStackNavigator<ProfileStackParamList>();

/** Fully native profile hub and account settings stack. */
export function ProfileStack() {
  const { palette } = useAppTheme();
  return (
    <Stack.Navigator
      screenOptions={{
        animation: 'fade_from_bottom',
        animationDuration: 220,
        // The app header above the page (NativeAppHeader) shows each page's title and Back, so the stack draws
        // no header of its own (owner, 2026-11-29: one curved card on every screen).
        headerShown: false,
        contentStyle: { backgroundColor: palette.muted },
      }}
    >
      <Stack.Screen name="ProfileHome" component={ProfileHomeScreen} options={{ title: 'Profile' }} />
      <Stack.Screen name="ProfileEdit" component={ProfileEditScreen} options={{ title: 'Edit profile' }} />
      <Stack.Screen name="Documents" component={DocumentsScreen} />
      <Stack.Screen name="Portfolio" component={PortfolioScreen} />
      <Stack.Screen name="Memory" component={MemoryScreen} />
      <Stack.Screen name="Preferences" component={PreferencesScreen} />
      <Stack.Screen name="ProfileThemes" component={ThemesScreen} options={{ title: 'Themes' }} />
      <Stack.Screen name="Balances" component={BalancesScreen} />
      <Stack.Screen name="IdVerification" component={IdVerificationScreen} options={{ title: 'ID verification' }} />
      <Stack.Screen name="DeleteAccount" component={DeleteAccountScreen} options={{ title: 'Delete account' }} />
      <Stack.Screen name="ConnectedAssistants" component={ConnectedAssistantsScreen} options={{ title: 'Connected AI assistants' }} />
    </Stack.Navigator>
  );
}
