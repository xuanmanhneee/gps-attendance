import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text } from '@/components/ui/app-text';
import { COLORS_LIGHT } from '@/constants/theme';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export type ToastType = 'success' | 'error' | 'warning';

export interface ToastOptions {
  type: ToastType;
  title: string;
  message?: string;
  durationMs?: number;
}

interface ToastContextValue {
  showToast: (options: ToastOptions) => void;
  hideToast: () => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

const TOAST_VISUALS: Record<
  ToastType,
  {
    icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
    accent: string;
    background: string;
    border: string;
  }
> = {
  success: {
    icon: 'check-circle',
    accent: COLORS_LIGHT.success,
    background: COLORS_LIGHT.primaryLight,
    border: '#B8DEC6',
  },
  error: {
    icon: 'alert-circle',
    accent: COLORS_LIGHT.error,
    background: '#FEF2F2',
    border: '#FECACA',
  },
  warning: {
    icon: 'alert',
    accent: COLORS_LIGHT.warning,
    background: '#FFFBEB',
    border: '#FDE68A',
  },
};

/**
 * Hiển thị thông báo nổi toàn cục (giữ nguyên khi chuyển màn hình),
 * hoạt động đồng nhất trên Android, iOS, Expo Go và Web.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastOptions | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const translateY = useRef(new Animated.Value(-110)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const hideToast = useCallback(() => {
    clearTimer();
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(translateY, {
        toValue: -90,
        duration: 200,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start(({ finished }) => {
      if (finished) {
        setToast(null);
      }
    });
  }, [opacity, translateY]);

  const showToast = useCallback(
    (options: ToastOptions) => {
      clearTimer();
      setToast(options);
      translateY.setValue(-90);
      opacity.setValue(0);

      Animated.parallel([
        Animated.spring(translateY, {
          toValue: 0,
          speed: 20,
          bounciness: 6,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 200,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();

      timerRef.current = setTimeout(() => {
        hideToast();
      }, options.durationMs ?? 3400);
    },
    [hideToast, opacity, translateY],
  );

  useEffect(() => clearTimer, []);

  const visual = toast ? TOAST_VISUALS[toast.type] : null;

  return (
    <ToastContext.Provider value={{ showToast, hideToast }}>
      <View style={styles.root}>
        {children}
        {toast && visual && (
          <View pointerEvents="box-none" style={styles.overlay}>
            <Animated.View
              style={[
                styles.toastWrap,
                {
                  opacity,
                  transform: [{ translateY }],
                },
              ]}
            >
              <Pressable
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                onPress={hideToast}
                style={[
                  styles.toast,
                  {
                    backgroundColor: visual.background,
                    borderColor: visual.border,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name={visual.icon}
                  size={22}
                  color={visual.accent}
                  style={styles.icon}
                />
                <View style={styles.textGroup}>
                  <Text style={[styles.title, { color: COLORS_LIGHT.text.primary }]}>
                    {toast.title}
                  </Text>
                  {Boolean(toast.message) && (
                    <Text style={[styles.message, { color: COLORS_LIGHT.text.secondary }]}>
                      {toast.message}
                    </Text>
                  )}
                </View>
                <MaterialCommunityIcons
                  name="close"
                  size={18}
                  color={COLORS_LIGHT.text.secondary}
                />
              </Pressable>
            </Animated.View>
          </View>
        )}
      </View>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  overlay: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 52 : 20,
    left: 16,
    right: 16,
    zIndex: 9999,
    elevation: 9999,
    alignItems: 'center',
  },
  toastWrap: {
    width: '100%',
    maxWidth: 460,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    shadowColor: '#103824',
    shadowOpacity: 0.16,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  icon: {
    flexShrink: 0,
  },
  textGroup: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  message: {
    fontSize: 12,
    lineHeight: 17,
  },
});
