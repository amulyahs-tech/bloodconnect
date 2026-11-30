import React, { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import SearchScreen from './src/screens/SearchScreen';
import BanksScreen from './src/screens/BanksScreen';
import BankDetailScreen from './src/screens/BankDetailScreen';
import StaffInventoryScreen from './src/screens/StaffInventoryScreen';
import SwapScreen from './src/screens/SwapScreen';
import RemindersScreen from './src/screens/RemindersScreen';
import { COLORS } from './src/constants/theme';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

function MainTabs() {
  const insets = useSafeAreaInsets();
  const bottomPad = Platform.OS === 'web' ? 8 : Math.max(insets.bottom, 8);
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: true,
        headerStyle: { backgroundColor: COLORS.surface },
        headerTitleStyle: { fontWeight: '800', color: COLORS.text },
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarStyle: {
          height: 56 + bottomPad,
          paddingBottom: bottomPad,
          paddingTop: 6,
          backgroundColor: COLORS.surface,
          borderTopColor: COLORS.border,
        },
        tabBarIcon: ({ color, size, focused }) => {
          let iconName = 'search';
          if (route.name === 'Find Blood') iconName = focused ? 'water' : 'water-outline';
          else if (route.name === 'Blood Banks') iconName = focused ? 'business' : 'business-outline';
          else if (route.name === 'Swap') iconName = focused ? 'swap-horizontal' : 'swap-horizontal-outline';
          else if (route.name === 'Manage Stock') iconName = focused ? 'create' : 'create-outline';
          else if (route.name === 'Reminders') iconName = focused ? 'notifications' : 'notifications-outline';
          return <Ionicons name={iconName} size={size} color={color} />;
        },
      })}
    >
      <Tab.Screen
        name="Find Blood"
        component={SearchScreen}
        options={{ headerShown: false, title: 'Search' }}
      />
      <Tab.Screen
        name="Blood Banks"
        component={BanksScreen}
        options={{ headerShown: false, title: 'Banks' }}
      />
      <Tab.Screen
        name="Swap"
        component={SwapScreen}
        options={{ headerShown: false, title: 'Swap' }}
      />
      <Tab.Screen
        name="Manage Stock"
        component={StaffInventoryScreen}
        options={{ headerShown: false, title: 'Stock' }}
      />
      <Tab.Screen
        name="Reminders"
        component={RemindersScreen}
        options={{ title: 'Alerts' }}
      />
    </Tab.Navigator>
  );
}

export default function App() {
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const style = document.createElement('style');
      style.textContent = `
        html, body, #root {
          width: 100%;
          max-width: 100vw;
          height: 100%;
          height: 100dvh;
          margin: 0;
          padding: 0;
          overflow: hidden;
          background: #F1F5F9;
          -webkit-text-size-adjust: 100%;
        }
      `;
      document.head.appendChild(style);
      const vp = document.querySelector('meta[name="viewport"]');
      if (vp) {
        vp.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover');
      }
      return () => {
        document.head.removeChild(style);
      };
    }
    return undefined;
  }, []);

  return (
    <SafeAreaProvider>
      <View style={styles.rootShell}>
        <NavigationContainer>
          <StatusBar style="dark" />
          <Stack.Navigator>
            <Stack.Screen
              name="Home"
              component={MainTabs}
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="BankDetail"
              component={BankDetailScreen}
              options={({ route }) => ({
                title: route.params?.bankName || 'Blood Bank Details',
                headerTintColor: COLORS.primary,
                headerTitleStyle: { color: COLORS.text, fontWeight: '700' },
              })}
            />
          </Stack.Navigator>
        </NavigationContainer>
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  rootShell: {
    flex: 1,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 540 : undefined,
    alignSelf: 'center',
    backgroundColor: COLORS.background,
    overflow: 'hidden',
  },
});
