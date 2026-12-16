import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Role } from '@gps-attendance/shared';

import { useAuth } from '../../context/auth-context';
import { useLiveNotifications } from '../../context/notification-live-context';
import { restoreDevMode, setDevMode } from '../../services/dev-mode';
import { colors } from '../../../theme';

const ROLE_LABELS: Record<Role, string> = {
  participant: 'Sinh viên',
  organizer: 'Giảng viên',
  admin: 'Quản trị viên',
};

export default function Profile() {
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();
  const { unreadCount } = useLiveNotifications();
  const [devModeEnabled, setDevModeEnabled] = useState(false);

  const fullname = user?.fullname ?? 'Người dùng';
  const initial = fullname.trim().split(' ').at(-1)?.charAt(0).toUpperCase() || '?';
  const roleLabel = user ? ROLE_LABELS[user.role] : '—';

  useEffect(() => {
    void restoreDevMode().then(setDevModeEnabled);
  }, []);

  const handleToggleDevMode = (enabled: boolean) => {
    setDevModeEnabled(enabled);
    void setDevMode(enabled).catch(() => {});
  };

  const performSignOut = async () => {
    try {
      await logout();
    } catch {
      // logout() đã xoá token/user cục bộ dù API lỗi, nên vẫn cho thoát
    }
    router.replace('/login');
  };

  const handleSignOut = () => {
    if (Platform.OS === 'web') {
      if (window.confirm('Bạn có chắc muốn đăng xuất khỏi Dlu Attendance không?')) {
        void performSignOut();
      }
      return;
    }
    Alert.alert('Đăng xuất', 'Bạn có chắc muốn đăng xuất không?', [
      { text: 'Huỷ', style: 'cancel' },
      {
        text: 'Đăng xuất',
        style: 'destructive',
        onPress: () => void performSignOut(),
      },
    ]);
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Dlu Attendance Profile Hero */}
      <LinearGradient
        colors={[colors.primary, colors.primaryDark]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.hero, { paddingTop: Math.max(insets.top, 14) + 16 }]}
      >
        <Text style={styles.heroBrand}>DLU ATTENDANCE</Text>
        <View style={styles.heroProfileRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initial}</Text>
          </View>
          <View style={styles.info}>
            <Text style={styles.name} numberOfLines={1}>
              {fullname}
            </Text>
            <View style={styles.metaRow}>
              <View style={styles.rolePill}>
                <Text style={styles.rolePillText}>{roleLabel}</Text>
              </View>
              <Text style={styles.codeText}>MS: {user?.code ?? '—'}</Text>
            </View>
          </View>
        </View>
      </LinearGradient>

      <View style={styles.body}>
        {/* Menu Group */}
        <View style={styles.menuCard}>
          <Pressable
            onPress={() => router.push('/profile/details')}
            style={({ pressed }) => [
              styles.menuItem,
              pressed && styles.menuItemPressed,
            ]}
          >
            <View style={[styles.menuIconBox, { backgroundColor: colors.primaryLight }]}>
              <Ionicons
                name="person-circle-outline"
                size={21}
                color={colors.primary}
              />
            </View>
            <View style={styles.menuTextGroup}>
              <Text style={styles.menuTitle}>Thông tin cá nhân</Text>
              <Text style={styles.menuDesc}>Xem & cập nhật hồ sơ sinh viên LMS</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </Pressable>

          <View style={styles.menuDivider} />

          <Pressable
            onPress={() => router.push('/notifications')}
            style={({ pressed }) => [
              styles.menuItem,
              pressed && styles.menuItemPressed,
            ]}
          >
            <View style={[styles.menuIconBox, { backgroundColor: colors.warningLight }]}>
              <Ionicons
                name="notifications-outline"
                size={20}
                color={colors.warning}
              />
            </View>
            <View style={styles.menuTextGroup}>
              <Text style={styles.menuTitle}>Thông báo & Cảnh báo</Text>
              <Text style={styles.menuDesc}>Mở điểm danh, cảnh cáo & cấm thi</Text>
            </View>
            {unreadCount > 0 && (
              <View style={styles.unreadBadge}>
                <Text style={styles.unreadBadgeText}>{unreadCount}</Text>
              </View>
            )}
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </Pressable>
        </View>

        {/* Dev Mode Card */}
        <View style={styles.menuCard}>
          <View style={styles.devRow}>
            <View style={[styles.menuIconBox, { backgroundColor: '#EEF2FF' }]}>
              <Ionicons name="construct-outline" size={20} color="#465FFF" />
            </View>
            <View style={styles.menuTextGroup}>
              <Text style={styles.menuTitle}>Chế độ dev</Text>
              <Text style={styles.menuDesc}>
                Hiện thêm công cụ dành cho lập trình viên
              </Text>
            </View>
            <Switch
              value={devModeEnabled}
              onValueChange={handleToggleDevMode}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor="#FFFFFF"
            />
          </View>

          {devModeEnabled && (
            <>
              <View style={styles.menuDivider} />
              <Pressable
                onPress={() => router.push('/dev')}
                style={({ pressed }) => [
                  styles.menuItem,
                  pressed && styles.menuItemPressed,
                ]}
              >
                <View style={[styles.menuIconBox, { backgroundColor: colors.primaryLight }]}>
                  <Ionicons name="terminal-outline" size={19} color={colors.primary} />
                </View>
                <View style={styles.menuTextGroup}>
                  <Text style={styles.menuTitle}>Mở trang dev</Text>
                  <Text style={styles.menuDesc}>Giả lập vị trí & cấu hình thử nghiệm</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </Pressable>
            </>
          )}
        </View>

        {/* Sign Out */}
        <Pressable
          onPress={handleSignOut}
          style={({ pressed }) => [
            styles.logout,
            pressed && styles.logoutPressed,
          ]}
        >
          <Ionicons name="log-out-outline" size={20} color={colors.danger} />
          <Text style={styles.logoutText}>Đăng xuất</Text>
        </Pressable>

        <Text style={styles.versionText}>Dlu Attendance · v1.0.0</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingBottom: 36,
  },
  hero: {
    paddingHorizontal: 20,
    paddingBottom: 24,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
  },
  heroBrand: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.4,
    color: 'rgba(255,255,255,0.75)',
    marginBottom: 14,
  },
  heroProfileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  avatarText: {
    fontSize: 24,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  info: {
    flex: 1,
    gap: 6,
  },
  name: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rolePill: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  rolePillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  codeText: {
    fontSize: 13,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.85)',
  },
  body: {
    paddingHorizontal: 16,
    paddingTop: 18,
    gap: 14,
  },
  menuCard: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    shadowColor: '#002E18',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  menuItemPressed: {
    backgroundColor: colors.background,
  },
  menuDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginLeft: 66,
  },
  menuIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTextGroup: {
    flex: 1,
    gap: 2,
  },
  menuTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  menuDesc: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  unreadBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  unreadBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  devRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  logout: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: colors.dangerLight,
    marginTop: 4,
  },
  logoutPressed: {
    opacity: 0.75,
  },
  logoutText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.danger,
  },
  versionText: {
    textAlign: 'center',
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 6,
  },
});
