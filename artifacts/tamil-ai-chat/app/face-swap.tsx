import React, { useCallback, useEffect, useRef } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  ScrollView, StatusBar, Linking, ImageBackground,
  NativeModules, Platform, Alert, AppState,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { trackCloudinaryUpload } from '../services/api';

const BG_IMAGE = require('../assets/images/cloud_spring_bg.png');

type FaceFusionBridge = {
  openFaceFusion?: () => Promise<boolean>;
  consumeCloudSyncTracks?: () => Promise<string>;
};

export default function FaceSwapScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const autoLaunched = useRef(false);

  const openStudio = async () => {
    if (Platform.OS !== 'android') {
      Alert.alert('Android Only', 'FaceFusion Studio runs natively on Android.');
      return;
    }
    const studio = (NativeModules as { FaceFusionStudio?: FaceFusionBridge }).FaceFusionStudio;
    if (!studio?.openFaceFusion) {
      Alert.alert('FaceFusion Studio', 'FaceFusion native module is not available in this build.');
      return;
    }
    try {
      await studio.openFaceFusion();
    } catch (err: any) {
      Alert.alert('FaceFusion Studio', err?.message || 'Could not launch FaceFusion Studio.');
    }
  };

  const syncNativeCloudSaves = useCallback(async () => {
    if (Platform.OS !== 'android') return;
    const studio = (NativeModules as { FaceFusionStudio?: FaceFusionBridge }).FaceFusionStudio;
    if (!studio?.consumeCloudSyncTracks) return;
    try {
      const raw = await studio.consumeCloudSyncTracks();
      const tracks = JSON.parse(raw || '[]');
      if (!Array.isArray(tracks) || tracks.length === 0) return;
      for (const t of tracks) {
        const folder = typeof t?.folder === 'string' ? t.folder : '';
        const publicId = typeof t?.public_id === 'string' ? t.public_id : '';
        const url = typeof t?.url === 'string' ? t.url : '';
        const charId = typeof t?.charId === 'string' ? t.charId : '';
        const styleId = typeof t?.styleId === 'string' ? t.styleId : '';
        if (!folder || !publicId || !url) continue;
        trackCloudinaryUpload(folder, publicId, url).catch(() => {});
        if (charId) {
          const cacheKey = charId === 'common'
            ? 'cloud_photos_common'
            : `cloud_photos_${charId}_${styleId || 'normal'}`;
          try {
            const existingRaw = await AsyncStorage.getItem(cacheKey);
            const existing = existingRaw ? JSON.parse(existingRaw) : [];
            const list = Array.isArray(existing) ? existing : [];
            if (!list.some((x: any) => x?.public_id === publicId)) {
              await AsyncStorage.setItem(cacheKey, JSON.stringify([{ url, public_id: publicId }, ...list]));
            }
          } catch {}
        }
      }
    } catch {}
  }, []);

  useFocusEffect(
    useCallback(() => {
      syncNativeCloudSaves();
    }, [syncNativeCloudSaves]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        syncNativeCloudSaves();
      }
    });
    return () => sub.remove();
  }, [syncNativeCloudSaves]);

  useEffect(() => {
    if (Platform.OS === 'android' && !autoLaunched.current) {
      autoLaunched.current = true;
      const studio = (NativeModules as { FaceFusionStudio?: FaceFusionBridge }).FaceFusionStudio;
      studio?.openFaceFusion?.().catch(() => {});
    }
  }, []);

  return (
    <ImageBackground source={BG_IMAGE} style={s.bg} resizeMode="cover">
      <SafeAreaView style={s.safe} edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ headerShown: false }} />
        <StatusBar barStyle="dark-content" translucent backgroundColor="transparent" />

        {/* My Dream Women Glass Header */}
        <View style={[s.headerWrap, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
          <View style={s.headerGlass}>
            <TouchableOpacity
              onPress={() => router.back()}
              style={s.backBtn}
              activeOpacity={0.8}
            >
              <MaterialCommunityIcons name="chevron-left" size={26} color="#6B46C1" />
            </TouchableOpacity>
            <View style={s.headerCenter}>
              <Text style={s.headerTitle}>FaceFusion Studio</Text>
              <Text style={s.headerSub}>Offline AI Photo, Video & Live Swap</Text>
            </View>
            <View style={s.headerBadge}>
              <MaterialCommunityIcons name="face-recognition" size={20} color="#9333EA" />
            </View>
          </View>
        </View>

        <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
          {/* Primary Launch Card */}
          <View style={s.heroCard}>
            <View style={s.heroBadgeRow}>
              <View style={s.heroPill}>
                <Text style={s.heroPillTxt}>OFFLINE STUDIO</Text>
              </View>
              <View style={[s.heroPill, s.heroPillPurple]}>
                <Text style={[s.heroPillTxt, s.heroPillTxtPurple]}>UNRESTRICTED</Text>
              </View>
            </View>

            <Text style={s.heroTitle}>FaceFusion Mobile Studio</Text>
            <Text style={s.heroDesc}>
              Photo Swap, Video Swap, Live Real-Time Camera, Multi-Face Assign, Face Editor & Lip Sync — runs offline directly on your phone.
            </Text>

            <TouchableOpacity onPress={openStudio} activeOpacity={0.88} style={s.launchBtnWrap}>
              <LinearGradient
                colors={['#E91E8C', '#9333EA']}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={s.launchBtn}
              >
                <MaterialCommunityIcons name="lightning-bolt" size={22} color="#FFFFFF" />
                <Text style={s.launchBtnTxt}>Open FaceFusion Studio</Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>

          {/* 2 Preserved Alternative Web URLs */}
          <View style={s.altSection}>
            <Text style={s.altSectionHeader}>Alternative Web Face Swap Tools</Text>

            <TouchableOpacity
              style={s.altLinkCard}
              onPress={() => Linking.openURL('https://vidmage.ai/face-swap')}
              activeOpacity={0.8}
            >
              <View style={[s.altIconWrap, { backgroundColor: '#EFF6FF' }]}>
                <MaterialCommunityIcons name="web" size={22} color="#2563EB" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.altLinkTitle}>Alternative: vidmage.ai Face Swap (browser)</Text>
                <Text style={s.altLinkSub}>Free online browser-based face swap</Text>
              </View>
              <MaterialCommunityIcons name="open-in-new" size={18} color="#2563EB" />
            </TouchableOpacity>

            <TouchableOpacity
              style={s.altLinkCard}
              onPress={() => Linking.openURL('https://remaker.ai/features/batche-face-swap/')}
              activeOpacity={0.8}
            >
              <View style={[s.altIconWrap, { backgroundColor: '#F0FDF4' }]}>
                <MaterialCommunityIcons name="layers-outline" size={22} color="#059669" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.altLinkTitle}>Alternative: remaker.ai Batch Face Swap (browser)</Text>
                <Text style={s.altLinkSub}>Batch multi-image face swapping tool</Text>
              </View>
              <MaterialCommunityIcons name="open-in-new" size={18} color="#059669" />
            </TouchableOpacity>
          </View>

          <View style={{ height: 40 }} />
        </ScrollView>
      </SafeAreaView>
    </ImageBackground>
  );
}

const s = StyleSheet.create({
  bg: { flex: 1 },
  safe: { flex: 1 },
  headerWrap: {
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  headerGlass: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 24,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.96)',
    shadowColor: '#6B46C1',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 5,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#EDE9FE',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerCenter: {
    flex: 1,
    paddingHorizontal: 12,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#18204E',
    letterSpacing: -0.3,
  },
  headerSub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#9333EA',
    marginTop: 1,
  },
  headerBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F3E8FF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  scroll: {
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 30,
  },
  heroCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderRadius: 24,
    padding: 18,
    marginBottom: 18,
    borderWidth: 1.5,
    borderColor: '#FBCFE8',
    shadowColor: '#E91E8C',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 14,
    elevation: 6,
  },
  heroBadgeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  heroPill: {
    backgroundColor: '#FCE7F3',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  heroPillTxt: {
    fontSize: 10,
    fontWeight: '800',
    color: '#BE185D',
    letterSpacing: 0.6,
  },
  heroPillPurple: {
    backgroundColor: '#F3E8FF',
  },
  heroPillTxtPurple: {
    color: '#6B21A8',
  },
  heroTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#18204E',
    marginBottom: 6,
  },
  heroDesc: {
    fontSize: 13,
    lineHeight: 19,
    color: '#5B4B8A',
    marginBottom: 16,
  },
  launchBtnWrap: {
    borderRadius: 18,
    overflow: 'hidden',
  },
  launchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
  },
  launchBtnTxt: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  altSection: {
    gap: 10,
  },
  altSectionHeader: {
    fontSize: 13,
    fontWeight: '800',
    color: '#18204E',
    marginBottom: 2,
    paddingLeft: 4,
  },
  altLinkCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.95)',
    shadowColor: '#1E293B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 3,
  },
  altIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
  },
  altLinkTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#18204E',
  },
  altLinkSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
});
