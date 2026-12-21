import React from 'react';
import { Redirect, Tabs } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../../constants/theme';
import { useAuth } from '../../context/auth-context';

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  if (user?.mustChangePassword) {
    return <Redirect href="/change-password" />;
  }

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: '#FFFFFF',
        tabBarInactiveTintColor: '#B9CCBE',
        tabBarStyle: {
          backgroundColor: COLORS.card,
          borderTopColor: COLORS.border,
          borderTopWidth: 1,
          paddingBottom: 6 + insets.bottom,
          paddingTop: 6,
          height: 68 + insets.bottom,
        },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
        headerShown: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Điểm danh',
          tabBarIcon: ({ color, size, focused }) => (
            <View
              style={[
                styles.iconPill,
                focused && styles.activeIconPill,
                focused && styles.activeIconPillScale,
              ]}
            >
              <MaterialCommunityIcons name="map-marker-check" size={size} color={color} />
            </View>
          ),
        }}
      />

      <Tabs.Screen
        name="schedule"
        options={{
          title: 'Lịch học',
          tabBarIcon: ({ color, size, focused }) => (
            <View style={[styles.iconPill, focused && styles.activeIconPill, focused && styles.activeIconPillScale]}>
              <MaterialCommunityIcons name="calendar-month" size={size} color={color} />
            </View>
          ),
        }}
      />

      <Tabs.Screen
        name="ble-broadcast"
        options={{
          href:
            user?.role === 'organizer' || user?.role === 'admin'
              ? undefined
              : null,
          title: 'Phát BLE',
          tabBarIcon: ({ color, size, focused }) => (
            <View style={[styles.iconPill, focused && styles.activeIconPill, focused && styles.activeIconPillScale]}>
              <MaterialCommunityIcons name="bluetooth-connect" size={size} color={color} />
            </View>
          ),
        }}
      />

      <Tabs.Screen
        name="notifications"
        options={{
          title: 'Thông báo',
          tabBarIcon: ({ color, size, focused }) => (
            <View style={[styles.iconPill, focused && styles.activeIconPill, focused && styles.activeIconPillScale]}>
              <MaterialCommunityIcons name="bell-outline" size={size} color={color} />
            </View>
          ),
        }}
      />

      <Tabs.Screen
        name="search"
        options={{
          href: null,
        }}
      />

      <Tabs.Screen
        name="history"
        options={{
          href: null,
        }}
      />

      <Tabs.Screen
        name="profile"
        options={{
          title: 'Thông tin',
          tabBarIcon: ({ color, size, focused }) => (
            <View style={[styles.iconPill, focused && styles.activeIconPill, focused && styles.activeIconPillScale]}>
              <MaterialCommunityIcons name="account" size={size} color={color} />
            </View>
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  iconPill: {
    width: 38,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 15,
  },
  activeIconPill: {
    backgroundColor: '#67AD81',
  },
  activeIconPillScale: { width: 48, height: 34 },
});
