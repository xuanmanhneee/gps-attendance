import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/ui/app-text';
import { TextInput } from '@/components/ui/app-text-input';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { UpdateMyProfileRequest, UserProfileResponse } from '@gps-attendance/shared';

import { userApi } from '../../api/user.api';
import { DluLogo } from '../../components/dlu-logo';
import { COLORS } from '../../constants/theme';
import { useAuth } from '../../context/auth-context';
import { AnimatedEntrance } from '../../components/ui/animated-effects';

const NOT_UPDATED = 'Chưa cập nhật';

interface EditableProfile {
  fullname: string;
  phone: string;
  dateOfBirth: string;
  gender: string;
  address: string;
  programName: string;
  cohort: string;
  studyMode: string;
  workStartDate: string;
}

const EMPTY_PROFILE: EditableProfile = {
  fullname: '',
  phone: '',
  dateOfBirth: '',
  gender: '',
  address: '',
  programName: '',
  cohort: '',
  studyMode: '',
  workStartDate: '',
};

const profileToForm = (data: UserProfileResponse): EditableProfile => ({
  fullname: data.fullname ?? '',
  phone: data.phone ?? '',
  dateOfBirth: formatDateForInput(data.dateOfBirth ?? ''),
  gender: data.gender ?? '',
  address: data.address ?? '',
  programName: data.programName ?? '',
  cohort: data.cohort ?? '',
  studyMode: data.studyMode ?? '',
  workStartDate: formatDateForInput(data.workStartDate ?? ''),
});

function ReadOnlyRow({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <View style={styles.readOnlyValue}>
        <Text style={styles.detailValue} numberOfLines={1}>
          {value || NOT_UPDATED}
        </Text>
        <MaterialCommunityIcons name="lock-outline" size={14} color="#9CA3AF" />
      </View>
    </View>
  );
}

const formatDateForInput = (value: string): string => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
};

const formatDateInput = (value: string): string => {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
};

const parseDateInput = (value: string): string | null | undefined => {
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
};

function DetailRow({
  label,
  value,
  placeholder,
  onChangeText,
  keyboardType,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChangeText?: (text: string) => void;
  keyboardType?: React.ComponentProps<typeof TextInput>['keyboardType'];
}) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <View style={styles.editableValue}>
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={onChangeText}
          editable={Boolean(onChangeText)}
          placeholder={placeholder ?? NOT_UPDATED}
          placeholderTextColor={value ? '#34443A' : '#9CA3AF'}
          keyboardType={keyboardType}
          style={styles.detailInput}
          numberOfLines={1}
          autoCapitalize={label === 'Email' ? 'none' : 'sentences'}
        />
        {onChangeText ? (
          <MaterialCommunityIcons name="pencil-outline" size={14} color="#9CA3AF" />
        ) : null}
      </View>
    </View>
  );
}

function SelectRow({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value || 'Chưa cập nhật'}`}
        onPress={() => setIsOpen(true)}
        style={styles.detailRow}
      >
        <Text style={styles.detailLabel}>{label}</Text>
        <View style={styles.selectValue}>
          <Text
            numberOfLines={1}
            style={[styles.detailValue, !value && styles.placeholderValue]}
          >
            {value || 'Chọn'}
          </Text>
          <MaterialCommunityIcons name="chevron-down" size={17} color="#5D7063" />
        </View>
      </Pressable>
      <Modal
        visible={isOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đóng danh sách lựa chọn"
            style={StyleSheet.absoluteFill}
            onPress={() => setIsOpen(false)}
          />
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <Text style={styles.modalTitle}>Chọn {label.toLocaleLowerCase()}</Text>
            {options.map((option) => (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityState={{ selected: value === option }}
                onPress={() => {
                  onChange(option);
                  setIsOpen(false);
                }}
                style={styles.modalOption}
              >
                <Text style={[styles.modalOptionText, value === option && styles.modalOptionSelected]}>
                  {option}
                </Text>
                {value === option && (
                  <MaterialCommunityIcons name="check" size={18} color={COLORS.primary} />
                )}
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                onChange('');
                setIsOpen(false);
              }}
              style={styles.clearOption}
            >
              <Text style={styles.clearOptionText}>Xóa lựa chọn</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

export default function PersonalInformationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, setUser } = useAuth();
  const [profile, setProfile] = useState<UserProfileResponse | null>(null);
  const [form, setForm] = useState<EditableProfile>(EMPTY_PROFILE);
  const [initialForm, setInitialForm] = useState<EditableProfile>(EMPTY_PROFILE);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [isEmailManagerOpen, setIsEmailManagerOpen] = useState(false);
  const [isLoadingEmailStatus, setIsLoadingEmailStatus] = useState(false);
  const [isRequestingEmailCode, setIsRequestingEmailCode] = useState(false);
  const [isConfirmingEmail, setIsConfirmingEmail] = useState(false);
  const [hasRequestedEmailCode, setHasRequestedEmailCode] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [emailRequestError, setEmailRequestError] = useState('');

  const loadProfile = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const data = await userApi.getProfile();
      setProfile(data);
      const nextForm = profileToForm(data);
      setForm(nextForm);
      setInitialForm(nextForm);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Vui lòng thử lại sau.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const fullName = profile?.fullname ?? user?.name ?? 'Sinh viên';
  const studentCode = profile?.code ?? user?.code ?? NOT_UPDATED;
  const roleText = (profile?.role ?? user?.role) === 'participant'
    ? 'Sinh viên'
    : (profile?.role ?? user?.role) === 'organizer'
      ? 'Giảng viên'
      : 'Quản trị viên';
  const isStaff = (profile?.role ?? user?.role) === 'admin'
    || (profile?.role ?? user?.role) === 'organizer';

  const emailStatus = emailRequestError
    ? {
        label: 'Gửi mã thất bại',
        description: emailRequestError,
        badgeStyle: styles.emailStatusFailed,
        badgeTextStyle: styles.emailStatusFailedText,
      }
    : pendingEmail
      ? {
          label: 'Chờ xác minh',
          description: profile?.email?.trim().toLowerCase() ===
            pendingEmail.trim().toLowerCase()
            ? 'Mã đã được gửi đến email hiện tại. Nhập mã để hoàn tất xác minh.'
            : 'Email đang chờ xác minh. Nhập mã được gửi đến địa chỉ mới để hoàn tất cập nhật.',
          badgeStyle: styles.emailStatusPending,
          badgeTextStyle: styles.emailStatusPendingText,
        }
      : profile?.email
        ? profile.emailVerified
          ? {
              label: 'Đã xác minh',
              description: 'Địa chỉ email hiện tại đã được xác minh.',
              badgeStyle: styles.emailStatusVerified,
              badgeTextStyle: styles.emailStatusVerifiedText,
            }
          : {
              label: 'Chưa xác minh',
              description:
                'Địa chỉ email hiện tại chưa được xác minh. Gửi mã đến địa chỉ này để dùng email đặt lại mật khẩu.',
              badgeStyle: styles.emailStatusUnverified,
              badgeTextStyle: styles.emailStatusUnverifiedText,
            }
        : {
            label: 'Chưa cập nhật',
            description: 'Bạn chưa thêm địa chỉ email cho tài khoản.',
            badgeStyle: styles.emailStatusUnverified,
            badgeTextStyle: styles.emailStatusUnverifiedText,
          };
  const isVerifyingCurrentEmail = Boolean(
    profile?.email &&
      !profile.emailVerified &&
      newEmail.trim().toLowerCase() === profile.email.trim().toLowerCase(),
  );

  const updateField = (field: keyof EditableProfile, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };
  const hasChanges =
    JSON.stringify(form) !== JSON.stringify(initialForm);

  const openEmailModal = async () => {
    setIsEmailModalOpen(true);
    setIsLoadingEmailStatus(true);
    try {
      const { pendingEmail: activePendingEmail } =
        await userApi.getEmailChangeStatus();
      setPendingEmail(activePendingEmail);
      if (activePendingEmail) {
        setNewEmail(activePendingEmail);
        setHasRequestedEmailCode(true);
      } else {
        setNewEmail(
          profile?.email && !profile.emailVerified ? profile.email : '',
        );
        setEmailCode('');
        setHasRequestedEmailCode(false);
      }
    } catch (error) {
      Alert.alert(
        'Không tải được trạng thái email',
        error instanceof Error ? error.message : 'Vui lòng thử lại sau.',
      );
    } finally {
      setIsLoadingEmailStatus(false);
    }
  };

  const handleRequestEmailCode = async () => {
    const email = newEmail.trim().toLowerCase();
    if (!email) {
      Alert.alert('Thiếu email', 'Vui lòng nhập địa chỉ email mới.');
      return;
    }

    setIsRequestingEmailCode(true);
    try {
      await userApi.requestEmailChange({ email });
      setNewEmail(email);
      setPendingEmail(email);
      setEmailCode('');
      setHasRequestedEmailCode(true);
      setEmailRequestError('');
      Alert.alert(
        'Đã gửi mã',
        isVerifyingCurrentEmail
          ? 'Kiểm tra hộp thư email hiện tại để lấy mã xác minh.'
          : 'Kiểm tra hộp thư email mới để lấy mã xác minh.',
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Không gửi được mã xác minh.';
      setEmailRequestError(message);
      Alert.alert('Gửi mã thất bại', message);
    } finally {
      setIsRequestingEmailCode(false);
    }
  };

  const handleConfirmEmailChange = async () => {
    if (emailCode.length !== 6) {
      Alert.alert('Mã chưa hợp lệ', 'Vui lòng nhập mã xác minh gồm 6 chữ số.');
      return;
    }

    const verifyingCurrentEmail = isVerifyingCurrentEmail;
    setIsConfirmingEmail(true);
    try {
      const updatedProfile = await userApi.confirmEmailChange({ code: emailCode });
      setProfile(updatedProfile);
      const nextForm = profileToForm(updatedProfile);
      setForm(nextForm);
      setInitialForm(nextForm);
      setPendingEmail(null);
      setNewEmail('');
      setEmailCode('');
      setHasRequestedEmailCode(false);
      setIsEmailManagerOpen(false);
      setEmailRequestError('');
      Alert.alert(
        'Email đã xác minh',
        verifyingCurrentEmail
          ? 'Địa chỉ email hiện tại đã được xác minh.'
          : 'Địa chỉ email đã được cập nhật và xác minh.',
      );
    } catch (error) {
      Alert.alert(
        'Không thể xác minh email',
        error instanceof Error ? error.message : 'Vui lòng thử lại sau.',
      );
    } finally {
      setIsConfirmingEmail(false);
    }
  };

  const handleSave = async () => {
    if (form.fullname.trim().length < 2) {
      Alert.alert('Thiếu họ tên', 'Vui lòng nhập họ tên có ít nhất 2 ký tự.');
      return;
    }
    const dateOfBirth = parseDateInput(form.dateOfBirth);
    if (dateOfBirth === undefined) {
      Alert.alert('Ngày sinh không hợp lệ', 'Vui lòng nhập ngày sinh theo dạng dd/mm/yyyy.');
      return;
    }
    const workStartDate = parseDateInput(form.workStartDate);
    if (isStaff && workStartDate === undefined) {
      Alert.alert('Ngày vào công tác không hợp lệ', 'Vui lòng nhập ngày theo dạng dd/mm/yyyy.');
      return;
    }
    const nullable = (value: string) => value.trim() || null;
    const payload: UpdateMyProfileRequest = {
      fullname: form.fullname.trim(),
      phone: nullable(form.phone),
      dateOfBirth,
      gender: nullable(form.gender),
      address: nullable(form.address),
      programName: nullable(form.programName),
      cohort: nullable(form.cohort),
      studyMode: nullable(form.studyMode),
      workStartDate: isStaff ? workStartDate ?? null : profile?.workStartDate ?? null,
    };

    setIsSaving(true);
    try {
      const updated = await userApi.updateProfile(payload);
      setProfile(updated);
      const nextForm = profileToForm(updated);
      setForm(nextForm);
      setInitialForm(nextForm);
      if (user) setUser({ ...user, name: updated.fullname, code: updated.code });
      Alert.alert('Đã cập nhật', 'Thông tin cá nhân của bạn đã được lưu.');
    } catch (error) {
      Alert.alert(
        'Không thể lưu thông tin',
        error instanceof Error ? error.message : 'Vui lòng thử lại sau.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.content,
          { paddingTop: Math.max(insets.top, 10), paddingBottom: 14 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            onPress={() => router.back()}
            style={styles.backButton}
          >
            <MaterialCommunityIcons name="arrow-left" size={21} color="#18382A" />
          </Pressable>
          <View style={styles.headerTitleGroup}>
            <DluLogo size={28} />
            <Text style={styles.headerTitle}>THÔNG TIN CÁ NHÂN</Text>
          </View>
          <View style={styles.headerSpacer} />
        </View>

        {isLoading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="small" color={COLORS.primary} />
            <Text style={styles.loadingText}>Đang tải thông tin...</Text>
          </View>
        ) : loadError ? (
          <View style={styles.loadingBox}>
            <Text style={styles.loadErrorText}>Không tải được thông tin cá nhân.{'\n'}{loadError}</Text>
            <Pressable accessibilityRole="button" onPress={() => void loadProfile()}>
              <Text style={styles.retryText}>Thử tải lại</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <AnimatedEntrance delay={40} duration={320} offsetY={12}>
            <View style={styles.identityCard}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{fullName.trim().charAt(0).toLocaleUpperCase()}</Text>
                <View style={styles.avatarCamera}>
                  <MaterialCommunityIcons name="camera-outline" size={13} color="#FFFFFF" />
                </View>
              </View>
              <View style={styles.identityText}>
                <Text style={styles.fullName} numberOfLines={1}>{fullName}</Text>
                <Text style={styles.identityLine}>MSSV: {studentCode}</Text>
                <View style={styles.identityMetaRow}>
                  <Text style={styles.identityLine}>Lớp: {form.cohort || NOT_UPDATED}</Text>
                  <View style={styles.roleBadge}>
                    <Text style={styles.roleBadgeText}>{roleText}</Text>
                  </View>
                </View>
              </View>
            </View>
            </AnimatedEntrance>

            <AnimatedEntrance delay={120} duration={340} offsetY={14}>
            <Text style={styles.sectionTitle}>THÔNG TIN LIÊN HỆ &amp; CÁ NHÂN</Text>
            <View style={styles.infoCard}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Email: ${profile?.email || NOT_UPDATED}. Chạm để xem trạng thái hoặc quản lý email.`}
                onPress={() => void openEmailModal()}
                style={({ pressed }) => [styles.detailRow, pressed && styles.emailRowPressed]}
              >
                <Text style={styles.detailLabel}>Email</Text>
                <View style={styles.emailValue}>
                  <Text
                    numberOfLines={1}
                    style={[styles.detailValue, !profile?.email && styles.placeholderValue]}
                  >
                    {profile?.email || NOT_UPDATED}
                  </Text>
                  <View style={[styles.emailInlineBadge, emailStatus.badgeStyle]}>
                    <Text style={[styles.emailInlineBadgeText, emailStatus.badgeTextStyle]}>
                      {profile?.emailVerified ? '✓ Đã xác minh' : '! Chưa xác minh'}
                    </Text>
                  </View>
                  <MaterialCommunityIcons name="chevron-right" size={17} color="#5D7063" />
                </View>
              </Pressable>
              <DetailRow label="Số điện thoại" value={form.phone} onChangeText={(value) => updateField('phone', value)} keyboardType="phone-pad" />
              <DetailRow label="Ngày sinh" value={form.dateOfBirth} onChangeText={(value) => updateField('dateOfBirth', formatDateInput(value))} placeholder="dd/mm/yyyy" keyboardType="numbers-and-punctuation" />
              <SelectRow
                label="Giới tính"
                value={form.gender}
                options={['Nam', 'Nữ', 'LGBT']}
                onChange={(value) => updateField('gender', value)}
              />
              <DetailRow label="Địa chỉ" value={form.address} onChangeText={(value) => updateField('address', value)} />
            </View>

            <Text style={styles.sectionTitle}>
              {isStaff ? 'THÔNG TIN ĐÀO TẠO &amp; CÔNG TÁC' : 'THÔNG TIN HỌC TẬP'}
            </Text>
            <View style={styles.infoCard}>
              {isStaff ? (
                <>
                  <ReadOnlyRow label="Chức vụ / đơn vị" value={form.programName} />
                  <DetailRow
                    label="Năm vào công tác"
                    value={form.workStartDate}
                    onChangeText={(value) => updateField('workStartDate', formatDateInput(value))}
                    placeholder="dd/mm/yyyy"
                    keyboardType="numbers-and-punctuation"
                  />
                </>
              ) : (
                <>
                  <ReadOnlyRow label="Niên khóa" value={form.programName} />
                  <ReadOnlyRow label="Lớp sinh hoạt" value={form.cohort} />
                  <ReadOnlyRow label="Hình thức đào tạo" value={form.studyMode === 'Chính Quy' ? 'Chính quy' : form.studyMode} />
                </>
              )}
            </View>
            </AnimatedEntrance>

            <Modal
              visible={isEmailModalOpen}
              transparent
              animationType="slide"
              onRequestClose={() => {
                setIsEmailModalOpen(false);
                setIsEmailManagerOpen(false);
              }}
            >
              <KeyboardAvoidingView
                style={styles.emailModalBackdrop}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Đóng thông tin email"
                  style={StyleSheet.absoluteFill}
                  onPress={() => {
                    setIsEmailModalOpen(false);
                    setIsEmailManagerOpen(false);
                  }}
                />
                <View
                  style={[
                    styles.emailModalSheet,
                    { paddingBottom: Math.max(insets.bottom, 16) },
                  ]}
                >
                  <ScrollView
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                  >
                    <View style={styles.emailModalHeader}>
                      <Text style={styles.emailModalTitle}>Thông tin email</Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Đóng thông tin email"
                        onPress={() => {
                          setIsEmailModalOpen(false);
                          setIsEmailManagerOpen(false);
                        }}
                        style={styles.emailModalClose}
                      >
                        <MaterialCommunityIcons name="close" size={20} color="#5D7063" />
                      </Pressable>
                    </View>

                    <View style={[styles.emailStatusBadge, emailStatus.badgeStyle]}>
                      <Text style={[styles.emailStatusText, emailStatus.badgeTextStyle]}>
                        {emailStatus.label}
                      </Text>
                    </View>

                    <View style={styles.emailModalDetails}>
                      <Text style={styles.emailModalLabel}>Địa chỉ email hiện tại</Text>
                      <Text style={styles.emailModalValue}>
                        {profile?.email || NOT_UPDATED}
                      </Text>
                      {pendingEmail && (
                        <>
                          <Text style={styles.emailModalLabel}>Email đang chờ xác minh</Text>
                          <Text style={styles.emailModalValue}>{pendingEmail}</Text>
                        </>
                      )}
                      <Text style={styles.emailModalLabel}>Trạng thái cập nhật</Text>
                      <Text style={styles.emailStatusDescription}>
                        {isLoadingEmailStatus
                          ? 'Đang tải trạng thái...'
                          : emailStatus.description}
                      </Text>
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setIsEmailManagerOpen((current) => !current)}
                      style={({ pressed }) => [
                        styles.emailManageButton,
                        pressed && styles.emailManageButtonPressed,
                      ]}
                    >
                      <Text style={styles.emailManageButtonText}>
                        {isEmailManagerOpen ? 'Ẩn quản lý email' : 'Quản lý email'}
                      </Text>
                    </Pressable>

                    {isEmailManagerOpen && (
                      <View style={styles.emailManagerForm}>
                        <Text style={styles.emailInputLabel}>
                          {isVerifyingCurrentEmail
                            ? 'Email hiện tại cần xác minh'
                            : 'Email mới'}
                        </Text>
                        <TextInput
                          accessibilityLabel={
                            isVerifyingCurrentEmail
                              ? 'Email hiện tại cần xác minh'
                              : 'Email mới'
                          }
                          value={newEmail}
                          onChangeText={(value) => {
                            setNewEmail(value);
                            setEmailRequestError('');
                          }}
                          editable={
                            (!hasRequestedEmailCode || Boolean(emailRequestError)) &&
                            !isRequestingEmailCode
                          }
                          autoCapitalize="none"
                          autoCorrect={false}
                          keyboardType="email-address"
                          maxLength={254}
                          placeholder="tenban@example.com"
                          placeholderTextColor="#7C8D81"
                          style={[
                            styles.emailTextInput,
                            hasRequestedEmailCode &&
                              !emailRequestError &&
                              styles.emailTextInputDisabled,
                          ]}
                        />
                        <View style={styles.emailActions}>
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => void handleRequestEmailCode()}
                            disabled={
                              isRequestingEmailCode ||
                              isConfirmingEmail ||
                              !newEmail.trim()
                            }
                            style={({ pressed }) => [
                              styles.emailPrimaryButton,
                              pressed && styles.emailPrimaryButtonPressed,
                              (isRequestingEmailCode || !newEmail.trim()) &&
                                styles.emailButtonDisabled,
                            ]}
                          >
                            {isRequestingEmailCode ? (
                              <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                              <Text style={styles.emailPrimaryButtonText}>
                                {hasRequestedEmailCode
                                  ? 'Gửi lại mã'
                                    : isVerifyingCurrentEmail
                                      ? 'Xác minh email hiện tại'
                                      : 'Gửi mã xác minh'}
                              </Text>
                            )}
                          </Pressable>
                          {hasRequestedEmailCode && (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => {
                                setHasRequestedEmailCode(false);
                                setEmailCode('');
                                setNewEmail('');
                                setEmailRequestError('');
                              }}
                              disabled={isRequestingEmailCode || isConfirmingEmail}
                              style={styles.emailChangeButton}
                            >
                              <Text style={styles.emailChangeButtonText}>Đổi email</Text>
                            </Pressable>
                          )}
                        </View>

                        {hasRequestedEmailCode && (
                          <View style={styles.emailCodeForm}>
                            <Text style={styles.emailInputLabel}>Mã xác minh 6 chữ số</Text>
                            <TextInput
                              accessibilityLabel="Mã xác minh 6 chữ số"
                              value={emailCode}
                              onChangeText={(value) =>
                                setEmailCode(value.replace(/\D/g, '').slice(0, 6))
                              }
                              editable={!isConfirmingEmail}
                              keyboardType="number-pad"
                              maxLength={6}
                              autoComplete="one-time-code"
                              placeholder="000000"
                              placeholderTextColor="#7C8D81"
                              style={styles.emailTextInput}
                            />
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => void handleConfirmEmailChange()}
                              disabled={
                                isConfirmingEmail ||
                                isRequestingEmailCode ||
                                emailCode.length !== 6
                              }
                              style={({ pressed }) => [
                                styles.emailConfirmButton,
                                pressed && styles.emailPrimaryButtonPressed,
                                (isConfirmingEmail || emailCode.length !== 6) &&
                                  styles.emailButtonDisabled,
                              ]}
                            >
                              {isConfirmingEmail ? (
                                <ActivityIndicator size="small" color="#FFFFFF" />
                              ) : (
                                <Text style={styles.emailPrimaryButtonText}>
                                  Xác nhận email
                                </Text>
                              )}
                            </Pressable>
                          </View>
                        )}
                      </View>
                    )}
                  </ScrollView>
                </View>
              </KeyboardAvoidingView>
            </Modal>
          </>
        )}
      </ScrollView>
      {!isLoading && !loadError ? (
        <View
          style={[
            styles.stickyFooter,
            { paddingBottom: Math.max(insets.bottom, 10) + 4 },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            onPress={() => void handleSave()}
            disabled={isSaving || !hasChanges}
            style={({ pressed }) => [
              styles.updateButton,
              pressed && hasChanges && styles.updateButtonPressed,
              (isSaving || !hasChanges) && styles.updateButtonDisabled,
            ]}
          >
            {isSaving ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <MaterialCommunityIcons
                name="account-edit-outline"
                size={17}
                color={hasChanges ? '#FFFFFF' : '#9CA3AF'}
              />
            )}
            <Text
              style={[
                styles.updateButtonText,
                !hasChanges && styles.updateButtonDisabledText,
              ]}
            >
              {isSaving ? 'Đang lưu...' : 'Cập nhật thông tin'}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F6FAF7' },
  scrollView: { flex: 1 },
  content: { paddingHorizontal: 14, gap: 7 },
  header: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 },
  backButton: { width: 36, height: 36, alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { color: '#18382A', fontSize: 15, fontWeight: '800', letterSpacing: 0.5 },
  headerTitleGroup: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  headerSpacer: { width: 36 },
  loadingBox: { minHeight: 180, alignItems: 'center', justifyContent: 'center', gap: 9 },
  loadingText: { color: '#5D7063', fontSize: 12 },
  loadErrorText: { color: '#A43D35', fontSize: 12, textAlign: 'center', lineHeight: 19 },
  retryText: { color: COLORS.primary, fontSize: 12, fontWeight: '800' },
  identityCard: { minHeight: 92, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 11, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DDE9E0', marginBottom: 4 },
  avatar: { width: 66, height: 66, borderRadius: 33, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E9F4ED', borderWidth: 2, borderColor: '#E9F4ED' },
  avatarCamera: { position: 'absolute', right: -1, bottom: -1, width: 23, height: 23, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#176B45', borderWidth: 2, borderColor: '#FFFFFF' },
  avatarText: { color: COLORS.primary, fontSize: 26, fontWeight: '800' },
  identityText: { flex: 1, gap: 4 },
  fullName: { color: '#18382A', fontSize: 13, fontWeight: '800' },
  identityLine: { color: '#5D7063', fontSize: 9 },
  identityMetaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  roleBadge: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: '#E9F4ED' },
  roleBadgeText: { color: '#176B45', fontSize: 9, fontWeight: '700' },
  sectionTitle: { marginTop: 7, marginBottom: 2, color: '#657169', fontSize: 12, fontWeight: '600', letterSpacing: 0.6, textTransform: 'uppercase' },
  infoCard: { paddingHorizontal: 11, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DDE9E0' },
  detailRow: { minHeight: 33, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#DDE9E0' },
  detailLabel: { color: '#5D7063', fontSize: 10 },
  detailValue: { flex: 1, color: '#34443A', fontSize: 10, fontWeight: '600', textAlign: 'right', fontVariant: ['tabular-nums'] },
  selectValue: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  emailValue: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5 },
  emailInlineBadge: { borderRadius: 10, paddingHorizontal: 6, paddingVertical: 3 },
  emailInlineBadgeText: { fontSize: 8, fontWeight: '700' },
  emailRowPressed: { backgroundColor: '#F6FAF7' },
  placeholderValue: { color: '#7C8D81', fontWeight: '400' },
  editableValue: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5 },
  readOnlyValue: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5 },
  detailInput: { flex: 1, minHeight: 32, color: '#34443A', fontSize: 10, fontWeight: '600', textAlign: 'right', paddingVertical: 4, paddingHorizontal: 0, fontVariant: ['tabular-nums'] },
  modalBackdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18, backgroundColor: 'rgba(0, 0, 0, 0.35)' },
  modalSheet: { width: '100%', maxWidth: 420, paddingHorizontal: 15, paddingTop: 16, borderRadius: 16, backgroundColor: '#FFFFFF' },
  emailModalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.4)' },
  emailModalSheet: { width: '100%', maxHeight: '90%', paddingHorizontal: 18, paddingTop: 18, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: '#FFFFFF' },
  emailModalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  emailModalTitle: { color: '#18382A', fontSize: 17, fontWeight: '800' },
  emailModalClose: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#F6FAF7' },
  emailStatusBadge: { alignSelf: 'flex-start', marginTop: 3, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  emailStatusFailed: { backgroundColor: '#FEF2F2' },
  emailStatusPending: { backgroundColor: '#FFF7E6' },
  emailStatusVerified: { backgroundColor: '#E9F4ED' },
  emailStatusUnverified: { backgroundColor: '#F1F4F2' },
  emailStatusText: { fontSize: 11, fontWeight: '800' },
  emailStatusFailedText: { color: '#B42318' },
  emailStatusPendingText: { color: '#9A6700' },
  emailStatusVerifiedText: { color: '#176B45' },
  emailStatusUnverifiedText: { color: '#5D7063' },
  emailModalDetails: { marginTop: 15, gap: 5 },
  emailModalLabel: { marginTop: 5, color: '#5D7063', fontSize: 10, fontWeight: '700' },
  emailModalValue: { color: '#18382A', fontSize: 13, fontWeight: '700', marginBottom: 3 },
  emailStatusDescription: { color: '#5D7063', fontSize: 12, lineHeight: 18 },
  emailManageButton: { minHeight: 44, marginTop: 16, borderRadius: 10, borderWidth: 1, borderColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  emailManageButtonPressed: { backgroundColor: '#E9F4ED' },
  emailManageButtonText: { color: COLORS.primary, fontSize: 13, fontWeight: '800' },
  emailManagerForm: { marginTop: 15, paddingTop: 15, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#DDE9E0', gap: 8 },
  emailInputLabel: { color: '#34443A', fontSize: 12, fontWeight: '700' },
  emailTextInput: { minHeight: 46, paddingHorizontal: 12, borderWidth: 1, borderColor: '#DDE9E0', borderRadius: 9, color: '#18382A', fontSize: 14 },
  emailTextInputDisabled: { backgroundColor: '#F6FAF7', color: '#5D7063' },
  emailActions: { flexDirection: 'row', gap: 8, marginTop: 3 },
  emailPrimaryButton: { flex: 1, minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: COLORS.primary, paddingHorizontal: 12 },
  emailPrimaryButtonPressed: { opacity: 0.82 },
  emailPrimaryButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  emailChangeButton: { minHeight: 46, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: '#DDE9E0', borderRadius: 9 },
  emailChangeButtonText: { color: '#34443A', fontSize: 12, fontWeight: '700' },
  emailCodeForm: { marginTop: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#DDE9E0', gap: 8 },
  emailConfirmButton: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#18382A', paddingHorizontal: 12 },
  emailButtonDisabled: { opacity: 0.5 },
  modalTitle: { marginBottom: 8, color: '#18382A', fontSize: 14, fontWeight: '800' },
  modalOption: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#DDE9E0' },
  modalOptionText: { color: '#34443A', fontSize: 13 },
  modalOptionSelected: { color: COLORS.primary, fontWeight: '800' },
  clearOption: { minHeight: 42, justifyContent: 'center', alignItems: 'center' },
  clearOptionText: { color: '#5D7063', fontSize: 12, fontWeight: '700' },
  stickyFooter: {
    paddingHorizontal: 14,
    paddingTop: 8,
    backgroundColor: '#F6FAF7',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#DDE9E0',
  },
  updateButton: { minHeight: 42, borderRadius: 9, backgroundColor: COLORS.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  updateButtonPressed: { opacity: 0.8 },
  updateButtonDisabled: { backgroundColor: '#E5E7EB' },
  updateButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  updateButtonDisabledText: { color: '#9CA3AF' },
});
