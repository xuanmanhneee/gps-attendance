import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { MyDevice } from '@gps-attendance/shared';

import { colors } from '../../theme';
import { useAuth } from '../context/auth-context';
import { getMyDevices } from '../services/device-proof';
import { Button } from './ui/button';

const status = {
  TRUSTED: {
    label: 'Đã tin tưởng',
    color: colors.successLight,
    hint: 'Bạn có thể điểm danh trên máy này. Vị trí và các điều kiện của phiên vẫn được kiểm tra.',
  },
  UNVERIFIED: {
    label: 'Chưa tin tưởng',
    color: colors.warningLight,
    hint: 'Hãy điểm danh như bình thường. Người tổ chức có thể duyệt lượt điểm danh và tin tưởng máy này cho các lần sau.',
  },
  BLOCKED: {
    label: 'Đã chặn',
    color: colors.dangerLight,
    hint: 'Không thể điểm danh bằng máy này. Hãy liên hệ người tổ chức để kiểm tra.',
  },
};

export function DeviceTrustCard() {
  const { registration, retryRegistration } = useAuth();
  const device = registration?.device;
  const [devices, setDevices] = useState<MyDevice[] | null>();
  const [expanded, setExpanded] = useState(false);
  const [revision, setRevision] = useState(0);

  const focused = useIsFocused();
  useEffect(() => {
    setDevices(undefined);
    if (!focused || !device) return;
    let active = true;
    void getMyDevices().then(
      (rows) => {
        if (active) setDevices(rows);
      },
      () => {
        if (active) setDevices(null);
      },
    );
    return () => {
      active = false;
    };
  }, [device, focused, revision]);

  const current =
    device &&
    devices?.find(
      (row) =>
        row.deviceId === device.deviceId &&
        (row.fingerprint === device.fingerprint ||
          (row.id === device.id && row.trustStatus === 'BLOCKED')),
    );
  const others = devices?.filter((row) => row.id !== current?.id) ?? [];
  const info = current && status[current.trustStatus];
  const busy = !registration || (!!device && devices === undefined);
  const retry = !!registration?.error || (!!devices && !current);

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Ionicons
          name="shield-checkmark-outline"
          size={22}
          color={colors.primaryDark}
        />
        <Text style={styles.title}>Thiết bị này</Text>
        {busy ? (
          <ActivityIndicator color={colors.primaryDark} />
        ) : (
          !retry && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Làm mới trạng thái thiết bị"
              hitSlop={10}
              onPress={() => setRevision((n) => n + 1)}
            >
              <Ionicons name="refresh" color={colors.primaryDark} size={22} />
            </Pressable>
          )
        )}
      </View>
      {device && (
        <Text style={styles.model}>
          {device.model} · {device.platform === 'ios' ? 'iOS' : 'Android'}
        </Text>
      )}
      {info && (
        <Text style={[styles.badge, { backgroundColor: info.color }]}>
          {info.label}
        </Text>
      )}
      <Text accessibilityLiveRegion="polite" style={styles.hint}>
        {busy
          ? 'Đang kiểm tra thiết bị…'
          : (registration?.error ??
            info?.hint ??
            (devices === null
              ? 'Không tải được trạng thái thiết bị. Hãy làm mới để thử lại.'
              : 'Liên kết với máy này đã bị xóa. Đăng ký lại để người tổ chức có thể duyệt máy.'))}
      </Text>
      {!busy && retry && (
        <Button
          title={registration?.error ? 'Thử lại' : 'Đăng ký lại'}
          onPress={retryRegistration}
          size="medium"
        />
      )}
      {device && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={() => setExpanded((v) => !v)}
            style={styles.disclosure}
          >
            <Text style={styles.details}>
              {expanded ? 'Ẩn chi tiết' : 'Xem mã thiết bị và các máy liên kết'}
            </Text>
            <Ionicons
              name={expanded ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={colors.text}
            />
          </Pressable>
          {expanded && (
            <>
              <Text selectable style={styles.code}>
                ID · {device.deviceId}
              </Text>
              <Text selectable style={styles.code}>
                SHA-256 · {device.fingerprint}
              </Text>
              {others.length > 0 && (
                <Text style={styles.title}>
                  Thiết bị khác ({others.length})
                </Text>
              )}
              {others.map((row) => (
                <View key={row.id} style={styles.other}>
                  <Text style={styles.model}>
                    {row.model || row.platform} ·{' '}
                    {status[row.trustStatus].label}
                  </Text>
                  <Text selectable style={styles.code}>
                    ID · {row.deviceId}
                  </Text>
                  <Text selectable style={styles.code}>
                    {row.fingerprint
                      ? 'SHA-256 · ' + row.fingerprint
                      : 'Chưa đăng ký khóa'}
                  </Text>
                </View>
              ))}
            </>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 10,
    borderRadius: 18,
    backgroundColor: colors.surface,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: {
    flexShrink: 1,
    marginRight: 'auto',
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  model: { fontSize: 14, fontWeight: '500', color: colors.text },
  hint: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  badge: {
    alignSelf: 'flex-start',
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  disclosure: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: 12,
    minHeight: 44,
  },
  details: { flex: 1, color: colors.text, fontWeight: '600', fontSize: 13 },
  code: { fontSize: 12, lineHeight: 18, color: colors.textSecondary },
  other: {
    gap: 4,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: 10,
  },
});
