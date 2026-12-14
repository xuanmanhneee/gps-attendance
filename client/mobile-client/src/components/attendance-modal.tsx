import React from 'react';
import { View, Modal, ScrollView, StyleSheet, Text } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Card } from './ui/card';
import { Button } from './ui/button';
import { COLORS } from '../constants/theme';
import type { ValidationResult } from '../api/attendance.api';

interface AttendanceModalProps {
  visible: boolean;
  result: ValidationResult | null;
  onClose: () => void;
}

export const AttendanceModal = ({
  visible,
  result,
  onClose,
}: AttendanceModalProps) => {
  if (!result) {
    return null;
  }

  const isApproved = result.status === 'VALID';
  const isFlagged = result.status === 'REVIEW';
  const isRejected = result.status === 'REJECTED';
  const resultReasons = 'reasons' in result ? result.reasons : undefined;
  const reasons: string[] = Array.isArray(resultReasons) ? resultReasons : [];

  const getReasonMessage = (reason: string) => {
    const mapped: Record<string, string> = {
      TOO_MANY_ATTEMPTS: 'Bạn đã vượt quá 3 lần thử cho phiên điểm danh này. Không thể tiếp tục điểm danh phiên này.',
      LOW_CONFIDENCE_SCORE: 'Độ tin cậy của thông tin xác thực chưa đủ để điểm danh.',
      LOW_LOCATION_ACCURACY: 'Sai số GPS lớn nên vị trí chưa chắc chắn nằm gọn trong phạm vi lớp. Điểm danh đã ghi nhận, giảng viên có thể xem xét.',
      MOCK_LOCATION: 'Hệ thống phát hiện vị trí giả mạo. Vui lòng tắt vị trí giả hoặc dùng GPS thật.',
      DUPLICATE_DEVICE: 'Thiết bị này đã được dùng để điểm danh cho buổi học này.',
      OUT_OF_RANGE: 'Vị trí nằm ngoài phạm vi điểm danh ngay cả khi đã tính đến sai số GPS.',
      DEVICE_ATTESTATION_FAILED: 'Không xác minh được attestation của thiết bị.',
      DEVICE_ATTESTATION_WAIVED_BY_ADMIN: 'Admin đã duyệt thiết bị; lỗi attestation được miễn.',
    };

    return mapped[reason] ?? reason;
  };

  const getStatusIcon = () => {
    if (isApproved) return 'check-decagram-outline';
    if (isFlagged) return 'alert-decagram-outline';
    return 'close-octagon-outline';
  };

  const getStatusColor = () => {
    if (isApproved) return COLORS.success;
    if (isFlagged) return COLORS.warning;
    return COLORS.error;
  };

  const getStatusText = () => {
    if (isApproved) return 'Check-in thành công';
    if (isFlagged) return 'Cần xem xét (Review)';
    return 'Điểm danh bị từ chối';
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Card style={styles.modal}>
          <ScrollView
            style={styles.scrollContent}
            contentContainerStyle={styles.scrollContentContainer}
            showsVerticalScrollIndicator={false}
          >
            <View
              style={[
                styles.statusBanner,
                isFlagged
                  ? styles.statusBannerReview
                  : isRejected
                    ? styles.statusBannerRejected
                    : styles.statusBannerApproved,
              ]}
            >
              <View style={styles.statusIcon}>
                <MaterialCommunityIcons
                  name={getStatusIcon()}
                  size={32}
                  color={isFlagged ? '#FFE08A' : '#FFFFFF'}
                />
              </View>
              <Text style={styles.statusEyebrow}>KẾT QUẢ ĐIỂM DANH</Text>
              <Text style={styles.title}>{getStatusText()}</Text>
              <Text style={styles.statusCaption}>
                {isFlagged
                  ? 'Đã ghi nhận · chờ giảng viên xem xét'
                  : isApproved
                    ? 'Lượt điểm danh đã được xác nhận'
                    : 'Lượt điểm danh chưa được chấp nhận'}
              </Text>
            </View>

            <View style={styles.detailsCard}>
              <View style={styles.sectionHeading}>
                <MaterialCommunityIcons
                  name={isFlagged ? 'alert-circle-outline' : 'text-box-check-outline'}
                  size={19}
                  color={isFlagged ? '#FFE08A' : getStatusColor()}
                />
                <Text style={styles.sectionTitle}>
                  {isFlagged ? 'Nội dung cần xem xét' : 'Chi tiết kết quả'}
                </Text>
              </View>

              {reasons.length > 0 ? (
                <View style={styles.reasonList}>
                  {reasons.map((reason, index) => (
                    <View key={`${reason}-${index}`} style={styles.reasonRow}>
                      <MaterialCommunityIcons
                        name={isFlagged ? 'alert-circle' : 'information-outline'}
                        size={17}
                        color={isFlagged ? '#FFE08A' : getStatusColor()}
                      />
                      <Text style={styles.reasonText}>
                        {getReasonMessage(reason)}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={styles.reasonText}>
                  {isApproved
                    ? 'Không phát hiện vấn đề trong thông tin điểm danh của bạn.'
                    : isFlagged
                      ? 'Hệ thống chưa cung cấp thêm chi tiết cho lượt điểm danh này.'
                      : 'Vui lòng kiểm tra lại điều kiện điểm danh trước khi thử lại.'}
                </Text>
              )}
            </View>

            {isFlagged && (
              <View style={styles.reviewNote}>
                <View style={styles.reviewNoteHeading}>
                  <MaterialCommunityIcons
                    name="information-outline"
                    size={18}
                    color="#FFE08A"
                  />
                  <Text style={styles.reviewNoteTitle}>
                    Lượt điểm danh đã được lưu
                  </Text>
                </View>
                <Text style={styles.reviewNoteText}>
                  Giảng viên sẽ kiểm tra thông tin và xác nhận kết quả. Bạn không
                  cần điểm danh lại.
                </Text>
              </View>
            )}

            {isRejected && (
              <View style={styles.errorBox}>
                <MaterialCommunityIcons
                  name="alert-circle-outline"
                  size={18}
                  color="#FF9B91"
                />
                <Text style={styles.errorText}>
                  {reasons.includes('TOO_MANY_ATTEMPTS')
                    ? 'Bạn đã vượt quá số lần thử cho phép. Vui lòng liên hệ giảng viên nếu cần mở lại phiên.'
                    : 'Vui lòng kiểm tra nguyên nhân ở trên, điều chỉnh điều kiện điểm danh và thử lại.'}
                </Text>
              </View>
            )}
          </ScrollView>

          <Button
            title="Đóng"
            onPress={onClose}
            variant="primary"
          />
        </Card>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  modal: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '90%',
    padding: 18,
    gap: 14,
    borderRadius: 22,
  },
  scrollContent: {
    flexShrink: 1,
  },
  scrollContentContainer: {
    gap: 14,
  },
  statusBanner: {
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 20,
    borderRadius: 17,
  },
  statusBannerReview: {
    backgroundColor: '#105236',
  },
  statusBannerApproved: {
    backgroundColor: '#176B45',
  },
  statusBannerRejected: {
    backgroundColor: '#8E3028',
  },
  statusIcon: {
    width: 58,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 29,
    backgroundColor: 'rgba(255,255,255,0.16)',
    marginBottom: 12,
  },
  statusEyebrow: {
    marginBottom: 5,
    color: 'rgba(255,255,255,0.78)',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '800',
    textAlign: 'center',
  },
  statusCaption: {
    marginTop: 6,
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
  },
  detailsCard: {
    gap: 12,
    padding: 14,
    borderRadius: 15,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    color: COLORS.text.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  reasonList: {
    gap: 10,
  },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  reasonText: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 19,
  },
  reviewNote: {
    gap: 7,
    padding: 13,
    borderRadius: 14,
    backgroundColor: '#1A4931',
    borderWidth: 1,
    borderColor: '#2B6544',
  },
  reviewNoteHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  reviewNoteTitle: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  reviewNoteText: {
    color: '#FFFFFF',
    fontSize: 12,
    lineHeight: 18,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#4A2523',
    borderWidth: 1,
    borderColor: '#7E3933',
  },
  errorText: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 12,
    lineHeight: 18,
  },
});
