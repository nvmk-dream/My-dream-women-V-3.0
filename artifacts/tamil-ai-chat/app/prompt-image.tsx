import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  ImageBackground,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

const BUTTERFLY_BG = require('../assets/images/pastel_butterfly_bg.png');

export default function PromptImageScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <ImageBackground source={BUTTERFLY_BG} style={{ flex: 1 }} resizeMode="cover">
      <SafeAreaView style={s.safe} edges={['left', 'right', 'bottom']}>
        <StatusBar translucent backgroundColor="transparent" barStyle="dark-content" />

        <View style={[s.header, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
            <Text style={s.backTxt}>← Back</Text>
          </TouchableOpacity>
          <Text style={s.headerTitle}>🎨 Image Studio</Text>
          <View style={{ width: 60 }} />
        </View>

        <View style={s.emptyBody} />
      </SafeAreaView>
    </ImageBackground>
  );
}

const s = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255, 255, 255, 0.00)',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.75)',
  },
  backBtn: {
    width: 60,
  },
  backTxt: {
    color: '#1E1B4B',
    fontSize: 15,
    fontWeight: '700',
  },
  headerTitle: {
    color: '#1E1B4B',
    fontSize: 18,
    fontWeight: '800',
  },
  emptyBody: {
    flex: 1,
  },
});
