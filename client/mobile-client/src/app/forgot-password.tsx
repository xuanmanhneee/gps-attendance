import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/ui/app-text';

import { CampusFooter } from '../components/campus-footer';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { COLORS } from '../constants/theme';
import { AuthAPI } from '../api/auth.api';
import { AnimatedEntrance } from '../components/ui/animated-effects';

const isValidEmail = (email: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [step, setStep] = useState<'email' | 'confirm'>('email');
  const [cooldown, setCooldown] = useState(0);
  const [isRequesting, setIsRequesting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [newPasswordVisible, setNewPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [success, setSuccess] = useState(false);
  const redirectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => {
      setCooldown((remaining) => Math.max(0, remaining - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  useEffect(
    () => () => {
      if (redirectTimer.current) clearTimeout(redirectTimer.current);
    },
    [],
  );

  const showError = (error: unknown, fallback: string) => {
    const message = error instanceof Error ? error.message : fallback;
    Alert.alert('Không thể đặt lại mật khẩu', message);
  };

  const requestCode = async (): Promise<void> => {
    if (!isValidEmail(email)) {
      Alert.alert('Email không hợp lệ', 'Vui lòng nhập địa chỉ email hợp lệ.');
      return;
    }

    try {
      setIsRequesting(true);
      const response = await AuthAPI.requestPasswordReset({
        email: email.trim(),
      });
      if (!response.success) throw new Error(response.message);

      setStep('confirm');
      setCooldown(60);
      setCode('');
    } catch (error) {
      showError(error, 'Không thể gửi mã xác nhận. Vui lòng thử lại.');
    } finally {
      setIsRequesting(false);
    }
  };

  const resendCode = async (): Promise<void> => {
    if (cooldown > 0 || isResending) return;

    try {
      setIsResending(true);
      const response = await AuthAPI.requestPasswordReset({
        email: email.trim(),
      });
      if (!response.success) throw new Error(response.message);

      setCooldown(60);
      setCode('');
    } catch (error) {
      showError(error, 'Không thể gửi lại mã. Vui lòng thử lại sau.');
    } finally {
      setIsResending(false);
    }
  };

  const confirmReset = async (): Promise<void> => {
    if (!/^\d{6}$/.test(code)) {
      Alert.alert('Mã xác nhận không hợp lệ', 'Mã xác nhận phải gồm 6 chữ số.');
      return;
    }
    if (newPassword.length < 8) {
      Alert.alert('Mật khẩu chưa đủ mạnh', 'Mật khẩu mới cần ít nhất 8 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Mật khẩu không khớp', 'Vui lòng nhập lại mật khẩu mới cho chính xác.');
      return;
    }

    try {
      setIsConfirming(true);
      const response = await AuthAPI.confirmPasswordReset({
        email: email.trim(),
        code,
        newPassword,
      });
      if (!response.success) throw new Error(response.message);

      setSuccess(true);
      redirectTimer.current = setTimeout(() => {
        router.replace('/login');
      }, 1500);
    } catch (error) {
      showError(error, 'Không thể cập nhật mật khẩu. Vui lòng thử lại.');
    } finally {
      setIsConfirming(false);
    }
  };

  const returnToLogin = () => router.replace('/login');

  return (
    <View style={styles.background}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <AnimatedEntrance delay={0} duration={320} offsetY={10}>
            <View style={styles.header}>
              <Text style={styles.university}>TRƯỜNG ĐẠI HỌC ĐÀ LẠT</Text>
              <Text style={styles.subtitle}>HỆ THỐNG ĐIỂM DANH THÔNG MINH</Text>
              <View style={styles.headerRule} />
            </View>
          </AnimatedEntrance>

          <AnimatedEntrance delay={90} duration={360} offsetY={16}>
          <View style={styles.card}>
            <Pressable
              accessibilityRole="button"
              onPress={returnToLogin}
              style={styles.backLink}
            >
              <MaterialCommunityIcons
                name="arrow-left"
                size={18}
                color={COLORS.primaryDark}
              />
              <Text style={styles.backLinkText}>Quay lại đăng nhập</Text>
            </Pressable>

            <Text style={styles.cardTitle}>Quên mật khẩu</Text>
            <Text style={styles.cardSubtitle}>
              {step === 'email'
                ? 'Nhập email đã xác minh để nhận mã đặt lại mật khẩu.'
                : `Nhập mã đã gửi đến ${email.trim()}.`}
            </Text>

            {success ? (
              <View accessibilityRole="alert" style={styles.successBox}>
                <MaterialCommunityIcons
                  name="check-circle"
                  size={22}
                  color={COLORS.primary}
                />
                <Text style={styles.successText}>
                  Mật khẩu đã được cập nhật. Đang quay về màn hình đăng nhập...
                </Text>
              </View>
            ) : (
              <>
                {step === 'email' ? (
                  <>
                    <Text style={styles.label}>Email</Text>
                    <Input
                      placeholder="Nhập email đã xác minh"
                      value={email}
                      onChangeText={setEmail}
                      editable={!isRequesting}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="email"
                      leftIcon={
                        <MaterialCommunityIcons
                          name="email-outline"
                          size={20}
                          color={COLORS.primary}
                        />
                      }
                    />
                    <Button
                      title="GỬI MÃ XÁC NHẬN"
                      onPress={() => void requestCode()}
                      loading={isRequesting}
                      disabled={isRequesting || !email.trim()}
                      style={styles.primaryButton}
                    />
                  </>
                ) : (
                  <>
                    <View style={styles.infoBox}>
                      <MaterialCommunityIcons
                        name="email-check-outline"
                        size={21}
                        color={COLORS.primaryDark}
                      />
                      <Text style={styles.infoText}>
                        Nếu email thuộc một tài khoản đã xác minh, mã xác nhận sẽ
                        được gửi đến hộp thư. Mã có hiệu lực trong 5 phút.
                      </Text>
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setStep('email');
                        setCode('');
                      }}
                      style={styles.changeEmail}
                    >
                      <Text style={styles.linkText}>Đổi email</Text>
                    </Pressable>

                    <Text style={styles.label}>Mã xác nhận 6 số</Text>
                    <Input
                      placeholder="000000"
                      value={code}
                      onChangeText={(value) =>
                        setCode(value.replace(/\D/g, '').slice(0, 6))
                      }
                      editable={!isConfirming}
                      keyboardType="number-pad"
                      autoComplete="one-time-code"
                      maxLength={6}
                      autoCapitalize="none"
                      leftIcon={
                        <MaterialCommunityIcons
                          name="numeric"
                          size={20}
                          color={COLORS.primary}
                        />
                      }
                    />

                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{
                        disabled: cooldown > 0 || isResending,
                      }}
                      disabled={cooldown > 0 || isResending}
                      onPress={() => void resendCode()}
                      style={styles.resendButton}
                    >
                      <Text
                        style={[
                          styles.linkText,
                          (cooldown > 0 || isResending) && styles.disabledLink,
                        ]}
                      >
                        {isResending
                          ? 'Đang gửi lại...'
                          : cooldown > 0
                            ? `Gửi lại mã sau ${cooldown}s`
                            : 'Gửi lại mã'}
                      </Text>
                    </Pressable>

                    <Text style={styles.label}>Mật khẩu mới</Text>
                    <Input
                      placeholder="Tối thiểu 8 ký tự"
                      value={newPassword}
                      onChangeText={setNewPassword}
                      editable={!isConfirming}
                      secureTextEntry={!newPasswordVisible}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="new-password"
                      textContentType="newPassword"
                      maxLength={128}
                      leftIcon={
                        <MaterialCommunityIcons
                          name="lock-outline"
                          size={20}
                          color={COLORS.primary}
                        />
                      }
                      rightIcon={
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={
                            newPasswordVisible
                              ? 'Ẩn mật khẩu mới'
                              : 'Hiện mật khẩu mới'
                          }
                          onPress={() =>
                            setNewPasswordVisible((visible) => !visible)
                          }
                          hitSlop={8}
                        >
                          <MaterialCommunityIcons
                            name={
                              newPasswordVisible
                                ? 'eye-off-outline'
                                : 'eye-outline'
                            }
                            size={20}
                            color="#5D7063"
                          />
                        </Pressable>
                      }
                    />

                    <Text style={styles.label}>Nhập lại mật khẩu mới</Text>
                    <Input
                      placeholder="Nhập lại mật khẩu mới"
                      value={confirmPassword}
                      onChangeText={setConfirmPassword}
                      editable={!isConfirming}
                      secureTextEntry={!confirmPasswordVisible}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="new-password"
                      textContentType="newPassword"
                      maxLength={128}
                      leftIcon={
                        <MaterialCommunityIcons
                          name="lock-check-outline"
                          size={20}
                          color={COLORS.primary}
                        />
                      }
                      rightIcon={
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={
                            confirmPasswordVisible
                              ? 'Ẩn mật khẩu xác nhận'
                              : 'Hiện mật khẩu xác nhận'
                          }
                          onPress={() =>
                            setConfirmPasswordVisible((visible) => !visible)
                          }
                          hitSlop={8}
                        >
                          <MaterialCommunityIcons
                            name={
                              confirmPasswordVisible
                                ? 'eye-off-outline'
                                : 'eye-outline'
                            }
                            size={20}
                            color="#5D7063"
                          />
                        </Pressable>
                      }
                    />

                    <Button
                      title="XÁC NHẬN & CẬP NHẬT MẬT KHẨU"
                      onPress={() => void confirmReset()}
                      loading={isConfirming}
                      disabled={
                        isConfirming ||
                        code.length !== 6 ||
                        newPassword.length < 8 ||
                        !confirmPassword
                      }
                      style={styles.primaryButton}
                    />
                  </>
                )}
              </>
            )}
          </View>
          </AnimatedEntrance>
        </ScrollView>
      </KeyboardAvoidingView>

      <CampusFooter />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, zIndex: 2, elevation: 2 },
  background: { flex: 1, backgroundColor: '#F6FAF7' },
  content: { flexGrow: 1, paddingHorizontal: 22, paddingTop: 56, paddingBottom: 170 },
  header: { alignItems: 'center', marginBottom: 24 },
  university: {
    color: COLORS.primaryDark,
    fontSize: 19,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: 0.3,
  },
  subtitle: {
    color: COLORS.primary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.3,
    marginTop: 7,
    textAlign: 'center',
  },
  headerRule: {
    width: 210,
    height: 2,
    backgroundColor: COLORS.primary,
    opacity: 0.25,
    marginTop: 12,
    borderRadius: 2,
  },
  card: {
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: 24,
    padding: 22,
    shadowColor: '#16452D',
    shadowOpacity: 0.13,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 5,
  },
  backLink: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 16 },
  backLinkText: { color: COLORS.primaryDark, fontSize: 13, fontWeight: '700' },
  cardTitle: {
    color: COLORS.primaryDark,
    fontSize: 25,
    fontWeight: '800',
    textAlign: 'center',
  },
  cardSubtitle: {
    color: '#5D7063',
    fontSize: 13,
    lineHeight: 19,
    marginTop: 5,
    marginBottom: 18,
    textAlign: 'center',
  },
  label: {
    color: '#18382A',
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 7,
    marginTop: 14,
  },
  primaryButton: {
    backgroundColor: COLORS.primaryDark,
    borderRadius: 30,
    marginTop: 22,
    minHeight: 54,
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    borderRadius: 12,
    backgroundColor: COLORS.primaryLight,
    padding: 12,
  },
  infoText: { color: COLORS.primaryDark, flex: 1, fontSize: 12, lineHeight: 18 },
  changeEmail: { alignSelf: 'flex-end', marginTop: 9, paddingVertical: 3 },
  resendButton: { alignSelf: 'flex-end', marginTop: 8, paddingVertical: 3 },
  linkText: { color: COLORS.primaryDark, fontSize: 12, fontWeight: '700' },
  disabledLink: { color: '#7C8D81' },
  successBox: {
    alignItems: 'center',
    backgroundColor: COLORS.primaryLight,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 10,
    padding: 14,
  },
  successText: { color: COLORS.primaryDark, flex: 1, fontSize: 13, lineHeight: 19 },
});
