import React, { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  BookOpen,
  IndianRupee,
  Menu,
  ReceiptText,
  Boxes,
  Settings,
  Users,
} from 'lucide-react-native';
import AppMenu, { MenuProvider } from '../components/AppMenu';
import { confirmLogout, useAppStore } from '../store/useAppStore';
import { counterOf, isOwnerUser } from '../utils/access';
import { openLink } from '../utils/dialogs';
import { t, useLang } from '../utils/i18n';
import LoginScreen from '../screens/LoginScreen';
import DashboardScreen from '../screens/DashboardScreen';
import PosScreen from '../screens/PosScreen';
import ProductsScreen from '../screens/ProductsScreen';
import StockScreen from '../screens/StockScreen';
import CustomersScreen from '../screens/CustomersScreen';
import BillsScreen from '../screens/BillsScreen';
import StaffScreen from '../screens/StaffScreen';
import SalaryScreen from '../screens/SalaryScreen';

const Tab = createBottomTabNavigator();
const WEB_SETTINGS = 'https://smartdukaan-beige.vercel.app/settings';
const Nothing = () => null;

/** Every page this person may open. `bottom` pages also have a button in the bottom bar. */
function pagesFor(user) {
  const isOwner = isOwnerUser(user);
  const perms = user?.permissions || {};
  const products = isOwner || Boolean(perms.canManageProducts);
  return [
    { name: 'Dashboard', label: 'Home', group: 'Every day', icon: LayoutDashboard, screen: DashboardScreen, bottom: true, show: isOwner || Boolean(perms.canViewReports) },
    { name: 'POS', label: 'New Bill', group: 'Every day', icon: ShoppingCart, screen: PosScreen, bottom: true, show: true },
    { name: 'Udhaar', label: 'Udhaar', group: 'Every day', icon: BookOpen, screen: CustomersScreen, bottom: true, show: isOwner || perms.canManageUdhaar !== false },
    { name: 'Bills', label: 'Bills', group: 'Every day', icon: ReceiptText, screen: BillsScreen, bottom: true, show: true },
    { name: 'Products', label: 'Products', group: 'Shop', icon: Package, screen: ProductsScreen, show: products },
    { name: 'Stock', label: 'Stock & Suppliers', group: 'Shop', icon: Boxes, screen: StockScreen, show: products },
    { name: 'Staff', label: 'Staff', group: 'Manage', icon: Users, screen: StaffScreen, show: isOwner },
    { name: 'Salary', label: 'Staff Salary', group: 'Manage', icon: IndianRupee, screen: SalaryScreen, show: isOwner },
  ].filter((p) => p.show);
}

export default function AppNavigator() {
  const ready = useAppStore((s) => s.ready);
  const user = useAppStore((s) => s.user);
  const shop = useAppStore((s) => s.shop);
  const lang = useLang((s) => s.lang);
  const { bottom } = useSafeAreaInsets(); // room for the phone's own navigation bar
  const navigationRef = useNavigationContainerRef();
  const [menuOpen, setMenuOpen] = useState(false);

  if (!ready) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: '#f8fafc' }}>
        <ActivityIndicator size="large" color="#0d9488" />
      </View>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  const isOwner = isOwnerUser(user);
  const pages = pagesFor(user);
  const closeMenu = () => setMenuOpen(false);

  const groups = ['Every day', 'Shop', 'Manage']
    .map((title) => ({
      title,
      items: pages
        .filter((p) => p.group === title)
        .map((p) => ({
          ...p,
          onPress: () => {
            closeMenu();
            navigationRef.navigate(p.name);
          },
        })),
    }))
    .filter((g) => g.items.length > 0);
  if (isOwner) {
    groups[groups.length - 1].items.push({
      name: 'WebSettings',
      label: 'Shop Settings & Plan',
      hint: 'Opens the website',
      icon: Settings,
      external: true,
      onPress: () => {
        closeMenu();
        openLink(WEB_SETTINGS);
      },
    });
  }

  return (
    <MenuProvider value={() => setMenuOpen(true)}>
      <NavigationContainer ref={navigationRef}>
        <Tab.Navigator
          initialRouteName={isOwner ? 'Dashboard' : 'POS'}
          backBehavior="history"
          screenOptions={{
            headerShown: false,
            tabBarHideOnKeyboard: true,
            tabBarAllowFontScaling: false, // larger system text would cut the labels
            tabBarActiveTintColor: '#0d9488',
            tabBarInactiveTintColor: '#64748b',
            tabBarStyle: {
              height: 68 + bottom,
              paddingBottom: 8 + bottom,
              paddingTop: 6,
              borderTopColor: '#e2e8f0',
            },
            tabBarLabelStyle: {
              fontSize: 11,
              lineHeight: 15,
              fontWeight: '700',
            },
          }}
        >
          {pages.map(({ name, label, icon: Icon, screen, bottom: inBar }) => (
            <Tab.Screen
              key={name}
              name={name}
              component={screen}
              options={{
                tabBarLabel: t(label, lang),
                tabBarIcon: ({ color, size }) => <Icon color={color} size={size} />,
                ...(inBar ? {} : { tabBarButton: Nothing, tabBarItemStyle: { display: 'none' } }),
              }}
            />
          ))}
          <Tab.Screen
            name="Menu"
            component={Nothing}
            options={{ tabBarLabel: t('Menu', lang), tabBarIcon: ({ color, size }) => <Menu color={color} size={size} /> }}
            listeners={{
              tabPress: (e) => {
                e.preventDefault(); // opens the list of pages instead of a page of its own
                setMenuOpen(true);
              },
            }}
          />
        </Tab.Navigator>
      </NavigationContainer>
      <AppMenu
        visible={menuOpen}
        title={shop?.name || 'SmartDukaan'}
        subtitle={isOwner ? `${user.name || 'Owner'} • Owner` : `${user.name || 'Cashier'} • Counter ${counterOf(user)}`}
        groups={groups}
        current={menuOpen && navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : ''}
        onClose={closeMenu}
        onSignOut={() => {
          closeMenu();
          setTimeout(confirmLogout, 300); // iPhones show no question while the menu is still closing
        }}
      />
    </MenuProvider>
  );
}
