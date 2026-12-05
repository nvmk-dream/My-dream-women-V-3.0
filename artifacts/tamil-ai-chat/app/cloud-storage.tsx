import React, { useState, useEffect, useCallback, useRef } from 'react';
import * as Clipboard from 'expo-clipboard';
import {
  View, Text, TouchableOpacity, StyleSheet, FlatList, Platform,
  Image, Modal, Dimensions, ActivityIndicator,
  Alert, RefreshControl, TextInput, StatusBar, Linking,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import { uploadToCloudinary, uploadUriToCloudinary, listCloudinaryImages, listCloudinaryVideos, listCloudinaryBackups, deleteFromCloudinary, trackCloudinaryUpload, getCloudinaryUsage, isDisplayableCloudImage, getCloudinaryThumbUrl, CloudinaryBackup, CloudinaryUsage } from '../services/api';
import { ALL_PERSONAS } from '../constants/personas';
import { Ionicons } from '@expo/vector-icons';
import { cloudTheme as ct } from '../constants/cloud-theme';

const { width } = Dimensions.get('window');
const THUMB = Math.floor((width - 8) / 3);
const LOCAL_KEY = 'my_girls_cloud_images';
const LOCAL_VIDEO_KEY = 'my_girls_cloud_videos';
const LOCAL_ZIP_KEY = 'my_girls_cloud_zips';
// Search the whole Projects tree so Apk zip and other sub-folders appear.
const ZIP_FOLDER = 'my-girls/storage/projects';

export interface CloudImage {
  url: string;
  public_id: string;
  category: string;
  createdAt: number;
  width?: number;
  height?: number;
}

export interface CloudVideo {
  url: string;
  public_id: string;
  personaName: string;
  createdAt: number;
  format?: string;
}

export async function saveCloudImage(img: CloudImage) {
  try {
    const existing = await AsyncStorage.getItem(LOCAL_KEY);
    const list: CloudImage[] = existing ? JSON.parse(existing) : [];
    const alreadyExists = list.some(i => i.public_id === img.public_id);
    if (!alreadyExists) {
      list.unshift(img);
      await AsyncStorage.setItem(LOCAL_KEY, JSON.stringify(list.slice(0, 300)));
    }
  } catch {}
}

export async function saveGeneratedImageToCloud(
  b64_json: string,
  mimeType: string,
  category: string = 'ai',
): Promise<CloudImage | null> {
  try {
    const folder = category === 'ai' ? 'my-girls' : `my-girls/${category}`;
    const result = await uploadToCloudinary(b64_json, mimeType, folder);
    const img: CloudImage = {
      url: result.url,
      public_id: result.public_id,
      category,
      createdAt: Date.now(),
      width: result.width,
      height: result.height,
    };
    await saveCloudImage(img);
    // Keep the folder index available when the API/Cloudinary Admin endpoint
    // is sleeping; listCloudinaryImages uses this metadata as a fallback.
    await trackCloudinaryUpload(folder, result.public_id, result.url);
    return img;
  } catch {
    return null;
  }
}

const CATEGORIES = [
  { key: 'all',      label: 'All',       icon: 'images-outline' },
  { key: 'ai',       label: 'AI',        icon: 'sparkles-outline' },
  { key: 'avatars',  label: 'Avatars',   icon: 'person-circle-outline' },
  { key: 'faceswap', label: 'Face Swap', icon: 'people-outline' },
  { key: 'group',    label: 'Group',     icon: 'people-circle-outline' },
  { key: 'videos',   label: 'Videos',    icon: 'videocam-outline' },
  { key: 'app-icon', label: 'App Icon',  icon: 'aperture-outline' },
  { key: 'zips',     label: 'ZIP Files', icon: 'archive-outline' },
];

const APP_ICON_KEY = 'my_girls_app_icons';
const CLOUD_SECRETS_KEY = 'my_girls_cloud_secrets';

const CloudThumbTile = React.memo(function CloudThumbTile({
  img,
  isSel,
  onPress,
  onLongPress,
}: {
  img: CloudImage;
  isSel: boolean;
  onPress: (item: CloudImage) => void;
  onLongPress: (id: string) => void;
}) {
  const [useOriginal, setUseOriginal] = useState(false);
  const uri = useOriginal ? img.url : getCloudinaryThumbUrl(img.url, 300);
  return (
    <TouchableOpacity
      onPress={() => onPress(img)}
      onLongPress={() => onLongPress(img.public_id)}
      activeOpacity={0.85}
      style={styles.thumbWrap}
    >
      <Image
        source={{ uri }}
        style={[styles.thumb, isSel && { opacity: 0.6 }]}
        resizeMode="cover"
        fadeDuration={120}
        onError={() => {
          if (!useOriginal) setUseOriginal(true);
        }}
      />
      {isSel && (
        <View style={styles.thumbCheck}>
          <Ionicons name="checkmark" size={20} color={ct.text} />
        </View>
      )}
    </TouchableOpacity>
  );
});

export default function CloudStorageScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [images, setImages] = useState<CloudImage[]>([]);
  const [activeCategory, setActiveCategory] = useState('all');
  const [cloudUsage, setCloudUsage] = useState<CloudinaryUsage | null>(null);
  const [usageError, setUsageError] = useState<string | null>(null);
  const [loadingUsage, setLoadingUsage] = useState(false);

  const fetchCloudUsage = useCallback(async (force: boolean = false) => {
    setLoadingUsage(true);
    try {
      const res = await getCloudinaryUsage(force);
      if (res?.data) {
        setCloudUsage(res.data);
        setUsageError(res.data.stale && res.error ? res.error : null);
      } else {
        setUsageError(res?.error || 'Could not load usage');
      }
    } catch (e: any) {
      setUsageError(String(e?.message || e));
    } finally {
      setLoadingUsage(false);
    }
  }, []);
  const [preview, setPreview] = useState<CloudImage | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchingCloud, setFetchingCloud] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleteConfirm, setDeleteConfirm] = useState<CloudImage | null>(null);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [appIcons, setAppIcons] = useState<CloudImage[]>([]);
  const [zipFiles, setZipFiles] = useState<CloudinaryBackup[]>([]);
  const [uploadingZip, setUploadingZip] = useState(false);

  // Video states
  const [videos, setVideos] = useState<CloudVideo[]>([]);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [selectedPersona, setSelectedPersona] = useState('');
  const [selectedVideoPersona, setSelectedVideoPersona] = useState<string | null>(null);
  const [loadingVideos, setLoadingVideos] = useState(false);

  const [secretsModal, setSecretsModal] = useState(false);
  const [cloudName, setCloudName] = useState('');
  const [cloudApiKey, setCloudApiKey] = useState('');
  const [cloudApiSecret, setCloudApiSecret] = useState('');
  const [secretsSaved, setSecretsSaved] = useState(false);
  const [savingSecrets, setSavingSecrets] = useState(false);

  const loadLocalImages = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem(LOCAL_KEY);
      const parsed: CloudImage[] = raw ? JSON.parse(raw) : [];
      const list = parsed.filter(item => isDisplayableCloudImage(item));
      if (list.length !== parsed.length) {
        AsyncStorage.setItem(LOCAL_KEY, JSON.stringify(list.slice(0, 300))).catch(() => {});
      }
      setImages(list);
    } catch {}
    try {
      const raw2 = await AsyncStorage.getItem(APP_ICON_KEY);
      const icons: CloudImage[] = raw2 ? JSON.parse(raw2) : [];
      setAppIcons(icons);
    } catch {}
    try {
      const raw3 = await AsyncStorage.getItem(CLOUD_SECRETS_KEY);
      if (raw3) {
        const s = JSON.parse(raw3);
        if (s.cloudName) setCloudName(s.cloudName);
        if (s.cloudApiKey) setCloudApiKey(s.cloudApiKey);
        if (s.cloudApiSecret) setCloudApiSecret(s.cloudApiSecret);
        setSecretsSaved(!!(s.cloudName && s.cloudApiKey && s.cloudApiSecret));
      }
    } catch {}
    try {
      const rawZ = await AsyncStorage.getItem(LOCAL_ZIP_KEY);
      const localZips: CloudinaryBackup[] = rawZ ? JSON.parse(rawZ) : [];
      const cloudZips = await listCloudinaryBackups(ZIP_FOLDER);
      const mergedZips = [...localZips, ...cloudZips].filter((z, i, a) => z?.public_id && a.findIndex(x => x.public_id === z.public_id) === i);
      setZipFiles(mergedZips);
      await AsyncStorage.setItem(LOCAL_ZIP_KEY, JSON.stringify(mergedZips));
    } catch {}
    try {
      const rawV = await AsyncStorage.getItem(LOCAL_VIDEO_KEY);
      const vlist: CloudVideo[] = rawV ? JSON.parse(rawV) : [];
      setVideos(vlist);
    } catch {}
    setLoading(false);
    setRefreshing(false);
  }, []);

  const saveSecrets = useCallback(async () => {
    if (!cloudName.trim() || !cloudApiKey.trim() || !cloudApiSecret.trim()) {
      Alert.alert('பிழை', 'மூன்று fields-உம் fill பண்ணுங்க');
      return;
    }
    setSavingSecrets(true);
    try {
      await AsyncStorage.setItem(CLOUD_SECRETS_KEY, JSON.stringify({
        cloudName: cloudName.trim(),
        cloudApiKey: cloudApiKey.trim(),
        cloudApiSecret: cloudApiSecret.trim(),
      }));
      setSecretsSaved(true);
      setSecretsModal(false);
      Alert.alert('Saved!', 'Cloud secrets securely saved ஆனது!');
    } catch {
      Alert.alert('பிழை', 'Save பண்ண முடியல');
    } finally {
      setSavingSecrets(false);
    }
  }, [cloudName, cloudApiKey, cloudApiSecret]);

  const clearSecrets = useCallback(async () => {
    await AsyncStorage.removeItem(CLOUD_SECRETS_KEY);
    setCloudName(''); setCloudApiKey(''); setCloudApiSecret('');
    setSecretsSaved(false);
    setSecretsModal(false);
    Alert.alert('Cleared', 'Cloud secrets delete ஆனது');
  }, []);

  const uploadAppIcon = useCallback(async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: 'image/*',
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    setUploadingIcon(true);
    try {
      const data = await uploadUriToCloudinary(asset.uri, 'image/jpeg', 'my-girls/app-icon');
      const newIcon: CloudImage = {
        url: data.url,
        public_id: data.public_id,
        category: 'app-icon',
        createdAt: Date.now(),
        width: data.width,
        height: data.height,
      };
      const existing = await AsyncStorage.getItem(APP_ICON_KEY);
      const list: CloudImage[] = existing ? JSON.parse(existing) : [];
      list.unshift(newIcon);
      await AsyncStorage.setItem(APP_ICON_KEY, JSON.stringify(list.slice(0, 10)));
      setAppIcons(list.slice(0, 10));
      Alert.alert('Upload ஆச்சு!', 'App Icon Cloudinary-ல் save ஆனது.\nAPK build trigger பண்ணினா புது icon-ஓட APK கிடைக்கும்!');
    } catch (e: any) {
      Alert.alert('Upload பிழை', e?.message || 'மீண்டும் try பண்ணுங்க');
    } finally {
      setUploadingIcon(false);
    }
  }, []);

  const deleteAppIcon = useCallback(async (icon: CloudImage) => {
    setDeleteConfirm(null);
    try { await deleteFromCloudinary(icon.public_id); } catch {}
    const existing = await AsyncStorage.getItem(APP_ICON_KEY);
    const list: CloudImage[] = existing ? JSON.parse(existing) : [];
    const updated = list.filter(i => i.public_id !== icon.public_id);
    await AsyncStorage.setItem(APP_ICON_KEY, JSON.stringify(updated));
    setAppIcons(updated);
    setPreview(null);
  }, []);

  // ── Video Upload ─────────────────────────────────────────────
  const uploadVideo = useCallback(async () => {
    if (!selectedPersona) {
      Alert.alert('Persona தேர்வு', 'முதலில் ஒரு girl-ஐ தேர்வு செய்யுங்கள்!');
      return;
    }
    const result = await DocumentPicker.getDocumentAsync({
      type: 'video/*',
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const folder = `my-girls/videos/${selectedPersona.toLowerCase()}`;
    setUploadingVideo(true);
    try {
      const data = await uploadUriToCloudinary(asset.uri, 'video/mp4', folder);
      const newVid: CloudVideo = {
        url: data.url,
        public_id: data.public_id,
        personaName: selectedPersona,
        createdAt: Date.now(),
        format: 'mp4',
      };
      const existing = await AsyncStorage.getItem(LOCAL_VIDEO_KEY);
      const list: CloudVideo[] = existing ? JSON.parse(existing) : [];
      list.unshift(newVid);
      await AsyncStorage.setItem(LOCAL_VIDEO_KEY, JSON.stringify(list.slice(0, 100)));
      setVideos(list.slice(0, 100));
      Alert.alert(
        'Video Upload ஆச்சு!',
        `"${selectedPersona}" folder-ல் save ஆனது!\n\nChat-ல் "video வேணும்" என்று type பண்ணினா இந்த video வரும்!`,
      );
    } catch (e: any) {
      Alert.alert('Upload பிழை', e?.message || 'Video upload முடியல. மீண்டும் try பண்ணுங்க');
    } finally {
      setUploadingVideo(false);
    }
  }, [selectedPersona]);

  // ── ZIP / project backup upload (separate from image/video upload) ──
  const uploadZip = useCallback(async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    setUploadingZip(true);
    try {
      const data = await uploadUriToCloudinary(asset.uri, 'application/zip', ZIP_FOLDER);
      const zip: CloudinaryBackup = {
        url: data.url,
        public_id: data.public_id,
        fileName: asset.name || data.public_id.split('/').pop() || 'backup.zip',
        backupDate: new Date().toISOString(),
        format: 'zip',
      };
      const updated = [zip, ...zipFiles.filter(z => z.public_id !== zip.public_id)];
      setZipFiles(updated);
      await AsyncStorage.setItem(LOCAL_ZIP_KEY, JSON.stringify(updated));
      Alert.alert('ZIP Upload ஆச்சு!', 'Projects folder-ல் save ஆனது.\n\n' + zip.fileName);
    } catch (e: any) {
      Alert.alert('ZIP Upload பிழை', e?.message || 'ZIP upload முடியல. மீண்டும் try பண்ணுங்க');
    } finally {
      setUploadingZip(false);
    }
  }, [zipFiles]);

  // ── Sync videos from cloud ───────────────────────────────────
  const syncVideos = useCallback(async () => {
    setLoadingVideos(true);
    try {
      const allPersonaNames = ALL_PERSONAS.map((p: any) => p.name);
      let allVideos: CloudVideo[] = [];
      for (const name of allPersonaNames) {
        try {
          const vids = await listCloudinaryVideos(name);
          for (const v of vids) {
            allVideos.push({
              url: v.url,
              public_id: v.public_id,
              personaName: name,
              createdAt: Date.now(),
              format: v.format || 'mp4',
            });
          }
        } catch {}
      }
      await AsyncStorage.setItem(LOCAL_VIDEO_KEY, JSON.stringify(allVideos.slice(0, 100)));
      setVideos(allVideos);
      Alert.alert('Sync ஆச்சு!', `${allVideos.length} videos found!`);
    } catch (e: any) {
      Alert.alert('Sync பிழை', e?.message || 'Video sync முடியல');
    } finally {
      setLoadingVideos(false);
    }
  }, []);

  const deleteVideo = useCallback(async (vid: CloudVideo) => {
    try { await deleteFromCloudinary(vid.public_id); } catch {}
    const existing = await AsyncStorage.getItem(LOCAL_VIDEO_KEY);
    const list: CloudVideo[] = existing ? JSON.parse(existing) : [];
    const updated = list.filter(v => v.public_id !== vid.public_id);
    await AsyncStorage.setItem(LOCAL_VIDEO_KEY, JSON.stringify(updated));
    setVideos(updated);
  }, []);

  const syncFromCloud = useCallback(async () => {
    setFetchingCloud(true);
    try {
      const [cloudImgs, avatarImgs] = await Promise.all([
        listCloudinaryImages('my-girls'),
        listCloudinaryImages('my-girls/avatars').catch(() => []),
      ]);
      const local = await AsyncStorage.getItem(LOCAL_KEY);
      const localList: CloudImage[] = local ? JSON.parse(local) : [];

      const merged = localList.filter(item => isDisplayableCloudImage(item));
      const seen = new Set(merged.map(i => i.public_id));
      for (const av of avatarImgs) {
        if (!isDisplayableCloudImage(av as any)) continue;
        if (!seen.has(av.public_id)) {
          seen.add(av.public_id);
          merged.push({
            url: av.url,
            public_id: av.public_id,
            category: 'avatars',
            createdAt: Date.now(),
          });
        }
      }
      for (const ci of cloudImgs) {
        if (!isDisplayableCloudImage(ci as any)) continue;
        if (!seen.has(ci.public_id)) {
          seen.add(ci.public_id);
          const isAv = ci.public_id.includes('/avatars/') || ci.public_id.startsWith('my-girls/avatars');
          merged.push({
            url: ci.url,
            public_id: ci.public_id,
            category: isAv ? 'avatars' : 'ai',
            createdAt: Date.now(),
          });
        }
      }
      merged.sort((a, b) => b.createdAt - a.createdAt);
      await AsyncStorage.setItem(LOCAL_KEY, JSON.stringify(merged.slice(0, 300)));
      setImages(merged);
    } catch (e: any) {
      const errMsg = e?.message || '';
      const isServer = errMsg.includes('fetch') || errMsg.includes('network') || errMsg.includes('connect') || errMsg.includes('timeout');
      if (isServer) {
        Alert.alert(
          'Server Wake ஆகுது',
          `Render server sleep mode-ல் இருக்கு.\n\n⏳ 30-60 seconds காத்திரு, பிறகு Retry பண்ணு.\n\nSettings → Custom Server URL-ல் வேற server set பண்ணலாம்.`,
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Retry (30s)', onPress: () => setTimeout(() => syncFromCloud(), 30000) },
          ]
        );
      } else {
        Alert.alert('Sync பிழை', errMsg || 'Cloud sync வேலை செய்யல');
      }
    } finally {
      setFetchingCloud(false);
    }
  }, []);

  useEffect(() => {
    loadLocalImages();
    fetchCloudUsage(false);
  }, []);

  const filtered = activeCategory === 'all'
    ? images
    : images.filter(img => img.category === activeCategory);

  const removeFromState = async (ids: string[]) => {
    const idSet = new Set(ids);
    const raw = await AsyncStorage.getItem(LOCAL_KEY);
    const list: CloudImage[] = raw ? JSON.parse(raw) : [];
    const updated = list.filter(i => !idSet.has(i.public_id));
    await AsyncStorage.setItem(LOCAL_KEY, JSON.stringify(updated));
    setImages(updated);
    setPreview(null);
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  const doDeleteImage = async (img: CloudImage) => {
    setDeleteConfirm(null);
    try { await deleteFromCloudinary(img.public_id); } catch {}
    await removeFromState([img.public_id]);
  };

  const deleteImage = (img: CloudImage) => {
    setDeleteConfirm(img);
  };

  const deleteSelected = async () => {
    const ids = [...selectedIds];
    exitSelectionMode();
    for (const id of ids) { try { await deleteFromCloudinary(id); } catch {} }
    await removeFromState(ids);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const enterSelectionMode = (id: string) => {
    setSelectionMode(true);
    setSelectedIds(new Set([id]));
  };

  const exitSelectionMode = () => { setSelectionMode(false); setSelectedIds(new Set()); };

  const categoryCounts = CATEGORIES.map(c => ({
    ...c,
    count: c.key === 'all'
      ? images.length
      : c.key === 'app-icon'
        ? appIcons.length
        : c.key === 'videos'
          ? videos.length
          : c.key === 'zips'
            ? zipFiles.length
            : images.filter(i => i.category === c.key).length,
  }));

  const femalePersonas = ALL_PERSONAS.filter((p: any) => p.gender === 'female');

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <StatusBar translucent backgroundColor="transparent" barStyle="light-content" />
      <Stack.Screen options={{ headerShown: false }} />

      <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <View style={styles.headerLeft}>
          <Ionicons name="cloud-outline" size={25} color={ct.cyan} />
          <Text style={styles.headerTitle}>My Cloud</Text>
        </View>
        <View style={styles.headerRight}>
          <TouchableOpacity style={styles.syncBtn} onPress={syncFromCloud} disabled={fetchingCloud}>
            {fetchingCloud
              ? <ActivityIndicator color={ct.text} size="small" />
              : <View style={styles.iconLabel}><Ionicons name="sync-outline" size={16} color={ct.background} /><Text style={styles.syncBtnTxt}>Sync</Text></View>
            }
          </TouchableOpacity>
          <TouchableOpacity style={styles.secretBtn} onPress={() => setSecretsModal(true)}>
            <Ionicons name={secretsSaved ? 'lock-closed-outline' : 'lock-open-outline'} size={19} color={ct.gold} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => router.push('/settings')}>
            <Ionicons name="settings-outline" size={22} color={ct.gold} />
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        style={styles.scroll}
        data={
          activeCategory !== 'videos' &&
          activeCategory !== 'zips' &&
          activeCategory !== 'app-icon' &&
          !loading
            ? filtered
            : []
        }
        keyExtractor={(item) => item.public_id}
        numColumns={3}
        columnWrapperStyle={styles.gridRow}
        contentContainerStyle={{ paddingBottom: 40 }}
        initialNumToRender={18}
        maxToRenderPerBatch={18}
        windowSize={5}
        updateCellsBatchingPeriod={40}
        removeClippedSubviews={Platform.OS === 'android'}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); loadLocalImages(); fetchCloudUsage(true); }}
            tintColor={ct.cyan}
          />
        }
        renderItem={({ item }) => (
          <CloudThumbTile
            img={item}
            isSel={selectedIds.has(item.public_id)}
            onPress={(it) => (selectionMode ? toggleSelect(it.public_id) : setPreview(it))}
            onLongPress={(id) => enterSelectionMode(id)}
          />
        )}
        ListHeaderComponent={
          <>
        {/* Live Cloudinary Usage Card */}
        <View style={styles.usageCard}>
          <View style={styles.usageHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="speedometer-outline" size={18} color={ct.cyan} />
              <Text style={styles.usageTitle}>Cloudinary Usage</Text>
              {cloudUsage && (
                <View style={styles.usagePlanBadge}>
                  <Text style={styles.usagePlanTxt}>{cloudUsage.plan}</Text>
                </View>
              )}
              {cloudUsage?.stale && (
                <Text style={styles.usageStaleTxt}>(cached)</Text>
              )}
            </View>
            <TouchableOpacity
              onPress={() => fetchCloudUsage(true)}
              disabled={loadingUsage}
              style={styles.usageRefreshBtn}
              accessibilityLabel="Refresh Cloudinary Usage"
            >
              {loadingUsage ? (
                <ActivityIndicator size="small" color={ct.cyan} />
              ) : (
                <Ionicons name="refresh-outline" size={16} color={ct.cyan} />
              )}
            </TouchableOpacity>
          </View>
          {cloudUsage ? (() => {
            const pct = Math.max(0, Math.min(100, cloudUsage.credits.usedPercent));
            const barColor = pct >= 90 ? '#EF4444' : pct >= 70 ? ct.gold : ct.cyan;
            const remaining = Math.max(0, cloudUsage.credits.limit - cloudUsage.credits.usage);
            return (
              <>
                <View style={styles.usageGbSummaryRow}>
                  <View style={styles.usageGbPill}>
                    <Text style={styles.usageGbLbl}>TOTAL</Text>
                    <Text style={styles.usageGbVal}>{cloudUsage.credits.limit.toFixed(0)} GB</Text>
                  </View>
                  <View style={styles.usageGbPill}>
                    <Text style={styles.usageGbLbl}>USED</Text>
                    <Text style={[styles.usageGbVal, { color: barColor }]}>{cloudUsage.credits.usage.toFixed(2)} GB</Text>
                  </View>
                  <View style={styles.usageGbPill}>
                    <Text style={styles.usageGbLbl}>BALANCE</Text>
                    <Text style={[styles.usageGbVal, { color: '#22C55E' }]}>{remaining.toFixed(2)} GB</Text>
                  </View>
                </View>
                <View style={styles.usageBarRow}>
                  <Text style={styles.usageCreditsTxt}>
                    {cloudUsage.credits.usage.toFixed(2)} / {cloudUsage.credits.limit} Credits (1 cr = 1 GB)
                  </Text>
                  <Text style={[styles.usagePctTxt, { color: barColor }]}>
                    {pct.toFixed(1)}% used
                  </Text>
                </View>
                <View style={styles.usageTrack}>
                  <View style={[styles.usageFill, { width: `${Math.max(pct, pct > 0 ? 2 : 0)}%`, backgroundColor: barColor }]} />
                </View>
                <View style={styles.usageStatsRow}>
                  <View style={styles.usageStatBox}>
                    <Text style={styles.usageStatVal}>{cloudUsage.storage.gb.toFixed(2)} GB</Text>
                    <Text style={styles.usageStatLbl}>Storage</Text>
                  </View>
                  <View style={styles.usageStatBox}>
                    <Text style={styles.usageStatVal}>{cloudUsage.bandwidth.gb.toFixed(2)} GB</Text>
                    <Text style={styles.usageStatLbl}>Bandwidth</Text>
                  </View>
                  <View style={styles.usageStatBox}>
                    <Text style={styles.usageStatVal}>{cloudUsage.transformations.usage.toLocaleString()}</Text>
                    <Text style={styles.usageStatLbl}>Transforms</Text>
                  </View>
                  <View style={styles.usageStatBox}>
                    <Text style={styles.usageStatVal}>{cloudUsage.resources.toLocaleString()}</Text>
                    <Text style={styles.usageStatLbl}>Files</Text>
                  </View>
                </View>
              </>
            );
          })() : (
            <Text style={styles.usageEmptyTxt}>
              {loadingUsage
                ? 'Live Cloudinary usage loading...'
                : `Usage load ஆகல${usageError ? ` (${usageError})` : ''} — Refresh button தட்டுங்க.`}
            </Text>
          )}
        </View>

        {/* Cloud Secrets Card */}
        <View style={styles.secretsCard}>
          <View style={styles.secretsCardHeader}>
            <Text style={styles.secretsCardTitle}>
              Cloud Secrets
            </Text>
            <TouchableOpacity style={styles.secretsEditBtn} onPress={() => setSecretsModal(true)}>
              <Text style={styles.secretsEditTxt}>{secretsSaved ? 'Edit' : '+ Add'}</Text>
            </TouchableOpacity>
          </View>

          {secretsSaved ? (
            <View style={styles.secretsChips}>
              <TouchableOpacity
                style={styles.secretChip}
                onPress={async () => { await Clipboard.setStringAsync(cloudName); Alert.alert('Copied', 'Cloud Name copied!'); }}
                activeOpacity={0.7}
              >
                <Ionicons name="cloud-outline" size={19} color={ct.cyan} style={styles.secretChipIcon} />
                <View style={styles.secretChipInfo}>
                  <Text style={styles.secretChipLabel}>CLOUD NAME</Text>
                  <Text style={styles.secretChipValue}>{cloudName}</Text>
                </View>
                <Ionicons name="copy-outline" size={18} color={ct.gold} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.secretChip}
                onPress={async () => { await Clipboard.setStringAsync(cloudApiKey); Alert.alert('Copied', 'API Key copied!'); }}
                activeOpacity={0.7}
              >
                <Ionicons name="key-outline" size={19} color={ct.gold} style={styles.secretChipIcon} />
                <View style={styles.secretChipInfo}>
                  <Text style={styles.secretChipLabel}>API KEY</Text>
                  <Text style={styles.secretChipValue}>{cloudApiKey.slice(0, 6)}{'●'.repeat(Math.max(0, cloudApiKey.length - 6))}</Text>
                </View>
                <Ionicons name="copy-outline" size={18} color={ct.gold} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.secretChip}
                onPress={async () => { await Clipboard.setStringAsync(cloudApiSecret); Alert.alert('Copied', 'API Secret copied!'); }}
                activeOpacity={0.7}
              >
                <Ionicons name="lock-closed-outline" size={19} color={ct.cyan} style={styles.secretChipIcon} />
                <View style={styles.secretChipInfo}>
                  <Text style={styles.secretChipLabel}>API SECRET</Text>
                  <Text style={styles.secretChipValue}>{'●'.repeat(Math.min(cloudApiSecret.length, 20))}</Text>
                </View>
                <Ionicons name="copy-outline" size={18} color={ct.gold} />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity style={styles.secretsEmptyBtn} onPress={() => setSecretsModal(true)}>
              <Text style={styles.secretsEmptyTxt}>Tap to add Cloudinary credentials</Text>
            </TouchableOpacity>
          )}
        </View>

        <Text style={styles.sectionLabel}>STORAGE</Text>

        <View style={styles.catWrap}>
          {categoryCounts.map(cat => (
            <TouchableOpacity
              key={cat.key}
              style={[styles.catCard, activeCategory === cat.key && styles.catCardActive]}
              onPress={() => setActiveCategory(cat.key)}
            >
              <Ionicons name={cat.icon as any} size={24} color={activeCategory === cat.key ? ct.gold : ct.cyan} style={styles.catIcon} />
              <Text style={[styles.catLabel, activeCategory === cat.key && styles.catLabelActive]}>
                {cat.label}
              </Text>
              {cat.count > 0 && (
                <View style={styles.catBadge}>
                  <Text style={styles.catBadgeText}>{cat.count}</Text>
                </View>
              )}
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.storageInfo}>
          <Text style={styles.storageTitle}>
            {activeCategory === 'videos' ? 'Videos — my-girls/videos/' : 'Cloudinary — my-girls folder'}
          </Text>
          <Text style={styles.storageCount}>
            {activeCategory === 'videos' ? `${videos.length} videos` : `${images.length} images`}
          </Text>
        </View>

        {/* ── VIDEO TAB ─────────────────────────────────────────── */}
        {activeCategory === 'videos' ? (
          <View style={styles.videoSection}>
            {selectedVideoPersona ? (
              /* ── Subfolder view for selected character ── */
              <View>
                {/* Header with back button */}
                <View style={styles.subfolderHeader}>
                  <TouchableOpacity style={styles.backBtn} onPress={() => setSelectedVideoPersona(null)}>
                    <Text style={styles.backBtnTxt}>← Back</Text>
                  </TouchableOpacity>
                  <View style={styles.subfolderTitleWrap}>
                    <Text style={styles.subfolderTitle}>
                      {selectedVideoPersona}
                    </Text>
                    <Text style={styles.subfolderPath}>
                      my-girls/videos/{selectedVideoPersona.toLowerCase()}/
                    </Text>
                  </View>
                </View>

                {/* Upload button */}
                <TouchableOpacity
                  style={[styles.videoUploadBtn, uploadingVideo && { opacity: 0.5 }]}
                  onPress={() => { setSelectedPersona(selectedVideoPersona); uploadVideo(); }}
                  disabled={uploadingVideo}
                >
                  {uploadingVideo
                    ? <ActivityIndicator color={ct.text} size="small" />
                    : <Text style={styles.videoUploadBtnTxt}>Video Upload பண்ணுங்கள்</Text>
                  }
                </TouchableOpacity>

                {/* Sync button */}
                <TouchableOpacity
                  style={[styles.syncVideosBtn, loadingVideos && { opacity: 0.6 }]}
                  onPress={syncVideos}
                  disabled={loadingVideos}
                >
                  {loadingVideos
                    ? <ActivityIndicator color={ct.cyan} size="small" />
                    : <Text style={styles.syncVideosBtnTxt}>Cloud Sync</Text>
                  }
                </TouchableOpacity>

                {/* Video list for this character */}
                {videos.filter(v => v.personaName === selectedVideoPersona).length === 0 ? (
                  <View style={styles.videoEmpty}>
                    <Ionicons name="videocam-outline" size={44} color={ct.cyan} />
                    <Text style={styles.videoEmptyTitle}>Video இல்லை</Text>
                    <Text style={styles.videoEmptyHint}>
                      மேலே Upload பண்ணுங்கள்{'\n'}அல்லது Cloud Sync பண்ணுங்கள்
                    </Text>
                  </View>
                ) : (
                  <View style={styles.videoList}>
                    {videos.filter(v => v.personaName === selectedVideoPersona).map((vid) => (
                      <View key={vid.public_id} style={styles.videoItem}>
                        <View style={styles.videoItemLeft}>
                          <Ionicons name="videocam-outline" size={25} color={ct.cyan} style={styles.videoItemIcon} />
                          <View style={styles.videoItemInfo}>
                            <Text style={styles.videoItemPersona} numberOfLines={1}>
                              {vid.public_id.split('/').pop()}
                            </Text>
                            <Text style={styles.videoItemDate}>
                              {new Date(vid.createdAt).toLocaleDateString('ta-IN')} · {vid.format || 'mp4'}
                            </Text>
                          </View>
                        </View>
                        <View style={styles.videoItemBtns}>
                          <TouchableOpacity
                            style={styles.videoPlayBtn}
                            onPress={() => Linking.openURL(vid.url)}
                          >
                            <Text style={styles.videoPlayBtnTxt}>▶</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.videoDeleteBtn}
                            onPress={() =>
                              Alert.alert('Delete?', 'Video delete பண்ணட்டுமா?', [
                                { text: 'Cancel', style: 'cancel' },
                                { text: 'Delete', style: 'destructive', onPress: () => deleteVideo(vid) },
                              ])
                            }
                          >
                            <Ionicons name="trash-outline" size={18} color={ct.gold} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            ) : (
              /* ── Character grid view ── */
              <View>
                <Text style={styles.videoGridTitle}>Girl தேர்வு செய்யுங்கள்</Text>
                <Text style={styles.videoGridHint}>
                  Girl card-ஐ tap பண்ணி video upload பண்ணுங்கள்.{'\n'}
                  Chat-ல் "video வேணும்" என்று கேட்டால் அந்த video வரும்!
                </Text>

                {/* Sync all */}
                <TouchableOpacity
                  style={[styles.syncVideosBtn, loadingVideos && { opacity: 0.6 }]}
                  onPress={syncVideos}
                  disabled={loadingVideos}
                >
                  {loadingVideos
                    ? <ActivityIndicator color={ct.cyan} size="small" />
                    : <Text style={styles.syncVideosBtnTxt}>எல்லா Girls Videos Sync</Text>
                  }
                </TouchableOpacity>

                {/* Character grid */}
                <View style={styles.characterGrid}>
                  {femalePersonas.map((p: any) => {
                    const count = videos.filter(v => v.personaName === p.name).length;
                    return (
                      <TouchableOpacity
                        key={p.id}
                        style={styles.characterCard}
                        onPress={() => setSelectedVideoPersona(p.name)}
                        activeOpacity={0.75}
                      >
                        <View style={styles.characterAvatar}>
                          <Text style={styles.characterAvatarTxt}>{p.avatarLetter || p.name.charAt(0)}</Text>
                          {count > 0 && (
                            <View style={styles.videoBadge}>
                              <Text style={styles.videoBadgeTxt}>{count}</Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.characterName} numberOfLines={2}>{p.name}</Text>
                        <Text style={styles.characterVideoCount}>
                          {count > 0 ? `${count} videos` : 'tap to add'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}
          </View>

        ) : activeCategory === 'zips' ? (
          <View style={styles.appIconSection}>
            <View style={styles.appIconHeader}>
              <View><Text style={styles.appIconTitle}>Project ZIP Files</Text><Text style={styles.appIconSub}>Cloudinary: {ZIP_FOLDER}/ (including sub-folders)</Text></View>
              <TouchableOpacity style={[styles.appIconUploadBtn, uploadingZip && { opacity: 0.6 }]} onPress={uploadZip} disabled={uploadingZip}>
                {uploadingZip ? <ActivityIndicator color={ct.text} size="small" /> : <Text style={styles.appIconUploadTxt}>Upload ZIP</Text>}
              </TouchableOpacity>
            </View>
            <View style={styles.appIconInfo}><Text style={styles.appIconInfoTxt}>File Manager திறக்கும் → ZIP file select → Cloudinary raw folder-ல் save ஆகும்</Text></View>
            {zipFiles.length === 0 ? <View style={styles.appIconEmpty}><Ionicons name="archive-outline" size={42} color={ct.gold} /><Text style={styles.appIconEmptyTxt}>ZIP files இல்லை</Text><Text style={styles.appIconEmptyHint}>மேலே Upload ZIP அழுத்துங்கள்</Text></View> :
              <View>{zipFiles.map(zip => <View key={zip.public_id} style={{ backgroundColor: ct.surfaceRaised, borderRadius: 12, padding: 14, marginBottom: 8, flexDirection: 'row', alignItems: 'center' }}><Ionicons name="archive-outline" size={28} color={ct.gold} style={{ marginRight: 12 }} /><View style={{ flex: 1 }}><Text style={{ color: ct.text, fontWeight: '700' }} numberOfLines={1}>{zip.fileName}</Text><Text style={{ color: ct.muted, fontSize: 11, marginTop: 4 }}>{zip.format || 'zip'} · {zip.backupDate ? new Date(zip.backupDate).toLocaleDateString('ta-IN') : ''}</Text></View><TouchableOpacity onPress={() => Linking.openURL(zip.url)} style={{ backgroundColor: ct.cyanDeep, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 }}><Text style={{ color: ct.text, fontWeight: '700' }}>Open</Text></TouchableOpacity></View>)}</View>}
          </View>
        ) : activeCategory === 'app-icon' ? (
          <View style={styles.appIconSection}>
            <View style={styles.appIconHeader}>
              <View>
                <Text style={styles.appIconTitle}>App Icon Folder</Text>
                <Text style={styles.appIconSub}>Cloudinary: my-girls/app-icon/</Text>
              </View>
              <TouchableOpacity
                style={[styles.appIconUploadBtn, uploadingIcon && { opacity: 0.6 }]}
                onPress={uploadAppIcon}
                disabled={uploadingIcon}
              >
                {uploadingIcon
                  ? <ActivityIndicator color={ct.text} size="small" />
                  : <Text style={styles.appIconUploadTxt}>Upload Icon</Text>
                }
              </TouchableOpacity>
            </View>

            <View style={styles.appIconInfo}>
              <Text style={styles.appIconInfoTxt}>
                File Manager திறக்கும் → Folder navigate → Image select → Cloudinary upload{'\n'}
                APK build-ல் latest icon auto-fetch ஆகும்
              </Text>
            </View>

            {appIcons.length === 0 ? (
              <View style={styles.appIconEmpty}>
                <Ionicons name="aperture-outline" size={42} color={ct.gold} />
                <Text style={styles.appIconEmptyTxt}>Icon upload ஆகல</Text>
                <Text style={styles.appIconEmptyHint}>Upload பண்ணினா APK-ல் உங்கள் icon வரும்!</Text>
              </View>
            ) : (
              <View style={styles.appIconGrid}>
                {appIcons.map((icon, idx) => (
                  <View key={icon.public_id} style={styles.appIconItem}>
                    <Image source={{ uri: icon.url }} style={styles.appIconThumb} resizeMode="cover" />
                    {idx === 0 && (
                      <View style={styles.appIconLatestBadge}>
                        <Text style={styles.appIconLatestTxt}>LATEST</Text>
                      </View>
                    )}
                    <TouchableOpacity
                      style={styles.appIconDeleteBtn}
                      onPress={() => setDeleteConfirm(icon)}
                    >
                      <Ionicons name="trash-outline" size={16} color={ct.gold} />
                    </TouchableOpacity>
                    <Text style={styles.appIconDate}>
                      {new Date(icon.createdAt).toLocaleDateString('ta-IN')}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        ) : loading ? (
          <ActivityIndicator color={ct.cyan} size="large" style={{ marginTop: 60 }} />
        ) : (
          <>
            {images.length === 0 && (
              <View style={styles.syncCard}>
                <Text style={styles.syncCardTitle}>Cloud-ல் images இல்லை</Text>
                <Text style={styles.syncCardText}>
                  Chat-ல் AI image generate பண்ணா auto-save ஆகும்.{'\n'}
                  Sync button tap பண்ணி Cloudinary-ல் உள்ள images fetch பண்ணலாம்.
                </Text>
                <TouchableOpacity style={styles.syncCardBtn} onPress={syncFromCloud} disabled={fetchingCloud}>
                  {fetchingCloud
                    ? <ActivityIndicator color={ct.text} size="small" />
                    : <Text style={styles.syncCardBtnTxt}>Sync from Cloud</Text>
                  }
                </TouchableOpacity>
              </View>
            )}

            {selectionMode && selectedIds.size > 0 && (
              <View style={styles.selBar}>
                <TouchableOpacity onPress={exitSelectionMode}>
                  <Ionicons name="close" size={19} color={ct.muted} />
                </TouchableOpacity>
                <Text style={styles.selBarCount}>{selectedIds.size} selected</Text>
                <TouchableOpacity style={styles.selBarDelete} onPress={deleteSelected}>
                  <Text style={styles.selBarDeleteTxt}>Delete</Text>
                </TouchableOpacity>
              </View>
            )}

            {filtered.length === 0 && images.length > 0 ? (
              <View style={styles.empty}>
                <Ionicons name="search-outline" size={42} color={ct.gold} />
                <Text style={styles.emptyText}>{activeCategory} category-ல் images இல்லை</Text>
              </View>
            ) : null}
          </>
        )}
          </>
        }
      />

      <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview(null)}>
        {preview && (
          <View style={styles.modalBg}>
            <TouchableOpacity style={styles.modalClose} onPress={() => setPreview(null)}>
              <Ionicons name="close" size={24} color={ct.text} />
            </TouchableOpacity>
            <Image source={{ uri: preview.url }} style={styles.fullImg} resizeMode="contain" />
            <View style={styles.modalActions}>
              <View>
                <Text style={styles.modalCat}>{preview.category.toUpperCase()}</Text>
                <Text style={styles.modalDate}>
                  {new Date(preview.createdAt).toLocaleDateString('ta-IN')}
                </Text>
              </View>
              <TouchableOpacity style={styles.deleteBtn} onPress={() => deleteImage(preview)}>
                <Text style={styles.deleteBtnText}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </Modal>

      {/* Cloud Secret Box Modal */}
      <Modal visible={secretsModal} transparent animationType="slide" onRequestClose={() => setSecretsModal(false)}>
        <View style={styles.secOverlay}>
          <View style={styles.secBox}>
            <View style={styles.secHeaderRow}>
              <Text style={styles.secTitle}>Cloud Secret Box</Text>
              <TouchableOpacity onPress={() => setSecretsModal(false)}>
                <Ionicons name="close" size={22} color={ct.text} />
              </TouchableOpacity>
            </View>

            {secretsSaved && (
              <View style={styles.secSavedBanner}>
                <Text style={styles.secSavedTxt}>Secrets saved & ready!</Text>
              </View>
            )}

            <Text style={styles.secInfo}>
              Cloudinary credentials-ஐ securely app-ல் store பண்ணு.{'\n'}
              cloudinary.com → Dashboard-ல் பார்க்கலாம்.
            </Text>

            <Text style={styles.secLabel}>Cloud Name</Text>
            <View style={styles.secInputRow}>
              <TextInput
                style={styles.secInput}
                value={cloudName}
                onChangeText={setCloudName}
                placeholder="e.g. dazmrxsyc"
                placeholderTextColor={ct.muted}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {cloudName.length > 0 && (
                <TouchableOpacity style={styles.secCopyBtn} onPress={async () => { await Clipboard.setStringAsync(cloudName); Alert.alert('Copied!', 'Cloud Name copied'); }}>
                  <Ionicons name="copy-outline" size={18} color={ct.gold} />
                </TouchableOpacity>
              )}
            </View>

            <Text style={styles.secLabel}>API Key</Text>
            <View style={styles.secInputRow}>
              <TextInput
                style={styles.secInput}
                value={cloudApiKey}
                onChangeText={setCloudApiKey}
                placeholder="123456789012345"
                placeholderTextColor={ct.muted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="numeric"
              />
              {cloudApiKey.length > 0 && (
                <TouchableOpacity style={styles.secCopyBtn} onPress={async () => { await Clipboard.setStringAsync(cloudApiKey); Alert.alert('Copied!', 'API Key copied'); }}>
                  <Ionicons name="copy-outline" size={18} color={ct.gold} />
                </TouchableOpacity>
              )}
            </View>

            <Text style={styles.secLabel}>API Secret</Text>
            <View style={styles.secInputRow}>
              <TextInput
                style={styles.secInput}
                value={cloudApiSecret}
                onChangeText={setCloudApiSecret}
                placeholder="xxxxxxxxxxxxxxxxxxxxxxxx"
                placeholderTextColor={ct.muted}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
              />
              {cloudApiSecret.length > 0 && (
                <TouchableOpacity style={styles.secCopyBtn} onPress={async () => { await Clipboard.setStringAsync(cloudApiSecret); Alert.alert('Copied!', 'API Secret copied'); }}>
                  <Ionicons name="copy-outline" size={18} color={ct.gold} />
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.secBtns}>
              {secretsSaved && (
                <TouchableOpacity style={styles.secClearBtn} onPress={() => Alert.alert('Delete?', 'Secrets delete பண்ணட்டுமா?', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: clearSecrets }])}>
                  <Text style={styles.secClearTxt}>Clear</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={styles.secSaveBtn} onPress={saveSecrets} disabled={savingSecrets}>
                {savingSecrets
                  ? <ActivityIndicator color={ct.text} size="small" />
                  : <Text style={styles.secSaveTxt}>Save Secrets</Text>
                }
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Custom delete confirm */}
      {deleteConfirm && (
        <View style={styles.confirmOverlay}>
          <View style={styles.confirmBox}>
            <Ionicons name="trash-outline" size={30} color={ct.gold} />
            <Text style={styles.confirmTitle}>Delete பண்ணட்டுமா?</Text>
            <Text style={styles.confirmSub}>Cloud-லயும் local-லயும் remove ஆகும்</Text>
            <View style={styles.confirmBtns}>
              <TouchableOpacity style={styles.confirmCancel} onPress={() => setDeleteConfirm(null)}>
                <Text style={styles.confirmCancelTxt}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.confirmDelete} onPress={() => doDeleteImage(deleteConfirm)}>
                <Text style={styles.confirmDeleteTxt}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: ct.background },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 14, backgroundColor: ct.surface,
    borderBottomWidth: 1, borderBottomColor: ct.goldLine,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerCloud: { fontSize: 24 },
  headerTitle: { color: ct.gold, fontSize: 21, fontWeight: 'bold' },
  headerGear: { fontSize: 22 },
  syncBtn: {
    backgroundColor: ct.cyan, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 6, minWidth: 70, alignItems: 'center',
  },
  syncBtnTxt: { color: ct.background, fontSize: 13, fontWeight: '800' },
  iconLabel: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  scroll: { flex: 1 },
  sectionLabel: {
    color: ct.gold, fontSize: 11, fontWeight: '700', letterSpacing: 1.5,
    paddingHorizontal: 16, paddingTop: 18, paddingBottom: 10,
  },
  catWrap: {
    flexDirection: 'row', flexWrap: 'wrap',
    paddingHorizontal: 12, gap: 8, marginBottom: 8,
  },
  catCard: {
    width: (width - 56) / 3,
    alignItems: 'center', paddingVertical: 14, paddingHorizontal: 4,
    backgroundColor: ct.surfaceRaised, borderRadius: 15, borderWidth: 1, borderColor: ct.line,
  },
  catCardActive: { borderColor: ct.gold, backgroundColor: ct.surfaceSoft },
  catIcon: { marginBottom: 6 },
  catLabel: { color: ct.muted, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  catLabelActive: { color: ct.gold },
  catBadge: {
    position: 'absolute', top: 6, right: 6, backgroundColor: ct.cyanDeep,
    borderRadius: 8, minWidth: 16, height: 16, justifyContent: 'center', alignItems: 'center',
  },
  catBadgeText: { color: ct.text, fontSize: 9, fontWeight: 'bold' },
  storageInfo: {
    margin: 16, padding: 14, backgroundColor: ct.surfaceRaised, borderRadius: 14,
    borderWidth: 1, borderColor: ct.goldLine,
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  storageTitle: { color: ct.text, fontSize: 13, fontWeight: '600' },
  storageCount: { color: ct.cyan, fontSize: 13, fontWeight: 'bold' },

  // ── Video styles ──────────────────────────────────────────
  videoSection: { paddingHorizontal: 14, paddingBottom: 30 },
  videoUploadCard: {
    backgroundColor: ct.surfaceRaised, borderRadius: 16, padding: 18,
    borderWidth: 1.5, borderColor: ct.line, marginBottom: 14,
  },
  videoUploadTitle: { color: ct.text, fontSize: 18, fontWeight: 'bold', marginBottom: 6 },
  videoUploadHint: { color: ct.muted, fontSize: 12, lineHeight: 18, marginBottom: 14 },
  videoPersonaLabel: { color: ct.cyan, fontSize: 13, fontWeight: '700', marginBottom: 10 },
  personaRow: { flexDirection: 'row', gap: 10 },
  personaChip: {
    alignItems: 'center', paddingVertical: 10, paddingHorizontal: 14,
    backgroundColor: ct.surfaceRaised, borderRadius: 14, borderWidth: 1.5, borderColor: ct.line,
  },
  personaChipActive: { borderColor: ct.gold, backgroundColor: ct.surfaceSoft },
  personaChipEmoji: { fontSize: 22, marginBottom: 4 },
  personaChipName: { color: ct.muted, fontSize: 11, fontWeight: '600' },
  personaChipNameActive: { color: ct.gold },
  selectedPersonaBox: {
    backgroundColor: ct.surfaceRaised, borderRadius: 10, padding: 10, marginBottom: 14,
    borderWidth: 1, borderColor: ct.line,
  },
  selectedPersonaText: { color: ct.cyan, fontSize: 12, fontFamily: 'monospace' },
  videoUploadBtn: {
    backgroundColor: ct.cyanDeep, borderRadius: 12,
    paddingVertical: 14, alignItems: 'center',
  },
  videoUploadBtnTxt: { color: ct.text, fontSize: 15, fontWeight: 'bold' },
  syncVideosBtn: {
    backgroundColor: ct.surfaceRaised, borderRadius: 12, paddingVertical: 13,
    alignItems: 'center', marginBottom: 14,
    borderWidth: 1, borderColor: ct.goldLine,
  },
  syncVideosBtnTxt: { color: ct.cyan, fontSize: 14, fontWeight: '700' },
  videoEmpty: { alignItems: 'center', paddingTop: 40, paddingBottom: 30 },
  videoEmptyIcon: { fontSize: 56, marginBottom: 12 },
  videoEmptyTitle: { color: ct.text, fontSize: 18, fontWeight: 'bold', marginBottom: 8 },
  videoEmptyHint: { color: ct.muted, fontSize: 13, textAlign: 'center', lineHeight: 20 },
  videoList: { gap: 10 },
  videoItem: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: ct.surfaceRaised, borderRadius: 14, padding: 14,
    borderWidth: 1, borderColor: ct.line,
  },
  videoItemLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  videoItemIcon: { fontSize: 28, marginRight: 12 },
  videoItemInfo: { flex: 1 },
  videoItemPersona: { color: ct.text, fontSize: 14, fontWeight: '700', marginBottom: 3 },
  videoItemDate: { color: ct.muted, fontSize: 11 },
  videoItemId: { color: ct.muted, fontSize: 10, marginTop: 2 },
  videoItemBtns: { flexDirection: 'row', gap: 8 },
  videoPlayBtn: {
    backgroundColor: ct.cyanDeep, borderRadius: 10,
    width: 38, height: 38, justifyContent: 'center', alignItems: 'center',
  },
  videoPlayBtnTxt: { color: ct.text, fontSize: 16 },
  videoDeleteBtn: {
    backgroundColor: ct.surface, borderWidth: 1, borderColor: ct.danger, borderRadius: 10,
    width: 38, height: 38, justifyContent: 'center', alignItems: 'center',
  },
  videoDeleteBtnTxt: { fontSize: 16 },

  syncCard: {
    margin: 16, padding: 20, backgroundColor: ct.surfaceRaised,
    borderRadius: 16, borderWidth: 1, borderColor: ct.goldLine, alignItems: 'center',
  },
  syncCardTitle: { color: ct.text, fontSize: 16, fontWeight: 'bold', marginBottom: 10 },
  syncCardText: { color: ct.muted, fontSize: 13, textAlign: 'center', lineHeight: 20, marginBottom: 16 },
  syncCardBtn: {
    backgroundColor: ct.cyanDeep, borderRadius: 10,
    paddingHorizontal: 24, paddingVertical: 12,
  },
  syncCardBtnTxt: { color: ct.text, fontWeight: 'bold', fontSize: 14 },
  selBar: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: ct.surfaceRaised,
    paddingHorizontal: 14, paddingVertical: 10, gap: 10,
  },
  selBarCancel: { color: ct.muted, fontSize: 18, fontWeight: 'bold', paddingRight: 4 },
  selBarCount: { flex: 1, color: ct.text, fontWeight: '700', fontSize: 14 },
  selBarDelete: { backgroundColor: ct.danger, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 7 },
  selBarDeleteTxt: { color: ct.background, fontWeight: 'bold', fontSize: 13 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 2, paddingHorizontal: 2 },
  gridRow: { gap: 2, paddingHorizontal: 2, marginBottom: 2 },
  thumbWrap: { width: THUMB, height: THUMB, position: 'relative', overflow: 'hidden', backgroundColor: ct.surfaceSoft },
  thumb: { width: THUMB, height: THUMB, backgroundColor: ct.surfaceSoft },
  thumbCheck: {
    position: 'absolute', inset: 0,
    backgroundColor: ct.selectionWash,
    justifyContent: 'center', alignItems: 'center',
  },
  thumbCheckTxt: { color: ct.text, fontSize: 28, fontWeight: 'bold' },
  empty: { alignItems: 'center', paddingTop: 60, paddingHorizontal: 40 },
  emptyIcon: { fontSize: 48, marginBottom: 12 },
  emptyText: { color: ct.muted, fontSize: 15, textAlign: 'center' },
  modalBg: { flex: 1, backgroundColor: ct.overlay, justifyContent: 'center' },
  modalClose: { position: 'absolute', top: 50, right: 20, zIndex: 10, padding: 8 },
  modalCloseText: { color: ct.text, fontSize: 22, fontWeight: 'bold' },
  fullImg: { width, height: width, alignSelf: 'center' },
  modalActions: {
    position: 'absolute', bottom: 60, left: 0, right: 0,
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', paddingHorizontal: 20,
  },
  modalCat: { color: ct.cyan, fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  modalDate: { color: ct.muted, fontSize: 12, marginTop: 2 },
  deleteBtn: { backgroundColor: ct.danger, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10 },
  deleteBtnText: { color: ct.background, fontWeight: 'bold' },
  confirmOverlay: {
    ...StyleSheet.absoluteFillObject, zIndex: 200,
    backgroundColor: ct.overlay, justifyContent: 'center', alignItems: 'center', padding: 30,
  },
  confirmBox: { backgroundColor: ct.surfaceRaised, borderRadius: 18, padding: 24, width: '100%', alignItems: 'center', borderWidth: 1, borderColor: ct.goldLine },
  confirmIcon: { fontSize: 40, marginBottom: 10 },
  confirmTitle: { color: ct.gold, fontSize: 18, fontWeight: 'bold', marginBottom: 6 },
  confirmSub: { color: ct.muted, fontSize: 13, textAlign: 'center', marginBottom: 20 },
  confirmBtns: { flexDirection: 'row', gap: 12, width: '100%' },
  confirmCancel: { flex: 1, backgroundColor: ct.surfaceSoft, borderWidth: 1, borderColor: ct.line, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  confirmCancelTxt: { color: ct.text, fontWeight: '700', fontSize: 15 },
  confirmDelete: { flex: 1, backgroundColor: ct.danger, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  confirmDeleteTxt: { color: ct.background, fontWeight: '800', fontSize: 15 },

  appIconSection: { margin: 14 },
  appIconHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    backgroundColor: ct.surfaceRaised, borderRadius: 14, padding: 14, marginBottom: 10,
    borderWidth: 1, borderColor: ct.goldLine,
  },
  appIconTitle: { color: ct.gold, fontSize: 16, fontWeight: 'bold' },
  appIconSub: { color: ct.cyan, fontSize: 11, marginTop: 3 },
  appIconUploadBtn: {
    backgroundColor: ct.cyanDeep, borderRadius: 10,
    paddingHorizontal: 14, paddingVertical: 10, minWidth: 100, alignItems: 'center',
  },
  appIconUploadTxt: { color: ct.text, fontWeight: 'bold', fontSize: 13 },
  appIconInfo: {
    backgroundColor: ct.surfaceRaised, borderRadius: 12, padding: 12, marginBottom: 14,
    borderWidth: 1, borderColor: ct.line,
  },
  appIconInfoTxt: { color: ct.muted, fontSize: 12, lineHeight: 20 },
  appIconEmpty: { alignItems: 'center', paddingVertical: 50 },
  appIconEmptyIcon: { fontSize: 56, marginBottom: 12 },
  appIconEmptyTxt: { color: ct.text, fontSize: 16, fontWeight: 'bold', marginBottom: 6 },
  appIconEmptyHint: { color: ct.muted, fontSize: 13, textAlign: 'center' },
  appIconGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  appIconItem: { width: (width - 52) / 3, alignItems: 'center' },
  appIconThumb: {
    width: (width - 52) / 3, height: (width - 52) / 3,
    borderRadius: 16, backgroundColor: ct.surfaceSoft,
    borderWidth: 2, borderColor: ct.cyan,
  },
  appIconLatestBadge: {
    position: 'absolute', top: 6, left: 0, right: 0,
    alignItems: 'center',
  },
  appIconLatestTxt: {
    backgroundColor: ct.success, color: ct.background, fontSize: 9,
    fontWeight: 'bold', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6,
  },
  appIconDeleteBtn: {
    marginTop: 6, backgroundColor: ct.surfaceRaised, borderWidth: 1, borderColor: ct.danger, borderRadius: 8,
    paddingHorizontal: 10, paddingVertical: 4,
  },
  appIconDeleteTxt: { fontSize: 13 },
  appIconDate: { color: ct.muted, fontSize: 10, marginTop: 4, textAlign: 'center' },

  secretBtn: {
    width: 36, height: 36, borderRadius: 10,
    backgroundColor: ct.surfaceRaised, borderWidth: 1, borderColor: ct.goldLine,
    justifyContent: 'center', alignItems: 'center',
  },
  secretBtnTxt: { fontSize: 20 },

  secretsCard: {
    marginHorizontal: 14, marginTop: 14, marginBottom: 4,
    backgroundColor: ct.surfaceRaised, borderRadius: 16,
    borderWidth: 1, borderColor: ct.goldLine,
    overflow: 'hidden',
  },
  secretsCardHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: ct.line,
  },
  secretsCardTitle: { color: ct.gold, fontSize: 15, fontWeight: '700' },
  secretsEditBtn: {
    backgroundColor: ct.surfaceSoft, borderRadius: 8, borderWidth: 1, borderColor: ct.line,
    paddingHorizontal: 12, paddingVertical: 5,
  },
  secretsEditTxt: { color: ct.cyan, fontSize: 12, fontWeight: '700' },
  secretsChips: { paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
  secretChip: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: ct.surface, borderRadius: 12,
    borderWidth: 1, borderColor: ct.line,
    paddingHorizontal: 14, paddingVertical: 11,
    marginBottom: 6,
  },
  secretChipIcon: { fontSize: 18, marginRight: 12 },
  secretChipInfo: { flex: 1 },
  secretChipLabel: {
    color: ct.muted, fontSize: 10, fontWeight: '800',
    letterSpacing: 1, marginBottom: 3,
  },
  secretChipValue: { color: ct.text, fontSize: 13, fontFamily: 'monospace' },
  secretChipCopy: { fontSize: 18, marginLeft: 8 },
  secretsEmptyBtn: {
    margin: 12, backgroundColor: ct.surface, borderRadius: 12,
    paddingVertical: 16, alignItems: 'center',
    borderWidth: 1, borderColor: ct.goldLine, borderStyle: 'dashed',
  },
  secretsEmptyTxt: { color: ct.muted, fontSize: 13 },

  secOverlay: {
    flex: 1, backgroundColor: ct.overlay,
    justifyContent: 'flex-end',
  },
  secBox: {
    backgroundColor: ct.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    padding: 24, paddingBottom: 40,
  },
  secHeaderRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', marginBottom: 14,
  },
  secTitle: { color: ct.gold, fontSize: 20, fontWeight: 'bold' },
  secClose: { color: ct.muted, fontSize: 22, fontWeight: 'bold', padding: 4 },
  secSavedBanner: {
    backgroundColor: ct.surfaceRaised, borderRadius: 10,
    paddingVertical: 8, paddingHorizontal: 14,
    marginBottom: 14, borderWidth: 1, borderColor: ct.success,
  },
  secSavedTxt: { color: ct.success, fontWeight: '700', fontSize: 13 },
  secInfo: {
    color: ct.muted, fontSize: 12, lineHeight: 18,
    marginBottom: 18, backgroundColor: ct.surfaceRaised,
    borderRadius: 10, padding: 12,
  },
  secLabel: { color: ct.gold, fontSize: 12, fontWeight: '700', marginBottom: 6, letterSpacing: 0.5 },
  secInputRow: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: ct.surfaceRaised, borderRadius: 12,
    borderWidth: 1, borderColor: ct.line,
    marginBottom: 14,
  },
  secInput: {
    flex: 1, color: ct.text, fontSize: 14,
    paddingHorizontal: 14, paddingVertical: 13,
    fontFamily: 'monospace',
  },
  secCopyBtn: {
    paddingHorizontal: 12, paddingVertical: 10,
    borderLeftWidth: 1, borderLeftColor: ct.line,
  },
  secCopyTxt: { fontSize: 18 },
  secBtns: { flexDirection: 'row', gap: 12, marginTop: 6 },
  secClearBtn: {
    flex: 1, backgroundColor: ct.surfaceRaised, borderRadius: 12,
    paddingVertical: 14, alignItems: 'center',
    borderWidth: 1, borderColor: ct.danger,
  },
  secClearTxt: { color: ct.danger, fontWeight: '700', fontSize: 14 },
  secSaveBtn: {
    flex: 2, backgroundColor: ct.cyanDeep, borderRadius: 12,
    paddingVertical: 14, alignItems: 'center',
  },
  secSaveTxt: { color: ct.text, fontWeight: '800', fontSize: 15 },

  // ── Video subfolder & character grid styles ──
  subfolderHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: ct.surfaceRaised, borderRadius: 14, padding: 14,
    marginBottom: 14, borderWidth: 1, borderColor: ct.goldLine,
  },
  backBtn: {
    backgroundColor: ct.surfaceSoft, borderWidth: 1, borderColor: ct.cyan, borderRadius: 10,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  backBtnTxt: { color: ct.cyan, fontWeight: '700', fontSize: 13 },
  subfolderTitleWrap: { flex: 1 },
  subfolderTitle: { color: ct.gold, fontSize: 15, fontWeight: 'bold', marginBottom: 3 },
  subfolderPath: { color: ct.cyan, fontSize: 10, fontFamily: 'monospace' },
  videoGridTitle: { color: ct.gold, fontSize: 17, fontWeight: 'bold', marginBottom: 6, paddingHorizontal: 2 },
  videoGridHint: { color: ct.muted, fontSize: 12, lineHeight: 18, marginBottom: 14, paddingHorizontal: 2 },
  characterGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingBottom: 30 },
  characterCard: {
    width: (width - 68) / 3,
    backgroundColor: ct.surfaceRaised, borderRadius: 16, padding: 12,
    alignItems: 'center', borderWidth: 1.5, borderColor: ct.line,
  },
  characterAvatar: {
    width: 54, height: 54, borderRadius: 27,
    backgroundColor: ct.surfaceSoft, borderWidth: 1, borderColor: ct.cyan,
    justifyContent: 'center', alignItems: 'center', marginBottom: 8,
  },
  characterAvatarTxt: { color: ct.text, fontSize: 18, fontWeight: 'bold' },
  videoBadge: {
    position: 'absolute', top: -4, right: -4,
    backgroundColor: ct.cyanDeep, borderRadius: 10,
    minWidth: 20, height: 20, justifyContent: 'center', alignItems: 'center',
    borderWidth: 2, borderColor: ct.surface,
  },
  videoBadgeTxt: { color: ct.text, fontSize: 9, fontWeight: 'bold' },
  characterName: { color: ct.text, fontSize: 10, fontWeight: '700', textAlign: 'center', marginBottom: 3 },
  characterVideoCount: { color: ct.muted, fontSize: 9, textAlign: 'center' },
  usageCard: {
    backgroundColor: ct.surfaceRaised, borderRadius: 16, padding: 14,
    marginBottom: 14, borderWidth: 1, borderColor: ct.line,
  },
  usageHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10,
  },
  usageTitle: { color: ct.text, fontSize: 14, fontWeight: '800' },
  usagePlanBadge: {
    backgroundColor: ct.surfaceSoft, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2,
    borderWidth: 1, borderColor: ct.goldLine,
  },
  usagePlanTxt: { color: ct.gold, fontSize: 10, fontWeight: '700' },
  usageStaleTxt: { color: ct.muted, fontSize: 10 },
  usageRefreshBtn: {
    width: 30, height: 30, borderRadius: 15, backgroundColor: ct.surfaceSoft,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: ct.line,
  },
  usageBarRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6,
  },
  usageCreditsTxt: { color: ct.text, fontSize: 12, fontWeight: '700' },
  usagePctTxt: { fontSize: 11, fontWeight: '700' },
  usageTrack: {
    height: 9, borderRadius: 6, backgroundColor: ct.surfaceSoft, overflow: 'hidden', marginBottom: 10,
  },
  usageFill: { height: '100%', borderRadius: 6 },
  usageStatsRow: { flexDirection: 'row', gap: 6 },
  usageStatBox: {
    flex: 1, backgroundColor: ct.surfaceSoft, borderRadius: 10, paddingVertical: 7, paddingHorizontal: 4,
    alignItems: 'center', borderWidth: 1, borderColor: ct.line,
  },
  usageStatVal: { color: ct.text, fontSize: 11, fontWeight: '800' },
  usageStatLbl: { color: ct.muted, fontSize: 9, marginTop: 2 },
  usageEmptyTxt: { color: ct.muted, fontSize: 11, lineHeight: 16 },
  usageGbSummaryRow: { flexDirection: 'row', gap: 6, marginBottom: 10 },
  usageGbPill: {
    flex: 1, backgroundColor: ct.surfaceSoft, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 6,
    alignItems: 'center', borderWidth: 1, borderColor: ct.goldLine,
  },
  usageGbLbl: { color: ct.muted, fontSize: 9, fontWeight: '700', letterSpacing: 0.5 },
  usageGbVal: { color: ct.text, fontSize: 13, fontWeight: '800', marginTop: 2 },
});
