import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type TextInput as NativeTextInput,
} from 'react-native';
import { Text } from '@/components/ui/app-text';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as AuthSession from 'expo-auth-session';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';

import { useAuth } from '../context/auth-context';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { useToast } from '../components/ui/app-toast';
import { CampusFooter } from '../components/campus-footer';
import { COLORS, COLORS_LIGHT } from '../constants/theme';
import {
  clearRememberedCredentials,
  getRememberedCredentials,
  saveRememberedCredentials,
} from '../services/token-storage';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

const logoSource = require('../../assets/images/dlu-system-logo.png');
const lecturerWebUrl =
  process.env.EXPO_PUBLIC_LECTURER_WEB_URL?.trim() ||
  'http://localhost:5173/dashboard';

WebBrowser.maybeCompleteAuthSession();

interface GoogleLoginButtonProps {
  disabled: boolean;
  onLogin: (idToken: string) => Promise<void>;
  onError: (title: string, message: string) => void;
}

function GoogleLoginButton({ disabled, onLogin, onError }: GoogleLoginButtonProps) {
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  const androidClientId = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID?.trim();
  const androidClientIdPrefix = androidClientId?.match(
    /^(.+)\.apps\.googleusercontent\.com$/,
  )?.[1];
  const redirectUri = Platform.OS === 'android' && androidClientIdPrefix
    ? AuthSession.makeRedirectUri({
        native: `com.googleusercontent.apps.${androidClientIdPrefix}:/oauthredirect`,
      })
    : undefined;
  const [googleRequest, , promptGoogleAsync] = Google.useIdTokenAuthRequest({
    webClientId,
    androidClientId,
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
    redirectUri,
    shouldAutoExchangeCode: false,
  });

  const handlePress = async () => {
    if (!googleRequest) {
      console.warn('[GoogleAuth] Login pressed before the auth request was ready.');
      onError('Chưa sẵn sàng', 'Vui lòng đợi một chút rồi thử lại.');
      return;
    }

    let stage = 'Google authorization';
    try {
      console.info('[GoogleAuth] Starting authorization:', {
        clientId: googleRequest.clientId,
        redirectUri: googleRequest.redirectUri,
        responseType: googleRequest.responseType,
      });
      const result = await promptGoogleAsync();
      if (result.type === 'error') {
        const code = result.params.error ?? 'unknown_error';
        const description =
          result.error?.description ??
          result.params.error_description ??
          'Google không cung cấp thêm chi tiết.';
        console.error('[GoogleAuth] Authorization rejected:', {
          code,
          description,
        });
        onError(
          'Google từ chối đăng nhập',
          `${code}: ${description}`,
        );
        return;
      }

      if (result.type !== 'success') {
        console.info(`[GoogleAuth] Authorization ended with "${result.type}".`);
        return;
      }

      let idToken: string | undefined = result.params.id_token;
      if (Platform.OS !== 'web') {
        stage = 'Authorization code exchange';
        const code = result.params.code;
        if (!code) {
          throw new Error('Google không trả về authorization code.');
        }
        if (!googleRequest.codeVerifier) {
          throw new Error('Thiếu PKCE code verifier cho yêu cầu đăng nhập.');
        }

        console.info('[GoogleAuth] Authorization succeeded; exchanging code.');
        const tokenResponse = await AuthSession.exchangeCodeAsync(
          {
            clientId: googleRequest.clientId,
            code,
            redirectUri: googleRequest.redirectUri,
            extraParams: {
              code_verifier: googleRequest.codeVerifier,
            },
          },
          Google.discovery,
        );
        idToken = tokenResponse.idToken;
      }

      if (!idToken) {
        throw new Error('Google không trả về ID token.');
      }

      stage = 'Attendance server login';
      await onLogin(idToken);
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : 'Không thể đăng nhập bằng Google.';
      console.error(`[GoogleAuth] ${stage} failed:`, message);
      onError('Đăng nhập thất bại', message);
    }
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || !googleRequest }}
      style={[
        styles.googleButton,
        (disabled || !googleRequest) && styles.googleButtonDisabled,
      ]}
      disabled={disabled || !googleRequest}
      onPress={handlePress}
    >
      <MaterialCommunityIcons
        name="google"
        size={20}
        color={COLORS.primaryDark}
      />
      <Text style={styles.googleButtonText}>ĐĂNG NHẬP BẰNG GOOGLE</Text>
    </Pressable>
  );
}

export default function LoginScreen() {
  const router = useRouter();
  const { login, googleLogin, isLoading } = useAuth();
  const { showToast } = useToast();
  const passwordInputRef = useRef<NativeTextInput | null>(null);
  const submittingRef = useRef(false);
  const buttonScale = useRef(new Animated.Value(1)).current;
  const cardShakeX = useRef(new Animated.Value(0)).current;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isLecturer, setIsLecturer] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{
    type: 'success' | 'error';
    title: string;
    message: string;
  } | null>(null);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [scrollbarHeight, setScrollbarHeight] = useState(0);
  const googleClientConfigured = Platform.select({
    web: Boolean(process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID),
    ios: Boolean(process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID),
    android: Boolean(process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID),
    default: false,
  }) ?? false;

  useEffect(() => {
    let mounted = true;
    void getRememberedCredentials().then((saved) => {
      if (!mounted || !saved.rememberLogin) return;
      setRememberMe(true);
      if (saved.username) setUsername(saved.username);
      setIsLecturer(saved.isLecturer);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const triggerButtonPressEffect = () => {
    Animated.sequence([
      Animated.spring(buttonScale, {
        toValue: 0.96,
        speed: 35,
        bounciness: 4,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.spring(buttonScale, {
        toValue: 1,
        speed: 25,
        bounciness: 6,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start();
  };

  const triggerErrorShake = () => {
    cardShakeX.setValue(0);
    Animated.sequence([
      Animated.timing(cardShakeX, { toValue: -8, duration: 55, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(cardShakeX, { toValue: 8, duration: 55, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(cardShakeX, { toValue: -5, duration: 50, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(cardShakeX, { toValue: 5, duration: 50, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(cardShakeX, { toValue: 0, duration: 45, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
  };

  const reportError = (title: string, message: string) => {
    setStatusFeedback({ type: 'error', title, message });
    triggerErrorShake();
    showToast({ type: 'error', title, message });
  };

  const handleToggleRememberMe = () => {
    setRememberMe((prev) => {
      const next = !prev;
      if (!next) {
        void clearRememberedCredentials();
      }
      return next;
    });
  };

  const handleGoogleLogin = async (idToken: string) => {
    setStatusFeedback(null);
    await googleLogin(idToken, isLecturer, rememberMe);
    await saveRememberedCredentials({
      rememberLogin: rememberMe,
      username: username.trim(),
      isLecturer,
    });
    showToast({
      type: 'success',
      title: 'Đăng nhập thành công',
      message: rememberMe
        ? 'Đã đăng nhập bằng Google và ghi nhớ phiên đăng nhập.'
        : 'Đã đăng nhập bằng Google.',
    });
    router.replace('/(tabs)');
  };

  const handleLogin = async () => {
    if (isLoading || submittingRef.current) return;
    triggerButtonPressEffect();

    const trimmedUsername = username.trim();
    if (!trimmedUsername || !password) {
      reportError('Thiếu thông tin', 'Vui lòng nhập MSSV/email và mật khẩu.');
      return;
    }

    Keyboard.dismiss();
    submittingRef.current = true;
    setStatusFeedback(null);

    try {
      const mustChangePassword = await login(
        trimmedUsername,
        password,
        isLecturer,
        rememberMe,
      );
      await saveRememberedCredentials({
        rememberLogin: rememberMe,
        username: trimmedUsername,
        isLecturer,
      });

      const successMessage = mustChangePassword
        ? 'Vui lòng đổi mật khẩu ở bước tiếp theo.'
        : rememberMe
          ? 'Chào mừng quay lại! Hệ thống đã ghi nhớ đăng nhập.'
          : 'Chào mừng quay lại!';
      setStatusFeedback({
        type: 'success',
        title: 'Đăng nhập thành công',
        message: successMessage,
      });
      showToast({
        type: 'success',
        title: 'Đăng nhập thành công',
        message: successMessage,
      });

      router.replace(mustChangePassword ? '/change-password' : '/(tabs)');
      if (isLecturer && Platform.OS !== 'web') {
        try {
          await Linking.openURL(lecturerWebUrl);
        } catch (error) {
          const message = error instanceof Error
            ? error.message
            : 'Không thể mở trang web.';
          showToast({
            type: 'warning',
            title: 'Đã đăng nhập thành công',
            message: `Không mở được dashboard tại ${lecturerWebUrl}. ${message}`,
          });
        }
      }
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : 'Thông tin đăng nhập không hợp lệ.';
      reportError('Đăng nhập thất bại', message);
    } finally {
      submittingRef.current = false;
    }
  };

  return (
    <View style={styles.background}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.flex, styles.contentLayer]}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onLayout={(event) => setViewportHeight(event.nativeEvent.layout.height)}
          onContentSizeChange={(_, height) => setContentHeight(height)}
          onScroll={(event) => setScrollOffset(event.nativeEvent.contentOffset.y)}
          scrollEventThrottle={16}
        >
          <View style={styles.header}>
            <Image source={logoSource} style={styles.logo} />
            <Text style={styles.university}>TRƯỜNG ĐẠI HỌC ĐÀ LẠT</Text>
            <Text style={styles.subtitle}>HỆ THỐNG ĐIỂM DANH THÔNG MINH</Text>
            <View style={styles.headerRule} />
          </View>

          <Animated.View style={[styles.card, { transform: [{ translateX: cardShakeX }] }]}>
            <Text style={styles.cardTitle}>Đăng nhập</Text>
            <Text style={styles.cardSubtitle}>Vui lòng đăng nhập để tiếp tục</Text>
            <View style={styles.cardSliderTrack}>
              <View style={styles.cardSliderThumb} />
            </View>

            {statusFeedback && (
              <View
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                style={[
                  styles.statusBanner,
                  statusFeedback.type === 'success'
                    ? styles.statusBannerSuccess
                    : styles.statusBannerError,
                ]}
              >
                <MaterialCommunityIcons
                  name={statusFeedback.type === 'success' ? 'check-circle' : 'alert-circle'}
                  size={20}
                  color={statusFeedback.type === 'success' ? COLORS_LIGHT.success : COLORS_LIGHT.error}
                />
                <View style={styles.statusBannerTextWrap}>
                  <Text style={styles.statusBannerTitle}>{statusFeedback.title}</Text>
                  <Text style={styles.statusBannerMessage}>{statusFeedback.message}</Text>
                </View>
              </View>
            )}

            <Text style={styles.label}>Tài khoản (MSSV / Email)</Text>
            <Input
              placeholder="Nhập MSSV hoặc email"
              value={username}
              onChangeText={(text) => {
                setUsername(text);
                if (statusFeedback) setStatusFeedback(null);
              }}
              editable={!isLoading}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => passwordInputRef.current?.focus()}
              leftIcon={<MaterialCommunityIcons name="account-outline" size={20} color={COLORS.primary} />}
            />

            <Text style={styles.label}>Mật khẩu</Text>
            <Input
              ref={passwordInputRef}
              placeholder="Nhập mật khẩu"
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                if (statusFeedback) setStatusFeedback(null);
              }}
              editable={!isLoading}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={() => void handleLogin()}
              leftIcon={<MaterialCommunityIcons name="lock-outline" size={20} color={COLORS.primary} />}
              rightIcon={
                <Pressable onPress={() => setShowPassword((visible) => !visible)} hitSlop={8}>
                  <MaterialCommunityIcons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color="#5D7063" />
                </Pressable>
              }
            />

            <View style={styles.optionsGroup}>
              <Pressable style={styles.optionRow} onPress={() => setIsLecturer((checked) => !checked)}>
                <MaterialCommunityIcons style={styles.optionIcon} name={isLecturer ? 'checkbox-marked' : 'checkbox-blank-outline'} size={21} color={COLORS.primary} />
                <Text style={styles.checkText}>Đăng nhập với quyền Giảng viên</Text>
              </Pressable>

              {isLecturer && (
                <View style={styles.infoBox}>
                  <MaterialCommunityIcons style={styles.optionIcon} name="school-outline" size={24} color={COLORS.primaryDark} />
                  <Text style={styles.infoText}>Quyền Giảng viên cho phép quản lý lớp học và theo dõi dữ liệu điểm danh.</Text>
                </View>
              )}

              <View style={styles.utilityRow}>
                <Pressable style={[styles.optionRow, styles.rememberRow]} onPress={handleToggleRememberMe}>
                  <MaterialCommunityIcons style={styles.optionIcon} name={rememberMe ? 'checkbox-marked' : 'checkbox-blank-outline'} size={20} color={COLORS.primary} />
                  <Text style={styles.checkText}>Ghi nhớ đăng nhập</Text>
                </Pressable>
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/forgot-password')}
              style={styles.forgotPasswordButton}
            >
              <Text style={styles.forgotPasswordText}>Quên mật khẩu?</Text>
            </Pressable>

            <Animated.View style={{ transform: [{ scale: buttonScale }] }}>
              <Button
                title="ĐĂNG NHẬP"
                onPress={() => void handleLogin()}
                loading={isLoading}
                disabled={isLoading || !username.trim() || !password}
                style={styles.loginButton}
                icon={<MaterialCommunityIcons name="login-variant" size={19} color="#FFFFFF" />}
              />
            </Animated.View>
            <View style={styles.googleDivider}>
              <View style={styles.googleDividerLine} />
              <Text style={styles.googleDividerText}>HOẶC</Text>
              <View style={styles.googleDividerLine} />
            </View>
            {googleClientConfigured ? (
              <GoogleLoginButton
                disabled={isLoading}
                onLogin={handleGoogleLogin}
                onError={reportError}
              />
            ) : (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: true }}
                  style={[styles.googleButton, styles.googleButtonDisabled]}
                  disabled
                >
                  <MaterialCommunityIcons
                    name="google"
                    size={20}
                    color={COLORS.primaryDark}
                  />
                  <Text style={styles.googleButtonText}>ĐĂNG NHẬP BẰNG GOOGLE</Text>
                </Pressable>
                <Text style={styles.googleUnavailable}>
                  {Platform.OS === 'web'
                    ? 'Google login chưa được cấu hình cho web.'
                    : 'Bản Android/iOS cần OAuth Client ID riêng; Web Client ID chỉ dùng cho Expo Web.'}
                </Text>
              </>
            )}
          </Animated.View>
        </ScrollView>

        {contentHeight > viewportHeight && (
          <View
            pointerEvents="none"
            style={styles.scrollbar}
            onLayout={(event) => setScrollbarHeight(event.nativeEvent.layout.height)}
          >
            <View style={styles.scrollbarTrack}>
              <View
                style={[
                  styles.scrollbarThumb,
                  {
                    height: Math.max(34, (scrollbarHeight * viewportHeight) / contentHeight),
                    top: Math.min(
                      scrollbarHeight - Math.max(34, (scrollbarHeight * viewportHeight) / contentHeight),
                      (scrollOffset / (contentHeight - viewportHeight)) * scrollbarHeight,
                    ),
                  },
                ]}
              />
            </View>
          </View>
        )}
      </KeyboardAvoidingView>

      <CampusFooter />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  background: { flex: 1, backgroundColor: '#F6FAF7' },
  contentLayer: { zIndex: 2, elevation: 2 },
  content: { flexGrow: 1, paddingHorizontal: 22, paddingTop: 42, paddingBottom: 155 },
  scrollbar: { position: 'absolute', right: 5, top: 42, bottom: 112, width: 5 },
  scrollbarTrack: { flex: 1, width: 4, alignSelf: 'center', backgroundColor: 'rgba(0,77,37,0.12)', borderRadius: 4 },
  scrollbarThumb: { position: 'absolute', left: 0, width: 4, backgroundColor: 'rgba(0,104,55,0.7)', borderRadius: 4 },
  header: { alignItems: 'center', marginBottom: 24 },
  logo: { width: 88, height: 88, borderRadius: 44, marginBottom: 12 },
  university: { color: COLORS.primaryDark, fontSize: 19, fontWeight: '800', textAlign: 'center', letterSpacing: 0.3 },
  subtitle: { color: COLORS.primary, fontSize: 11, fontWeight: '700', letterSpacing: 1.3, marginTop: 7, textAlign: 'center' },
  headerRule: { width: 210, height: 2, backgroundColor: COLORS.primary, opacity: 0.25, marginTop: 12, borderRadius: 2 },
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
  cardTitle: { color: COLORS.primaryDark, fontSize: 25, fontWeight: '800', textAlign: 'center' },
  cardSubtitle: { color: '#5D7063', fontSize: 13, marginTop: 5, marginBottom: 22, textAlign: 'center' },
  cardSliderTrack: { alignSelf: 'center', width: 116, height: 3, borderRadius: 3, backgroundColor: '#D8EBDD', marginTop: -10, marginBottom: 9, overflow: 'hidden' },
  cardSliderThumb: { alignSelf: 'center', width: 48, height: 3, borderRadius: 3, backgroundColor: COLORS.primary },
  label: { color: '#18382A', fontSize: 13, fontWeight: '700', marginBottom: 7, marginTop: 12 },
  optionsGroup: { width: '100%', alignItems: 'flex-start', gap: 12, marginTop: 18 },
  optionRow: { width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 7 },
  optionIcon: { flexShrink: 0 },
  rememberRow: { width: 'auto' },
  utilityRow: { width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 20 },
  checkText: { color: '#405B49', fontSize: 12, flexShrink: 1, minWidth: 0 },
  forgotPasswordButton: { alignSelf: 'flex-end', marginTop: 12, paddingVertical: 4 },
  forgotPasswordText: { color: COLORS.primaryDark, fontSize: 13, fontWeight: '700' },
  infoBox: { flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: COLORS.primaryLight, borderRadius: 12, padding: 12, marginTop: 12 },
  infoText: { color: COLORS.primaryDark, fontSize: 12, lineHeight: 18, flex: 1, minWidth: 0 },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  statusBannerSuccess: {
    backgroundColor: COLORS_LIGHT.primaryLight,
    borderColor: '#B8DEC6',
  },
  statusBannerError: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  statusBannerTextWrap: { flex: 1, gap: 2 },
  statusBannerTitle: { color: COLORS_LIGHT.text.primary, fontSize: 13, fontWeight: '700' },
  statusBannerMessage: { color: COLORS_LIGHT.text.secondary, fontSize: 12, lineHeight: 17 },
  loginButton: { backgroundColor: COLORS.primaryDark, borderRadius: 30, marginTop: 24, minHeight: 55, flexDirection: 'row', gap: 9 },
  googleDivider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 20 },
  googleDividerLine: { flex: 1, height: 1, backgroundColor: '#DDE7E0' },
  googleDividerText: { color: '#5D7063', fontSize: 11, fontWeight: '700' },
  googleButton: {
    minHeight: 50,
    marginTop: 14,
    paddingHorizontal: 16,
    borderRadius: 25,
    borderWidth: 1,
    borderColor: '#C8D7CC',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  googleButtonDisabled: { opacity: 0.55 },
  googleButtonText: { color: COLORS.primaryDark, fontSize: 13, fontWeight: '700' },
  googleUnavailable: { color: '#5D7063', fontSize: 11, marginTop: 8, textAlign: 'center' },
});
