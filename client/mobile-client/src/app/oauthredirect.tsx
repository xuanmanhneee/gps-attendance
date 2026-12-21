import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/app-text';

export default function OAuthRedirectScreen() {
  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" />
      <Text>Đang hoàn tất đăng nhập Google...</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
});
