import { useEffect } from 'react';
import {
  Platform,
  StatusBar as NativeStatusBar,
  StyleSheet,
  View,
  useColorScheme,
} from 'react-native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { AuthProvider } from '../context/auth-context';
import { ToastProvider } from '../components/ui/app-toast';
import { NotificationBadgeProvider } from '../context/notification-badge-context';
import {
  useFonts,
  BeVietnamPro_400Regular,
  BeVietnamPro_500Medium,
  BeVietnamPro_600SemiBold,
  BeVietnamPro_700Bold,
} from '@expo-google-fonts/be-vietnam-pro';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const [fontsLoaded] = useFonts({
    'Be Vietnam Pro': BeVietnamPro_400Regular,
    'Be Vietnam Pro Medium': BeVietnamPro_500Medium,
    'Be Vietnam Pro SemiBold': BeVietnamPro_600SemiBold,
    'Be Vietnam Pro Bold': BeVietnamPro_700Bold,
  });

  useEffect(() => {
    if (!fontsLoaded) return;
    NativeStatusBar.setHidden(true, 'none');
    void SplashScreen.hideAsync();
  }, [fontsLoaded]);

  if (!fontsLoaded) return null;

  const appContent = (
    <AuthProvider>
      <ToastProvider>
        <NotificationBadgeProvider>
          <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
            <NativeStatusBar hidden={true} />
            <Stack screenOptions={{ headerShown: false, statusBarHidden: true }}>
              <Stack.Screen name="index" />
              <Stack.Screen name="login" />
              <Stack.Screen name="forgot-password" />
              <Stack.Screen name="change-password" />
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="attendance/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="attendance-location/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="profile/details" options={{ headerShown: false }} />
              <Stack.Screen name="notifications" options={{ headerShown: false }} />
            </Stack>
          </ThemeProvider>
        </NotificationBadgeProvider>
      </ToastProvider>
    </AuthProvider>
  );

  // Giữ đúng tỷ lệ màn hình điện thoại (maxWidth 480px) khi mở bản Expo Web trên máy tính.
  if (Platform.OS === 'web') {
    return (
      <View style={styles.webOuter}>
        <View style={styles.webInner}>{appContent}</View>
      </View>
    );
  }

  return appContent;
}

const styles = StyleSheet.create({
  webOuter: {
    flex: 1,
    backgroundColor: '#EDF4EF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  webInner: {
    flex: 1,
    width: '100%',
    maxWidth: 480,
    backgroundColor: '#FFFFFF',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#DDE9E0',
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 4,
    overflow: 'hidden',
  },
});
