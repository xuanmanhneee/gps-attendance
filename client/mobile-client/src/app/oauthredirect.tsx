import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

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
