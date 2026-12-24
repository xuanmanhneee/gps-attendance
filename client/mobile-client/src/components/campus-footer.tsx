import { DancingScript_700Bold, useFonts } from '@expo-google-fonts/dancing-script';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef } from 'react';
import {
  Animated,
  ImageBackground,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Text } from '@/components/ui/app-text';
import Svg, { Path } from 'react-native-svg';

const campusBackground = require('../../assets/images/dlu-bg.jpg');
const AnimatedImageBackground =
  Animated.createAnimatedComponent(ImageBackground);

export function CampusFooter() {
  const { width } = useWindowDimensions();
  const [fontsLoaded] = useFonts({ DancingScript_700Bold });
  const imageOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.timing(imageOpacity, {
      toValue: 0.92,
      duration: 1200,
      useNativeDriver: true,
    });

    animation.start();
    return () => animation.stop();
  }, [imageOpacity]);

  return (
    <View pointerEvents="none" style={styles.container}>
      <AnimatedImageBackground
        source={campusBackground}
        style={{
          flex: 1,
          opacity: imageOpacity,
          justifyContent: 'flex-end',
        }}
        imageStyle={styles.image}
        resizeMode="cover"
      >
        {/* 1. Gradient mờ đỉnh: Phủ 55% nửa trên của ảnh */}
        <LinearGradient
          colors={[
            'rgba(247,251,248,1)',
            'rgba(247,251,248,0.7)',
            'rgba(247,251,248,0)',
          ]}
          locations={[0, 0.45, 1]}
          style={styles.fadeOverlay}
        />

        {/* 2. Khối Wave ghim chặt chân ảnh */}
        <View style={styles.waveLayer}>
          <Svg
            width={width}
            height={112}
            viewBox={`0 0 ${width} 112`}
            style={styles.wave}
          >
            {/* Lớp sóng bóng mờ phía sau */}
            <Path
              d={`M0 39 Q ${width * 0.22} 10, ${width * 0.5} 32 T ${width} 22 L${width} 112 L0 112 Z`}
              fill="rgba(23,78,52,0.18)"
            />
            {/* Lớp sóng chính */}
            <Path
              d={`M0 34 Q ${width * 0.22} 5, ${width * 0.5} 27 T ${width} 17 L${width} 112 L0 112 Z`}
              fill="#E9F4ED"
            />
          </Svg>

          {/* 3. Chữ & Gạch chân đường cong */}
          <View style={styles.textWrapper}>
            <Text style={[styles.slogan, fontsLoaded && styles.scriptFont]}>
              Tri thức tạo giá trị
            </Text>
            <Svg
              width={126}
              height={16}
              viewBox="0 0 126 16"
              style={styles.underline}
            >
              <Path
                d="M4 12 C 36 2, 82 2, 122 9"
                stroke="#105236"
                strokeWidth={2.2}
                strokeLinecap="round"
                fill="none"
              />
              <Path
                d="M24 14.5 C 54 7.5, 88 7.5, 112 12"
                stroke="#176B45"
                strokeOpacity={0.45}
                strokeWidth={1.3}
                strokeLinecap="round"
                fill="none"
              />
            </Svg>
          </View>
        </View>
      </AnimatedImageBackground>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 200,
    justifyContent: 'flex-end',
    zIndex: 1,
  },
  image: {
    opacity: 1,
  },
  fadeOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '55%',
    zIndex: 1,
  },
  waveLayer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 112,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 2,
  },
  wave: {
    position: 'absolute',
    bottom: 0,
    left: 0,
  },
  textWrapper: {
    alignItems: 'center',
    marginTop: 24,
    zIndex: 3,
    shadowColor: '#174E34',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 2,
  },
  slogan: {
    color: '#105236',
    fontSize: 22,
    fontStyle: 'italic',
    fontWeight: '700',
  },
  scriptFont: {
    fontFamily: 'DancingScript_700Bold',
    fontStyle: 'normal',
  },
  underline: {
    marginTop: 1,
  },
});
