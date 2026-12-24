import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/ui/app-text';

import { AuthAPI } from '../api/auth.api';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { COLORS } from '../constants/theme';
import { useAuth } from '../context/auth-context';
import { AnimatedEntrance } from '../components/ui/animated-effects';

export default function ChangePasswordScreen() {
  const router = useRouter();
  const { token, user, setUser } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submit = async () => {
    if (!token || !user) return;
    if (newPassword.length < 12) {
      Alert.alert('Mật khẩu chưa đủ mạnh', 'Mật khẩu mới cần ít nhất 12 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Mật khẩu không khớp', 'Vui lòng nhập lại mật khẩu xác nhận.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await AuthAPI.changePassword(
        currentPassword,
        newPassword,
        token,
      );
      if (!response.success) throw new Error(response.message);

      setUser({ ...user, mustChangePassword: false });
      router.replace('/(tabs)');
    } catch (error) {
      Alert.alert(
        'Không đổi được mật khẩu',
        error instanceof Error ? error.message : 'Vui lòng thử lại.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <AnimatedEntrance delay={40} duration={360} offsetY={16}>
      <View style={styles.card}>
        <MaterialCommunityIcons
          name="shield-lock-outline"
          size={42}
          color={COLORS.primary}
        />
        <Text style={styles.title}>Đổi mật khẩu tạm</Text>
        <Text style={styles.description}>
          Để bảo vệ tài khoản, hãy đổi mật khẩu được cấp trước khi tiếp tục.
          Mật khẩu mới cần ít nhất 12 ký tự.
        </Text>
        <Input
          placeholder="Mật khẩu tạm hiện tại"
          value={currentPassword}
          onChangeText={setCurrentPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="current-password"
        />
        <Input
          placeholder="Mật khẩu mới (ít nhất 12 ký tự)"
          value={newPassword}
          onChangeText={setNewPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
        />
        <Input
          placeholder="Nhập lại mật khẩu mới"
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
        />
        <Button
          title={isSubmitting ? 'Đang cập nhật…' : 'ĐỔI MẬT KHẨU'}
          onPress={() => void submit()}
          loading={isSubmitting}
          disabled={
            isSubmitting ||
            !currentPassword ||
            !newPassword ||
            !confirmPassword
          }
          style={styles.submitButton}
        />
      </View>
      </AnimatedEntrance>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#F6FAF7',
  },
  card: {
    gap: 16,
    padding: 24,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
  },
  title: {
    color: COLORS.primaryDark,
    fontSize: 24,
    fontWeight: '800',
  },
  description: {
    color: '#5D7063',
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  submitButton: {
    width: '100%',
    backgroundColor: COLORS.primaryDark,
    borderRadius: 28,
    minHeight: 52,
  },
});
