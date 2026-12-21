import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  BookOpen,
  ReceiptText,
  Boxes,
  Users,
} from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import LoginScreen from '../screens/LoginScreen';
import DashboardScreen from '../screens/DashboardScreen';
import PosScreen from '../screens/PosScreen';
import ProductsScreen from '../screens/ProductsScreen';
import StockScreen from '../screens/StockScreen';
import CustomersScreen from '../screens/CustomersScreen';
import BillsScreen from '../screens/BillsScreen';
import StaffScreen from '../screens/StaffScreen';

const Tab = createBottomTabNavigator();

export default function AppNavigator() {
  const ready = useAppStore((s) => s.ready);
  const user = useAppStore((s) => s.user);

  if (!ready) return null;

  if (!user) {
    return <LoginScreen />;
  }

  const isOwner = (user?.role || 'owner') === 'owner';
  const perms = user?.permissions || {};
  const canViewDashboard = isOwner || Boolean(perms.canViewReports);
  const canManageProducts = isOwner || Boolean(perms.canManageProducts);
  const canManageUdhaar = isOwner || Boolean(perms.canManageUdhaar);

  const initialRoute = isOwner ? 'Dashboard' : 'POS';

  return (
    <NavigationContainer>
      <Tab.Navigator
        initialRouteName={initialRoute}
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: '#0d9488',
          tabBarInactiveTintColor: '#64748b',
          tabBarStyle: {
            height: 62,
            paddingBottom: 8,
            paddingTop: 6,
            borderTopColor: '#e2e8f0',
          },
          tabBarLabelStyle: {
            fontSize: 10,
            fontWeight: '700',
          },
        }}
      >
        {canViewDashboard && (
          <Tab.Screen
            name="Dashboard"
            component={DashboardScreen}
            options={{
              tabBarIcon: ({ color, size }) => <LayoutDashboard color={color} size={size} />,
            }}
          />
        )}
        <Tab.Screen
          name="POS"
          component={PosScreen}
          options={{
            tabBarLabel: 'POS Billing',
            tabBarIcon: ({ color, size }) => <ShoppingCart color={color} size={size} />,
          }}
        />
        {canManageProducts && (
          <Tab.Screen
            name="Products"
            component={ProductsScreen}
            options={{
              tabBarIcon: ({ color, size }) => <Package color={color} size={size} />,
            }}
          />
        )}
        {canManageProducts && (
          <Tab.Screen
            name="Stock"
            component={StockScreen}
            options={{
              tabBarIcon: ({ color, size }) => <Boxes color={color} size={size} />,
            }}
          />
        )}
        {canManageUdhaar && (
          <Tab.Screen
            name="Udhaar"
            component={CustomersScreen}
            options={{
              tabBarIcon: ({ color, size }) => <BookOpen color={color} size={size} />,
            }}
          />
        )}
        <Tab.Screen
          name="Bills"
          component={BillsScreen}
          options={{
            tabBarIcon: ({ color, size }) => <ReceiptText color={color} size={size} />,
          }}
        />
        {isOwner && (
          <Tab.Screen
            name="Staff"
            component={StaffScreen}
            options={{
              tabBarIcon: ({ color, size }) => <Users color={color} size={size} />,
            }}
          />
        )}
      </Tab.Navigator>
    </NavigationContainer>
  );
}
