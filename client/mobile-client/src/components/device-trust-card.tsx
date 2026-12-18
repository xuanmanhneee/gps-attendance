import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  TextInput,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { DeviceRequest, MyDevice } from '@gps-attendance/shared';

import { colors } from '../../theme';
import { useAuth } from '../context/auth-context';
import {
  getMyDevices,
  myRequests,
  requestDevice,
  cancelRequest,
} from '../services/device-proof';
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
    hint: 'Bạn vẫn có thể điểm danh bình thường. Sau 3 phiên hợp lệ, máy có thể được điểm danh nhanh nếu không có dấu hiệu rủi ro.',
  },
  BLOCKED: {
    label: 'Đã chặn',
    color: colors.dangerLight,
    hint: 'Không thể điểm danh bằng máy này. Hãy liên hệ người tổ chức để kiểm tra.',
  },
};

export function DeviceTrustCard() {
  const { user, registration, retryRegistration } = useAuth();
  const permissions = user?.permissions;
  const device = registration?.device;
  const [devices, setDevices] = useState<MyDevice[] | null>();
  const [expanded, setExpanded] = useState(false);
  const [revision, setRevision] = useState(0);

  const [requests, setRequests] = useState<DeviceRequest[]>([]);
  const [choice, setChoice] = useState<MyDevice | null | 'add'>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const focused = useIsFocused();
  useEffect(() => {
    setDevices(undefined);
    setRequests([]);
    setChoice(null);
    setReason('');
    if (!focused || !device) return;
    let active = true;
    void Promise.all([
      getMyDevices(),
      permissions?.includes('device.request.read') ? myRequests() : [],
    ]).then(
      ([rows, history]) => {
        if (active) {
          setDevices(rows);
          setRequests(history);
        }
      },
      () => {
        if (active) setDevices(null);
      },
    );
    return () => {
      active = false;
    };
  }, [device, focused, revision, permissions]);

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
  const pending = requests.filter((r) => r.status === 'PENDING');
  const inUse = (id: number) =>
    pending.some((r) => r.target.id === id || r.previous?.id === id);
  const latest = requests.find(
    (r) => r.target.fingerprint === device?.fingerprint,
  );
  const guest = !!(device && devices && !current && device.id === null);
  const canSwap =
    guest && !device?.ownedByOther && device?.trustStatus !== 'BLOCKED';
  async function save(cancelId?: number) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      if (cancelId) await cancelRequest(cancelId);
      else if (choice)
        await requestDevice(
          reason.trim(),
          choice === 'add' ? undefined : choice.id,
        );
      setRevision((n) => n + 1);
    } catch {
      setError(
        'Không thể cập nhật yêu cầu. Hãy làm mới để kiểm tra trạng thái.',
      );
    } finally {
      setSaving(false);
    }
  }
  const retry = !!registration?.error || (!!devices && !current && !guest);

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
            (guest
              ? device?.trustStatus === 'BLOCKED'
                ? 'Máy đã bị chặn.'
                : 'Bạn có thể điểm danh thường trên máy mượn. Máy không được liên kết với tài khoản này và không có điểm danh nhanh.'
              : undefined) ??
            (devices === null
              ? 'Không tải được trạng thái thiết bị. Hãy làm mới để thử lại.'
              : 'Liên kết với máy này đã bị xóa. Đăng ký lại để liên kết máy.'))}
      </Text>
      {((current && current.trustStatus !== 'BLOCKED') || canSwap) && (
        <>
          <Text style={styles.hint}>
            {current?.fastCheckInSuspended
              ? 'Tạm dừng điểm danh nhanh trong 14 ngày kể từ lần thử trùng máy. Bạn vẫn có thể điểm danh thường.'
              : current &&
                (current.approved
                  ? 'Máy đã đủ lịch sử. Điểm danh nhanh còn phụ thuộc điểm rủi ro và lượt điểm danh trùng máy trong 14 ngày qua.'
                  : 'Tiến độ điểm danh hợp lệ · ' +
                    current.successCount +
                    '/3 phiên')}
          </Text>
          {latest && latest.status !== 'PENDING' && (
            <Text style={styles.hint}>
              {
                {
                  APPROVED: 'Đã duyệt',
                  REJECTED: 'Đã từ chối',
                  CANCELLED: 'Đã hủy',
                }[latest.status]
              }
              {latest.decisionNote ? ' · ' + latest.decisionNote : ''}
            </Text>
          )}
          {permissions?.includes('device.request.create') &&
            (!current || !inUse(current.id)) &&
            !choice && (
              <>
                {current && !current.approved && (
                  <Button
                    size="medium"
                    title="Đăng ký thiết bị tin cậy"
                    onPress={() => setChoice('add')}
                  />
                )}
                {canSwap &&
                  others
                    .filter(
                      (row) => row.trustStatus !== 'BLOCKED' && !inUse(row.id),
                    )
                    .map((row) => (
                      <Button
                        key={row.id}
                        size="medium"
                        variant="outline"
                        title={
                          'Xin đổi từ ' +
                          (row.model || row.platform) +
                          ' · #' +
                          row.id
                        }
                        onPress={() => setChoice(row)}
                      />
                    ))}
              </>
            )}
          {choice && (
            <>
              <Text style={styles.model}>
                {choice === 'add'
                  ? 'Yêu cầu xác nhận máy đang liên kết với tài khoản này.'
                  : 'Sau khi duyệt, máy này sẽ thay ' +
                    (choice.model || choice.platform) +
                    ' #' +
                    choice.id +
                    '. Máy cũ vẫn hoạt động trong lúc chờ.'}
              </Text>
              <TextInput
                accessibilityLabel="Lý do gửi yêu cầu"
                multiline
                maxLength={500}
                editable={!saving}
                placeholder="Nhập lý do"
                placeholderTextColor={colors.textSecondary}
                value={reason}
                onChangeText={setReason}
                style={styles.input}
              />
              <Button
                title="Gửi yêu cầu"
                size="medium"
                loading={saving}
                disabled={!reason.trim()}
                onPress={() => void save()}
              />
              <Button
                title="Quay lại"
                variant="outline"
                size="small"
                disabled={saving}
                onPress={() => {
                  setChoice(null);
                  setReason('');
                }}
              />
            </>
          )}
        </>
      )}
      {pending.map((row) => (
        <View key={row.id} style={styles.other}>
          <Text style={styles.model}>
            Đang chờ duyệt ·{' '}
            {row.previous
              ? 'Đổi máy #' + row.previous.id + ' sang '
              : 'Đăng ký '}
            {row.target.model} #{row.target.id}
          </Text>
          <Text style={styles.hint}>{row.reason}</Text>
          {permissions?.includes('device.request.cancel') && (
            <Button
              title="Hủy yêu cầu"
              variant="outline"
              size="small"
              disabled={saving}
              onPress={() => void save(row.id)}
            />
          )}
        </View>
      ))}
      {!!error && (
        <Text accessibilityRole="alert" style={styles.hint}>
          {error}
        </Text>
      )}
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
  input: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    minHeight: 64,
    color: colors.text,
  },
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
