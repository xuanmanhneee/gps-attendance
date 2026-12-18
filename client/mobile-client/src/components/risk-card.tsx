import { useEffect, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { View, Text, TextInput, Alert, StyleSheet } from 'react-native';
import type { RiskKind, RiskPage, RiskStatus } from '@gps-attendance/shared';
import { colors } from '../../theme';
import { httpClient } from '../api/http';
import { useAuth } from '../context/auth-context';
import { Button } from './ui/button';

const names: Record<RiskKind, string> = {
  DEVICE_SHARED: 'Đăng nhập chung máy trong phiên',
  DUPLICATE_DEVICE: 'Máy đã điểm danh trong phiên',
  MOCK_LOCATION: 'Vị trí giả lập',
  DEVICE_INTEGRITY: 'Thiết bị không đạt kiểm tra Integrity',
  APP_SIGNATURE: 'Chứng chỉ ứng dụng không khớp',
  DEVICE_SIGNATURE: 'Chữ ký thiết bị không hợp lệ',
};
const statuses: Record<RiskStatus, string> = {
  OPEN: 'Chờ xem xét',
  CONFIRMED: 'Đã xác nhận',
  CLEARED: 'Đã gỡ',
  DISMISSED: 'Đã bác bỏ',
};
export function RiskCard() {
  const focused = useIsFocused();
  const { user, registration } = useAuth();
  const [data, setData] = useState<RiskPage | null>();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [edit, setEdit] = useState<number>();
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!focused) return;
    let live = true;
    setData(undefined);
    httpClient
      .get<RiskPage>('/v2/risk-flags?page=' + page)
      .then((d) => {
        if (live) setData(d);
      })
      .catch(() => {
        if (live) setData(null);
      });
    return () => {
      live = false;
    };
  }, [focused, page, revision, registration]);
  async function send(id: number) {
    if (saving || !note.trim()) return;
    setSaving(true);
    try {
      await httpClient.patch('/v2/risk-flags/' + id, {
        action: 'EXPLAIN',
        note: note.trim(),
      });
      setEdit(undefined);
      setNote('');
      setRevision((n) => n + 1);
      Alert.alert('Đã gửi giải trình cho quản trị viên');
    } catch {
      Alert.alert('Không gửi được giải trình', 'Vui lòng làm mới và thử lại.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Cảnh báo điểm danh</Text>
      {data === undefined ? (
        <Text style={styles.text}>Đang tải…</Text>
      ) : data === null ? (
        <Button
          size="small"
          variant="outline"
          title="Tải lại cảnh báo"
          onPress={() => setRevision((n) => n + 1)}
        />
      ) : !data.items.length ? (
        <Text style={styles.text}>Chưa có cảnh báo.</Text>
      ) : (
        <>
          <Text style={styles.text}>
            {data.items[0].score} điểm trong 30 ngày · Từ 40 điểm cần xét duyệt.
            Bạn có thể giải trình một lần cho mỗi cảnh báo còn hiệu lực.
          </Text>
          {data.items.map((item) => (
            <View key={item.id} style={styles.item}>
              <Text style={styles.title}>
                {names[item.kind]} · {item.active ? item.points : 0} điểm
              </Text>
              <Text style={styles.text}>
                {item.title} ·{' '}
                {new Date(item.createdAt).toLocaleDateString('vi-VN')}
              </Text>
              <Text style={styles.text}>
                {statuses[item.status]}
                {!item.active ? ' · Không tính điểm' : ''}
              </Text>
              {item.explanation ? (
                <Text style={styles.text}>
                  Giải trình của bạn: {item.explanation}
                </Text>
              ) : (
                user?.permissions.includes('risk.explain') &&
                item.active &&
                (edit === item.id ? (
                  <>
                    <TextInput
                      style={styles.input}
                      placeholder="Nội dung giải trình"
                      accessibilityLabel="Nội dung giải trình"
                      multiline
                      maxLength={500}
                      value={note}
                      onChangeText={setNote}
                    />
                    <Button
                      size="small"
                      title="Gửi cho quản trị viên"
                      disabled={!note.trim()}
                      loading={saving}
                      onPress={() => void send(item.id)}
                    />
                    <Button
                      size="small"
                      variant="outline"
                      title="Hủy"
                      onPress={() => setEdit(undefined)}
                    />
                  </>
                ) : (
                  <Button
                    size="small"
                    variant="outline"
                    title="Giải trình"
                    disabled={saving}
                    onPress={() => {
                      setEdit(item.id);
                      setNote('');
                    }}
                  />
                ))
              )}
            </View>
          ))}
          {page > 1 && (
            <Button
              title="Trang trước"
              size="small"
              variant="outline"
              onPress={() => setPage(page - 1)}
            />
          )}
          {data.hasMore && (
            <Button
              title="Trang sau"
              size="small"
              variant="outline"
              onPress={() => setPage(page + 1)}
            />
          )}
        </>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 16,
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  item: {
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: 12,
    gap: 8,
  },
  title: { color: colors.text, fontWeight: '600', fontSize: 16 },
  text: { color: colors.textSecondary, lineHeight: 20 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    borderColor: colors.border,
    color: colors.text,
    padding: 12,
    minHeight: 80,
  },
});
