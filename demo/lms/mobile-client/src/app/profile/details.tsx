import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '../../../theme';
import { lmsMobileApi, type MobileLmsProfile } from '../../api/lms.api';

const DLU_GREEN = '#006837';

interface EditableProfile {
  fullname: string;
  email: string;
  phone: string;
  dateOfBirth: string;
  gender: string;
  address: string;
  programName: string;
  cohort: string;
  studyMode: string;
}

const EMPTY_FORM: EditableProfile = {
  fullname: '',
  email: '',
  phone: '',
  dateOfBirth: '',
  gender: '',
  address: '',
  programName: '',
  cohort: '',
  studyMode: '',
};

function formatDateForInput(value: string): string {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

function formatDateTyping(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function parseDateInput(value: string): string | null | undefined {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return undefined;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    year < 1900 ||
    year > new Date().getFullYear() ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return undefined;
  }
  return `${match[3]}-${match[2]}-${match[1]}`;
}

function toForm(profile: MobileLmsProfile): EditableProfile {
  return {
    fullname: profile.fullname ?? '',
    email: profile.email ?? '',
    phone: profile.phone ?? '',
    dateOfBirth: formatDateForInput(profile.dateOfBirth ?? ''),
    gender: profile.gender ?? '',
    address: profile.address ?? '',
    programName: profile.programName ?? '',
    cohort: profile.cohort ?? '',
    studyMode: profile.studyMode ?? '',
  };
}

export default function ProfileDetailsScreen() {
  const insets = useSafeAreaInsets();
  const [profile, setProfile] = useState<MobileLmsProfile | null>(null);
  const [form, setForm] = useState<EditableProfile>(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await lmsMobileApi.getMyProfile();
      setProfile(data);
      setForm(toForm(data));
    } catch (reason) {
      Alert.alert(
        'Lỗi',
        reason instanceof Error ? reason.message : 'Không thể tải hồ sơ.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async () => {
    const parsedDob = parseDateInput(form.dateOfBirth);
    if (parsedDob === undefined) {
      Alert.alert(
        'Ngày sinh không hợp lệ',
        'Vui lòng nhập theo định dạng dd/mm/yyyy.',
      );
      return;
    }
    if (!form.fullname.trim()) {
      Alert.alert('Thiếu thông tin', 'Họ và tên không được để trống.');
      return;
    }
    setSaving(true);
    try {
      const updated = await lmsMobileApi.updateMyProfile({
        fullname: form.fullname.trim(),
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        dateOfBirth: parsedDob,
        gender: form.gender.trim() || null,
        address: form.address.trim() || null,
        programName: form.programName.trim() || null,
        cohort: form.cohort.trim() || null,
        studyMode: form.studyMode.trim() || null,
      });
      setProfile(updated);
      setForm(toForm(updated));
      Alert.alert('Thành công', 'Đã cập nhật hồ sơ sinh viên.');
    } catch (reason) {
      Alert.alert(
        'Lỗi',
        reason instanceof Error ? reason.message : 'Không thể lưu hồ sơ.',
      );
    } finally {
      setSaving(false);
    }
  };

  const setField = (key: keyof EditableProfile, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={DLU_GREEN} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 14) + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </Pressable>
        <View>
          <Text style={styles.eyebrow}>DLU LMS</Text>
          <Text style={styles.title}>Thông tin cá nhân</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.identityBanner}>
          <Text style={styles.identityCode}>{profile?.code ?? '—'}</Text>
          <Text style={styles.identityUnit}>
            Đơn vị: {profile?.unitCode ?? '—'}
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Thông tin cơ bản</Text>
          <Field
            label="Họ và tên"
            value={form.fullname}
            onChangeText={(v) => setField('fullname', v)}
          />
          <Field
            label="Email"
            value={form.email}
            keyboardType="email-address"
            onChangeText={(v) => setField('email', v)}
          />
          <Field
            label="Số điện thoại"
            value={form.phone}
            keyboardType="phone-pad"
            onChangeText={(v) => setField('phone', v)}
          />
          <Field
            label="Ngày sinh (dd/mm/yyyy)"
            value={form.dateOfBirth}
            placeholder="VD: 15/08/2005"
            keyboardType="numeric"
            onChangeText={(v) => setField('dateOfBirth', formatDateTyping(v))}
          />
          <Field
            label="Giới tính"
            value={form.gender}
            placeholder="Nam / Nữ"
            onChangeText={(v) => setField('gender', v)}
          />
          <Field
            label="Địa chỉ"
            value={form.address}
            onChangeText={(v) => setField('address', v)}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Thông tin đào tạo</Text>
          <Field
            label="Ngành học"
            value={form.programName}
            onChangeText={(v) => setField('programName', v)}
          />
          <Field
            label="Khóa học"
            value={form.cohort}
            placeholder="VD: K47"
            onChangeText={(v) => setField('cohort', v)}
          />
          <Field
            label="Hệ đào tạo"
            value={form.studyMode}
            placeholder="Chính quy"
            onChangeText={(v) => setField('studyMode', v)}
          />
        </View>

        <Pressable
          onPress={() => void handleSave()}
          disabled={saving}
          style={[styles.saveBtn, saving && { opacity: 0.6 }]}
        >
          <Text style={styles.saveText}>
            {saving ? 'Đang lưu…' : 'Lưu thay đổi'}
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({
  label,
  value,
  placeholder,
  keyboardType,
  onChangeText,
}: {
  label: string;
  value: string;
  placeholder?: string;
  keyboardType?: 'default' | 'email-address' | 'phone-pad' | 'numeric';
  onChangeText: (text: string) => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder ?? 'Chưa cập nhật'}
        placeholderTextColor={colors.textMuted}
        keyboardType={keyboardType}
        style={styles.input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: { padding: 6 },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    color: DLU_GREEN,
  },
  title: { fontSize: 20, fontWeight: '700', color: colors.text },
  content: { padding: 16, gap: 14, paddingBottom: 36 },
  identityBanner: {
    backgroundColor: '#153B2A',
    borderRadius: 14,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  identityCode: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  identityUnit: { fontSize: 13, color: '#BCD2C3' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 12,
  },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: DLU_GREEN },
  field: { gap: 4 },
  label: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.background,
  },
  saveBtn: {
    backgroundColor: DLU_GREEN,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  saveText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
