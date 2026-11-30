import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import SearchScreen from './src/screens/SearchScreen';
import BanksScreen from './src/screens/BanksScreen';
import BankDetailScreen from './src/screens/BankDetailScreen';
import StaffInventoryScreen from './src/screens/StaffInventoryScreen';
import RemindersScreen from './src/screens/RemindersScreen';
import { COLORS } from './src/constants/theme';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: true,
        headerStyle: { backgroundColor: COLORS.surface },
        headerTitleStyle: { fontWeight: '800', color: COLORS.text },
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarStyle: {
          height: 62,
          paddingBottom: 8,
          paddingTop: 6,
          backgroundColor: COLORS.surface,
          borderTopColor: COLORS.border,
        },
        tabBarIcon: ({ color, size, focused }) => {
          let iconName = 'search';
          if (route.name === 'Find Blood') iconName = focused ? 'water' : 'water-outline';
          else if (route.name === 'Blood Banks') iconName = focused ? 'business' : 'business-outline';
          else if (route.name === 'Manage Stock') iconName = focused ? 'create' : 'create-outline';
          else if (route.name === 'Reminders') iconName = focused ? 'notifications' : 'notifications-outline';
          return <Ionicons name={iconName} size={size} color={color} />;
        },
      })}
    >
      <Tab.Screen
        name="Find Blood"
        component={SearchScreen}
        options={{ headerShown: false, title: 'Find Blood' }}
      />
      <Tab.Screen
        name="Blood Banks"
        component={BanksScreen}
        options={{ headerShown: false, title: 'Blood Banks' }}
      />
      <Tab.Screen
        name="Manage Stock"
        component={StaffInventoryScreen}
        options={{ headerShown: false, title: 'Manage Stock' }}
      />
      <Tab.Screen
        name="Reminders"
        component={RemindersScreen}
        options={{ title: 'Reminders & System' }}
      />
    </Tab.Navigator>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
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
    </SafeAreaProvider>
  );
}
