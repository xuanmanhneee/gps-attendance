import React from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text } from '@/components/ui/app-text';
import { Button } from './ui/button';
import { BorderRadius, COLORS_LIGHT, Spacing, Typography } from '../constants/theme';

interface PrivacyDisclosureModalProps {
  visible: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

interface PermissionItem {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  title: string;
  description: string;
}

const PERMISSION_ITEMS: PermissionItem[] = [
  {
    icon: 'map-marker-radius-outline',
    title: 'Vị trí (GPS khi mở ứng dụng)',
    description:
      'Chỉ đọc tại thời điểm bạn bấm điểm danh để đối chiếu bán kính phòng học. Không theo dõi vị trí nền.',
  },
  {
    icon: 'bluetooth',
    title: 'Bluetooth (BLE)',
    description:
      'Nhận diện tín hiệu thiết bị phát trong lớp để xác nhận đúng tầng/phòng học khi điểm danh trong nhà.',
  },
  {
    icon: 'qrcode-scan',
    title: 'Camera (quét mã QR)',
    description:
      'Chỉ dùng để đọc mã QR phiên điểm danh ngay trên máy. Ứng dụng không chụp hay lưu ảnh, video.',
  },
  {
    icon: 'cellphone-lock',
    title: 'Mã định danh thiết bị',
    description:
      'Gắn tài khoản với điện thoại hợp lệ nhằm ngăn chặn điểm danh hộ và phát hiện thiết bị giả lập.',
  },
];

/**
 * Màn hình thông báo minh bạch quyền truy cập và chính sách lưu trữ dữ liệu
 * hiển thị trước khi ứng dụng gọi hộp thoại xin quyền hệ điều hành (iOS / Android).
 */
export function PrivacyDisclosureModal({
  visible,
  onAccept,
  onDecline,
}: PrivacyDisclosureModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onDecline}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.iconCircle}>
              <MaterialCommunityIcons
                name="shield-check-outline"
                size={24}
                color={COLORS_LIGHT.primary}
              />
            </View>
            <Text style={styles.title}>Thông báo quyền truy cập dữ liệu</Text>
          </View>

          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.intro}>
              Trước khi điểm danh, ứng dụng cần bạn hiểu rõ cách các quyền trên thiết bị được sử dụng:
            </Text>

            {PERMISSION_ITEMS.map((item) => (
              <View key={item.title} style={styles.itemRow}>
                <View style={styles.itemIcon}>
                  <MaterialCommunityIcons
                    name={item.icon}
                    size={20}
                    color={COLORS_LIGHT.primary}
                  />
                </View>
                <View style={styles.itemText}>
                  <Text style={styles.itemTitle}>{item.title}</Text>
                  <Text style={styles.itemDesc}>{item.description}</Text>
                </View>
              </View>
            ))}

            <View style={styles.retentionBox}>
              <Text style={styles.retentionTitle}>Chính sách lưu trữ dữ liệu</Text>
              <Text style={styles.retentionText}>
                Tọa độ GPS chi tiết được ẩn danh sau khi kết thúc học kỳ (tối đa 180 ngày); hệ thống chỉ giữ kết quả điểm danh (có mặt / vắng) phục vụ công tác học vụ. Không chia sẻ dữ liệu cho quảng cáo.
              </Text>
            </View>
          </ScrollView>

          <View style={styles.actions}>
            <Button
              title="Để sau"
              variant="outline"
              onPress={onDecline}
              style={styles.actionButton}
            />
            <Button
              title="Tôi hiểu và tiếp tục"
              variant="primary"
              onPress={onAccept}
              style={styles.actionButton}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(13, 36, 24, 0.55)',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  card: {
    backgroundColor: COLORS_LIGHT.card,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: COLORS_LIGHT.border,
    padding: Spacing.lg,
    maxHeight: '88%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginBottom: Spacing.md,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.full,
    backgroundColor: COLORS_LIGHT.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontSize: Typography.fontSizes.lg,
    fontWeight: Typography.fontWeights.bold,
    color: COLORS_LIGHT.text.primary,
  },
  body: {
    marginBottom: Spacing.md,
  },
  bodyContent: {
    gap: Spacing.md,
  },
  intro: {
    fontSize: Typography.fontSizes.base,
    color: COLORS_LIGHT.text.secondary,
    lineHeight: 20,
  },
  itemRow: {
    flexDirection: 'row',
    gap: Spacing.md,
    alignItems: 'flex-start',
  },
  itemIcon: {
    width: 34,
    height: 34,
    borderRadius: BorderRadius.md,
    backgroundColor: COLORS_LIGHT.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  itemText: {
    flex: 1,
    gap: 2,
  },
  itemTitle: {
    fontSize: Typography.fontSizes.base,
    fontWeight: Typography.fontWeights.semibold,
    color: COLORS_LIGHT.text.primary,
  },
  itemDesc: {
    fontSize: Typography.fontSizes.sm,
    color: COLORS_LIGHT.text.secondary,
    lineHeight: 18,
  },
  retentionBox: {
    backgroundColor: COLORS_LIGHT.background,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: COLORS_LIGHT.border,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  retentionTitle: {
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.semibold,
    color: COLORS_LIGHT.primaryDark,
  },
  retentionText: {
    fontSize: Typography.fontSizes.sm,
    color: COLORS_LIGHT.text.secondary,
    lineHeight: 18,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  actionButton: {
    flex: 1,
  },
});
