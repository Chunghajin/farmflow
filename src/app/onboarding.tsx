import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Semantic, Typography, Spacing, Radius, Size } from '../lib/theme';

export default function OnboardingScreen() {
  const router = useRouter();

  const handleStart = async () => {
    await AsyncStorage.setItem('onboarding_done', '1');
    router.replace('/login');
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.center}>
        <Image
          source={require('../../assets/images/logo.png')}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={styles.tagline}>농장을 지키는{'\n'}가장 쉬운 방법</Text>
      </View>

      <View style={styles.bottom}>
        <TouchableOpacity style={styles.btn} onPress={handleStart} activeOpacity={0.85}>
          <Text style={styles.btnText}>시작하기</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Semantic.bgCanvas,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.s6,
    paddingHorizontal: Spacing.s8,
  },
  logo: {
    width: 260,
    height: 174,
  },
  tagline: {
    fontSize: Typography.h2Size,
    fontWeight: '800',
    color: Semantic.colorBrand,
    textAlign: 'center',
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  bottom: {
    paddingHorizontal: Spacing.s5,
    paddingBottom: Spacing.s6,
    paddingTop: Spacing.s4,
  },
  btn: {
    height: Size.hitCta,
    borderRadius: Radius.lg,
    backgroundColor: Semantic.colorBrand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: {
    fontSize: Typography.bodyLgSize,
    fontWeight: '700',
    color: Semantic.fgOnBrand,
    letterSpacing: -0.3,
  },
});
