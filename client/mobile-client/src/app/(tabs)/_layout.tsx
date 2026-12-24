import React, { useEffect, useRef } from 'react';
import { Redirect, Tabs } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components/ui/app-text';
import { COLORS } from '../../constants/theme';
import { useAuth } from '../../context/auth-context';
import { useNotificationBadge } from '../../context/notification-badge-context';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

function NotificationBellIcon({
  color,
  size,
  focused,
  unreadCount,
}: {
  color: string;
  size: number;
  focused: boolean;
  unreadCount: number;
}) {
  const badgeScale = useRef(new Animated.Value(unreadCount > 0 ? 1 : 0)).current;
  const prevCountRef = useRef(unreadCount);

  useEffect(() => {
    if (unreadCount <= 0) {
      badgeScale.setValue(0);
    } else if (prevCountRef.current !== unreadCount) {
      badgeScale.setValue(0.65);
      Animated.spring(badgeScale, {
        toValue: 1,
        speed: 24,
        bounciness: 10,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    } else {
      badgeScale.setValue(1);
    }
    prevCountRef.current = unreadCount;
  }, [badgeScale, unreadCount]);

  const badgeLabel = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <View style={[styles.iconPill, focused && styles.activeIconPill, focused && styles.activeIconPillScale]}>
      <MaterialCommunityIcons name="bell-outline" size={size} color={color} />
      {unreadCount > 0 && (
        <Animated.View
          accessibilityLabel={`${unreadCount} thông báo chưa đọc`}
          style={[
            styles.notificationBadge,
            unreadCount > 9 && styles.notificationBadgeWide,
            { transform: [{ scale: badgeScale }] },
          ]}
        >
          <Text style={styles.notificationBadgeText}>{badgeLabel}</Text>
        </Animated.View>
      )}
    </View>
  );
}

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { unreadCount } = useNotificationBadge();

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
            <NotificationBellIcon
              color={color}
              size={size}
              focused={focused}
              unreadCount={unreadCount}
            />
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
  notificationBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: '#C5EED2',
    borderWidth: 1.5,
    borderColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notificationBadgeWide: {
    right: -8,
    paddingHorizontal: 5,
  },
  notificationBadgeText: {
    color: COLORS.primaryDark,
    fontSize: 10,
    fontWeight: '800',
    lineHeight: 12,
    textAlign: 'center',
  },
});
