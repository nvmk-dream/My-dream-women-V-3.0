import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  FlatList,
  Image,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Dimensions,
  PanResponder,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import { ALL_PERSONAS } from '../constants/personas';
import {
  getCloudinaryMeta,
  getPhotoStyles,
  listCloudinaryImages,
  uploadToCloudinary,
  type PhotoStyleRecord,
} from '../services/api';

const CUSTOM_CHARS_KEY = 'cloud_custom_chars';
const CLOUDINARY_CLOUD = 'dazmrxsyc';
const COMMON_CHAR_ID = 'common';
const COMMON_STYLE_ID = 'common';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const PHOTO_COL = 3;
const PHOTO_SIZE = Math.floor((SCREEN_WIDTH - 24 - 8 * (PHOTO_COL - 1)) / PHOTO_COL);
const CROP_BOX = Math.min(SCREEN_WIDTH - 48, 300);

type Step = 'char' | 'style' | 'photos' | 'crop';

interface CharFolderItem {
  id: string;
  name: string;
  color: string;
  letter: string;
  isCommon?: boolean;
}

interface CloudPhotoItem {
  url: string;
  public_id: string;
  thumbnailUrl: string;
}

export interface SavedCloudAvatarResult {
  url: string;
  localUri: string;
  base64?: string;
}

interface CloudAvatarPickerModalProps {
  visible: boolean;
  title?: string;
  initialCharId?: string;
  targetSlot: 'main' | 'normal' | 'presana';
  onClose: () => void;
  onApply: (result: SavedCloudAvatarResult) => void;
  onFallbackPasteUrl?: (slot: 'main' | 'normal' | 'presana') => void;
}

function buildCloudinaryOriginalUrl(publicId: string): string {
  const encoded = publicId
    .split('/')
    .map(part => encodeURIComponent(part))
    .join('/');
  return `https://res.cloudinary.com/${CLOUDINARY_CLOUD}/image/upload/${encoded}`;
}

function getCloudinaryThumbnailUrl(originalUrl: string): string {
  const marker = '/image/upload/';
  if (!originalUrl.includes(marker)) return originalUrl;
  return originalUrl.replace(marker, `${marker}f_auto,q_auto,c_fill,w_320,h_320/`);
}

function isUsableUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const u = value.trim();
  if (!/^https?:\/\//i.test(u)) return false;
  if (/placeholder|undefined|null|about:blank/i.test(u)) return false;
  return !/\/image\/upload\/(?:\?|$)/i.test(u);
}

function normalizePhotos(raw: unknown): CloudPhotoItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CloudPhotoItem[] = [];
  for (const item of raw) {
    const publicId = typeof item?.public_id === 'string' ? item.public_id.trim() : '';
    if (!publicId || /placeholder|undefined|null/i.test(publicId) || seen.has(publicId)) continue;
    const originalUrl = buildCloudinaryOriginalUrl(publicId);
    const candidate = item?.originalUrl ?? item?.url ?? item?.secure_url ?? item?.thumbnailUrl;
    if (!isUsableUrl(originalUrl) && !isUsableUrl(candidate)) continue;
    seen.add(publicId);
    out.push({
      public_id: publicId,
      url: originalUrl,
      thumbnailUrl: getCloudinaryThumbnailUrl(originalUrl),
    });
  }
  return out;
}

const getCloudFolder = (charId: string, styleId: string) =>
  charId === COMMON_CHAR_ID ? 'my-girls/common' : `my-girls/${charId}/${styleId}`;

const getCloudCacheKey = (charId: string, styleId: string) =>
  charId === COMMON_CHAR_ID ? 'cloud_photos_common' : `cloud_photos_${charId}_${styleId}`;

export default function CloudAvatarPickerModal({
  visible,
  title = '☁️ Cloud Photo Select',
  initialCharId,
  targetSlot,
  onClose,
  onApply,
  onFallbackPasteUrl,
}: CloudAvatarPickerModalProps) {
  const [step, setStep] = useState<Step>('char');

  // Character folders
  const [customChars, setCustomChars] = useState<CharFolderItem[]>([]);
  const [charAvatars, setCharAvatars] = useState<Record<string, string>>({});
  const [selectedChar, setSelectedChar] = useState<CharFolderItem | null>(null);

  // Style folders
  const [stylesList, setStylesList] = useState<PhotoStyleRecord[]>([]);
  const [loadingStyles, setLoadingStyles] = useState(false);
  const [stylePreviews, setStylePreviews] = useState<Record<string, string>>({});
  const [selectedStyle, setSelectedStyle] = useState<{ id: string; label: string } | null>(null);

  // Photos
  const [photos, setPhotos] = useState<CloudPhotoItem[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);


  // Cropper state
  const [localCropUri, setLocalCropUri] = useState<string | null>(null);
  const [imgDims, setImgDims] = useState<{ width: number; height: number } | null>(null);
  const [loadingCropSrc, setLoadingCropSrc] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [savingCrop, setSavingCrop] = useState(false);
  const [savedResult, setSavedResult] = useState<SavedCloudAvatarResult | null>(null);

  const dragStartPan = useRef({ x: 0, y: 0 });
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const imgDimsRef = useRef<{ width: number; height: number } | null>(null);

  useEffect(() => { panRef.current = pan; }, [pan]);
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);
  useEffect(() => { imgDimsRef.current = imgDims; }, [imgDims]);

  const basePersonas: CharFolderItem[] = useMemo(
    () =>
      ALL_PERSONAS.filter(p => p.gender === 'female').map(p => ({
        id: p.id,
        name: p.name,
        color: p.avatarColor,
        letter: (p as any).avatarLetter || p.name.charAt(0),
      })),
    [],
  );

  const allCharFolders: CharFolderItem[] = useMemo(
    () => [
      { id: COMMON_CHAR_ID, name: 'Common', color: '#7C3AED', letter: 'C', isCommon: true },
      ...basePersonas,
      ...customChars,
    ],
    [basePersonas, customChars],
  );

  const clampPan = (nx: number, ny: number, z: number, dims: { width: number; height: number } | null) => {
    if (!dims || dims.width <= 0 || dims.height <= 0) return { x: 0, y: 0 };
    const baseScale = Math.max(CROP_BOX / dims.width, CROP_BOX / dims.height);
    const dispW = dims.width * baseScale * z;
    const dispH = dims.height * baseScale * z;
    const maxX = Math.max(0, (dispW - CROP_BOX) / 2);
    const maxY = Math.max(0, (dispH - CROP_BOX) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, nx)),
      y: Math.max(-maxY, Math.min(maxY, ny)),
    };
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          dragStartPan.current = { ...panRef.current };
        },
        onPanResponderMove: (_, gestureState) => {
          const next = clampPan(
            dragStartPan.current.x + gestureState.dx,
            dragStartPan.current.y + gestureState.dy,
            zoomRef.current,
            imgDimsRef.current,
          );
          setPan(next);
          setSavedResult(null);
        },
      }),
    [],
  );

  // Reset & load folders whenever modal opens
  useEffect(() => {
    if (!visible) return;
    setStep('char');
    setSelectedChar(null);
    setSelectedStyle(null);
    setPhotos([]);
    setLocalCropUri(null);
    setImgDims(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSavedResult(null);

    let active = true;
    const init = async () => {
      try {
        const localRaw = await AsyncStorage.getItem(CUSTOM_CHARS_KEY).catch(() => null);
        const localList: CharFolderItem[] = localRaw ? JSON.parse(localRaw) : [];
        if (active && localList.length) setCustomChars(localList);

        try {
          const cloudChars = await getCloudinaryMeta('custom_chars');
          if (active && Array.isArray(cloudChars) && cloudChars.length > 0) {
            const merged = [...localList];
            for (const cc of cloudChars as CharFolderItem[]) {
              if (!merged.some(c => c.id === cc.id)) merged.push(cc);
            }
            setCustomChars(merged);
          }
        } catch {}

        // Preload profile avatars for character folder cards
        const ids = [
          ...ALL_PERSONAS.filter(p => p.gender === 'female').map(p => p.id),
          ...localList.map(c => c.id),
        ];
        const pairs = await Promise.all(
          ids.map(async id => {
            try {
              const raw = await AsyncStorage.getItem(`persona_edit_${id}`);
              const uri = raw ? JSON.parse(raw)?.avatarPhotoUri : null;
              return [id, typeof uri === 'string' && uri ? uri : null] as const;
            } catch {
              return [id, null] as const;
            }
          }),
        );
        if (active) {
          const nextMap: Record<string, string> = {};
          pairs.forEach(([id, uri]) => { if (uri) nextMap[id] = uri; });
          setCharAvatars(nextMap);
        }
      } catch {}
    };
    void init();
    return () => { active = false; };
  }, [visible]);

  const loadStyleFoldersForChar = async (charItem: CharFolderItem) => {
    setSelectedChar(charItem);
    setStylePreviews({});
    if (charItem.isCommon || charItem.id === COMMON_CHAR_ID) {
      const commonStyle = { id: COMMON_STYLE_ID, label: 'Common' };
      setSelectedStyle(commonStyle);
      setStep('photos');
      void loadPhotosFor(charItem.id, commonStyle.id);
      return;
    }

    setStep('style');
    setLoadingStyles(true);
    try {
      const master = await getPhotoStyles();
      setStylesList(master);
      const entries = await Promise.all(
        master.map(async st => {
          const cacheKey = getCloudCacheKey(charItem.id, st.folderName);
          try {
            const raw = await AsyncStorage.getItem(cacheKey);
            const cached = normalizePhotos(raw ? JSON.parse(raw) : []);
            if (cached.length > 0) return [st.folderName, cached[0].thumbnailUrl || cached[0].url] as const;
          } catch {}
          try {
            const remote = normalizePhotos(
              await listCloudinaryImages(getCloudFolder(charItem.id, st.folderName)),
            );
            if (remote.length > 0) {
              AsyncStorage.setItem(cacheKey, JSON.stringify(remote)).catch(() => {});
              return [st.folderName, remote[0].thumbnailUrl || remote[0].url] as const;
            }
          } catch {}
          return [st.folderName, null] as const;
        }),
      );
      const next: Record<string, string> = {};
      entries.forEach(([id, u]) => { if (u) next[id] = u; });
      setStylePreviews(next);
    } finally {
      setLoadingStyles(false);
    }
  };

  const loadPhotosFor = async (charId: string, styleId: string) => {
    setLoadingPhotos(true);
    setPhotos([]);
    try {
      const key = getCloudCacheKey(charId, styleId);
      const cachedRaw = await AsyncStorage.getItem(key);
      const local = normalizePhotos(cachedRaw ? JSON.parse(cachedRaw) : []);
      if (local.length > 0) setPhotos(local);

      try {
        const remote = normalizePhotos(await listCloudinaryImages(getCloudFolder(charId, styleId)));
        if (remote.length > 0) {
          setPhotos(remote);
          await AsyncStorage.setItem(key, JSON.stringify(remote)).catch(() => {});
        }
      } catch {}
    } finally {
      setLoadingPhotos(false);
    }
  };

  const openCropperForPhoto = async (photo: CloudPhotoItem) => {
    setStep('crop');
    setLoadingCropSrc(true);
    setLocalCropUri(null);
    setImgDims(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSavedResult(null);

    try {
      const tmpUri = `${FileSystem.cacheDirectory}crop_src_${Date.now()}.jpg`;
      const dl = await FileSystem.downloadAsync(photo.url, tmpUri);
      const probe = await ImageManipulator.manipulateAsync(
        dl.uri,
        [],
        { compress: 1, format: ImageManipulator.SaveFormat.JPEG },
      );
      setLocalCropUri(probe.uri);
      setImgDims({ width: probe.width, height: probe.height });
    } catch (e: any) {
      Alert.alert('Load Failed', `Photo download ஆகவில்லை: ${String(e?.message ?? e).slice(0, 120)}`);
      setStep('photos');
    } finally {
      setLoadingCropSrc(false);
    }
  };

  const updateZoom = (nextZoom: number) => {
    const clamped = Math.max(1, Math.min(3.2, Number(nextZoom.toFixed(2))));
    setZoom(clamped);
    setPan(prev => clampPan(prev.x, prev.y, clamped, imgDims));
    setSavedResult(null);
  };

  const handleSaveCropped = async () => {
    if (!localCropUri || !imgDims || savingCrop) return;
    setSavingCrop(true);
    try {
      const baseScale = Math.max(CROP_BOX / imgDims.width, CROP_BOX / imgDims.height);
      const totalScale = baseScale * zoom;
      const dispW = imgDims.width * totalScale;
      const dispH = imgDims.height * totalScale;

      const visLeft = dispW / 2 - pan.x - CROP_BOX / 2;
      const visTop = dispH / 2 - pan.y - CROP_BOX / 2;

      const originX = Math.max(0, Math.min(imgDims.width - 1, Math.round(visLeft / totalScale)));
      const originY = Math.max(0, Math.min(imgDims.height - 1, Math.round(visTop / totalScale)));
      const rawW = Math.max(1, Math.min(imgDims.width - originX, Math.round(CROP_BOX / totalScale)));
      const rawH = Math.max(1, Math.min(imgDims.height - originY, Math.round(CROP_BOX / totalScale)));
      const side = Math.max(1, Math.min(rawW, rawH));

      const cropped = await ImageManipulator.manipulateAsync(
        localCropUri,
        [
          { crop: { originX, originY, width: side, height: side } },
          { resize: { width: 768, height: 768 } },
        ],
        { compress: 0.9, format: ImageManipulator.SaveFormat.JPEG, base64: true },
      );

      // Keep a permanent local copy independent of Cloudinary gallery cache
      const avatarDir = `${FileSystem.documentDirectory}saved_avatars/`;
      await FileSystem.makeDirectoryAsync(avatarDir, { intermediates: true }).catch(() => {});
      const permanentLocalUri = `${avatarDir}avatar_${initialCharId ?? 'char'}_${targetSlot}_${Date.now()}.jpg`;
      await FileSystem.copyAsync({ from: cropped.uri, to: permanentLocalUri });

      // Upload as a brand-new independent asset in my-girls/avatars so deleting
      // the source photo from the Character/Style cloud folder never removes it.
      let finalUrl = permanentLocalUri;
      if (cropped.base64) {
        try {
          const uploaded = await uploadToCloudinary(cropped.base64, 'image/jpeg', 'my-girls/avatars');
          if (uploaded?.url) finalUrl = uploaded.url;
        } catch {
          // Offline / upload fallback: keep permanent local copy
        }
      }

      setSavedResult({
        url: finalUrl,
        localUri: permanentLocalUri,
        base64: cropped.base64,
      });
    } catch (e: any) {
      Alert.alert('Save Error', `Crop save தோல்வி: ${String(e?.message ?? e).slice(0, 150)}`);
    } finally {
      setSavingCrop(false);
    }
  };

  const handleBackStep = () => {
    if (step === 'crop') {
      setStep('photos');
      setSavedResult(null);
      return;
    }
    if (step === 'photos') {
      if (selectedChar?.isCommon || selectedChar?.id === COMMON_CHAR_ID) {
        setStep('char');
        setSelectedChar(null);
        setSelectedStyle(null);
      } else {
        setStep('style');
        setSelectedStyle(null);
      }
      setPhotos([]);
      return;
    }
    if (step === 'style') {
      setStep('char');
      setSelectedChar(null);
      return;
    }
    onClose();
  };

  const stepSubtitle =
    step === 'char'
      ? 'Step 1/4 · Character Folder Select'
      : step === 'style'
      ? `Step 2/4 · ${selectedChar?.name ?? ''} → Photo Style Folder`
      : step === 'photos'
      ? `Step 3/4 · ${selectedChar?.name ?? ''} / ${selectedStyle?.label ?? ''} · Select Image`
      : 'Step 4/4 · Crop Image → Save → Apply';

  const renderedPreviewStyle = useMemo(() => {
    if (!imgDims) return null;
    const baseScale = Math.max(CROP_BOX / imgDims.width, CROP_BOX / imgDims.height);
    const totalScale = baseScale * zoom;
    const dispW = imgDims.width * totalScale;
    const dispH = imgDims.height * totalScale;
    return {
      position: 'absolute' as const,
      left: (CROP_BOX - dispW) / 2 + pan.x,
      top: (CROP_BOX - dispH) / 2 + pan.y,
      width: dispW,
      height: dispH,
    };
  }, [imgDims, zoom, pan]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleBackStep}>
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        {/* Header */}
        <View style={s.header}>
          <TouchableOpacity onPress={handleBackStep} style={s.headerIconBtn}>
            <Ionicons name={step === 'char' ? 'close' : 'arrow-back'} size={20} color="#4338CA" />
          </TouchableOpacity>
          <View style={s.headerCenter}>
            <Text style={s.headerTitle} numberOfLines={1}>{title}</Text>
            <Text style={s.headerSub} numberOfLines={1}>{stepSubtitle}</Text>
          </View>
          {onFallbackPasteUrl ? (
            <TouchableOpacity
              onPress={() => {
                onClose();
                onFallbackPasteUrl(targetSlot);
              }}
              style={s.urlChipBtn}
            >
              <Text style={s.urlChipTxt}>URL</Text>
            </TouchableOpacity>
          ) : (
            <View style={{ width: 40 }} />
          )}
        </View>

        {/* Flow Indicator */}
        <View style={s.flowBar}>
          {(['char', 'style', 'photos', 'crop'] as Step[]).map((st, idx) => {
            const labels = ['Character', 'Style', 'Image', 'Crop'];
            const active = step === st;
            const done =
              (st === 'char' && step !== 'char') ||
              (st === 'style' && (step === 'photos' || step === 'crop')) ||
              (st === 'photos' && step === 'crop');
            return (
              <React.Fragment key={st}>
                <View style={[s.flowPill, active && s.flowPillActive, done && s.flowPillDone]}>
                  <Text style={[s.flowPillTxt, active && s.flowPillTxtActive, done && s.flowPillTxtDone]}>
                    {done ? `✓ ${labels[idx]}` : labels[idx]}
                  </Text>
                </View>
                {idx < 3 && <Text style={s.flowArrow}>›</Text>}
              </React.Fragment>
            );
          })}
        </View>

        {/* Step 1: Character Folder Select */}
        {step === 'char' && (
          <FlatList
            data={allCharFolders}
            keyExtractor={item => item.id}
            numColumns={2}
            contentContainerStyle={s.gridPad}
            columnWrapperStyle={s.colGap}
            renderItem={({ item }) => {
              const avatarUri = charAvatars[item.id];
              const isCurrent = item.id === initialCharId;
              return (
                <TouchableOpacity
                  style={[s.folderCard, isCurrent && s.folderCardCurrent]}
                  onPress={() => loadStyleFoldersForChar(item)}
                >
                  <View style={s.folderIconWrap}>
                    {avatarUri ? (
                      <Image source={{ uri: avatarUri }} style={s.folderThumb} />
                    ) : (
                      <View style={[s.folderAvatarCircle, { backgroundColor: item.color || '#7C3AED' }]}>
                        <Text style={s.folderAvatarLetter}>{item.letter}</Text>
                      </View>
                    )}
                  </View>
                  <Text style={s.folderName} numberOfLines={1}>{item.name}</Text>
                  <Text style={s.folderSub}>{item.isCommon ? 'Shared photos' : 'Tap to open styles'}</Text>
                  {isCurrent && (
                    <View style={s.currentBadge}>
                      <Text style={s.currentBadgeTxt}>Current</Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            }}
          />
        )}

        {/* Step 2: Photo Style Folder Select */}
        {step === 'style' && (
          loadingStyles ? (
            <View style={s.centerFill}>
              <ActivityIndicator size="large" color="#7C3AED" />
              <Text style={s.loadingTxt}>Photo style folders load ஆகுது...</Text>
            </View>
          ) : stylesList.length === 0 ? (
            <View style={s.centerFill}>
              <Ionicons name="folder-open-outline" size={44} color="#94A3B8" />
              <Text style={s.emptyTxt}>இந்த character-க்கு Photo Style folders இல்லை</Text>
            </View>
          ) : (
            <FlatList
              data={stylesList}
              keyExtractor={item => item.folderName}
              numColumns={2}
              contentContainerStyle={s.gridPad}
              columnWrapperStyle={s.colGap}
              renderItem={({ item }) => {
                const thumb = stylePreviews[item.folderName];
                return (
                  <TouchableOpacity
                    style={s.folderCard}
                    onPress={() => {
                      const st = { id: item.folderName, label: item.name };
                      setSelectedStyle(st);
                      setStep('photos');
                      void loadPhotosFor(selectedChar!.id, st.id);
                    }}
                  >
                    <View style={s.styleThumbWrap}>
                      {thumb ? (
                        <Image source={{ uri: thumb }} style={s.styleThumb} />
                      ) : (
                        <View style={s.stylePlaceholder}>
                          <Ionicons name="images-outline" size={28} color="#9333EA" />
                        </View>
                      )}
                    </View>
                    <Text style={s.folderName} numberOfLines={1}>{item.name}</Text>
                    <Text style={s.folderSub}>Select photos →</Text>
                  </TouchableOpacity>
                );
              }}
            />
          )
        )}

        {/* Step 3: Select Image */}
        {step === 'photos' && (
          loadingPhotos && photos.length === 0 ? (
            <View style={s.centerFill}>
              <ActivityIndicator size="large" color="#7C3AED" />
              <Text style={s.loadingTxt}>Cloud photos load ஆகுது...</Text>
            </View>
          ) : photos.length === 0 ? (
            <View style={s.centerFill}>
              <Ionicons name="cloud-offline-outline" size={44} color="#94A3B8" />
              <Text style={s.emptyTxt}>இந்த style folder-ல் photos இல்லை</Text>
              <TouchableOpacity style={s.retryBtn} onPress={handleBackStep}>
                <Text style={s.retryBtnTxt}>← வேற folder தேர்வு செய்</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <FlatList
              data={photos}
              keyExtractor={item => item.public_id}
              numColumns={PHOTO_COL}
              contentContainerStyle={s.photoGridPad}
              columnWrapperStyle={s.photoRowGap}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={s.photoTile}
                  onPress={() => openCropperForPhoto(item)}
                  activeOpacity={0.85}
                >
                  <Image source={{ uri: item.thumbnailUrl || item.url }} style={s.photoTileImg} />
                </TouchableOpacity>
              )}
            />
          )
        )}

        {/* Step 4: Crop Image -> Save -> Apply */}
        {step === 'crop' && (
          <View style={s.cropContainer}>
            {loadingCropSrc ? (
              <View style={s.centerFill}>
                <ActivityIndicator size="large" color="#7C3AED" />
                <Text style={s.loadingTxt}>Crop-க்காக photo தயாராகிறது...</Text>
              </View>
            ) : (
              <>
                <Text style={s.cropHint}>
                  விரலால் photo-வை நகர்த்தி & zoom செய்து வட்டத்துக்குள் முகம்/போஸ் சரியாக வையுங்கள்
                </Text>

                {/* Square crop viewport with circular profile guide */}
                <View style={s.cropViewport} {...panResponder.panHandlers}>
                  {localCropUri && renderedPreviewStyle && (
                    <Image
                      source={{ uri: localCropUri }}
                      style={renderedPreviewStyle}
                      resizeMode="cover"
                    />
                  )}
                  <View pointerEvents="none" style={s.cropCircleGuide} />
                  <View pointerEvents="none" style={s.cropCornerBox} />
                </View>

                {/* Zoom controls */}
                <View style={s.zoomRow}>
                  <TouchableOpacity style={s.zoomBtn} onPress={() => updateZoom(zoom - 0.25)}>
                    <Ionicons name="remove" size={18} color="#4338CA" />
                  </TouchableOpacity>
                  {[1, 1.4, 1.8, 2.4].map(preset => (
                    <TouchableOpacity
                      key={preset}
                      style={[s.zoomPreset, Math.abs(zoom - preset) < 0.12 && s.zoomPresetActive]}
                      onPress={() => updateZoom(preset)}
                    >
                      <Text
                        style={[
                          s.zoomPresetTxt,
                          Math.abs(zoom - preset) < 0.12 && s.zoomPresetTxtActive,
                        ]}
                      >
                        {preset}x
                      </Text>
                    </TouchableOpacity>
                  ))}
                  <TouchableOpacity style={s.zoomBtn} onPress={() => updateZoom(zoom + 0.25)}>
                    <Ionicons name="add" size={18} color="#4338CA" />
                  </TouchableOpacity>
                </View>

                {/* Saved snapshot status */}
                {savedResult ? (
                  <View style={s.savedBanner}>
                    <Image source={{ uri: savedResult.localUri }} style={s.savedMiniThumb} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.savedTitle}>✓ Cropped photo நிரந்தரமாக Save ஆனது</Text>
                      <Text style={s.savedSub}>
                        Cloud folder-ல் மூல photo delete ஆனாலும், நீங்கள் மீண்டும் Save செய்யும் வரை இது மாறாது.
                      </Text>
                    </View>
                  </View>
                ) : (
                  <View style={s.unsavedHintBox}>
                    <Text style={s.unsavedHintTxt}>
                      முதலில் 1. Save அழுத்துங்கள் — அதன் பிறகு 2. Apply மூலம் profile-ல் set ஆகும்.
                    </Text>
                  </View>
                )}

                {/* Bottom Action Row: 1. Save  -->  2. Apply */}
                <View style={s.bottomActionRow}>
                  <TouchableOpacity
                    style={[
                      s.saveCropBtn,
                      savedResult && s.saveCropBtnDone,
                      savingCrop && { opacity: 0.7 },
                    ]}
                    onPress={handleSaveCropped}
                    disabled={savingCrop}
                  >
                    {savingCrop ? (
                      <>
                        <ActivityIndicator size="small" color="#FFFFFF" />
                        <Text style={s.saveCropBtnTxt}>Saving...</Text>
                      </>
                    ) : (
                      <>
                        <Ionicons
                          name={savedResult ? 'checkmark-circle' : 'save-outline'}
                          size={18}
                          color="#FFFFFF"
                        />
                        <Text style={s.saveCropBtnTxt}>
                          {savedResult ? '1. Saved ✓' : '1. Save'}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[s.applyCropBtn, !savedResult && s.applyCropBtnDisabled]}
                    disabled={!savedResult || savingCrop}
                    onPress={() => {
                      if (savedResult) onApply(savedResult);
                    }}
                  >
                    <Ionicons name="checkmark-done" size={18} color="#FFFFFF" />
                    <Text style={s.applyCropBtnTxt}>2. Apply</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FDF4FF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E9D5FF',
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#EEF2FF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerCenter: {
    flex: 1,
    marginHorizontal: 10,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#1E1B4B',
  },
  headerSub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#7C3AED',
    marginTop: 1,
  },
  urlChipBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: '#F3E8FF',
    borderWidth: 1,
    borderColor: '#D8B4FE',
  },
  urlChipTxt: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6B21A8',
  },
  flowBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: '#FAF5FF',
    borderBottomWidth: 1,
    borderBottomColor: '#F3E8FF',
    gap: 4,
  },
  flowPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
  },
  flowPillActive: {
    backgroundColor: '#7C3AED',
  },
  flowPillDone: {
    backgroundColor: '#DCFCE7',
  },
  flowPillTxt: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  flowPillTxtActive: {
    color: '#FFFFFF',
  },
  flowPillTxtDone: {
    color: '#15803D',
  },
  flowArrow: {
    fontSize: 14,
    fontWeight: '700',
    color: '#94A3B8',
  },
  gridPad: {
    padding: 12,
    paddingBottom: 28,
  },
  colGap: {
    gap: 10,
    marginBottom: 10,
  },
  folderCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1.2,
    borderColor: '#E9D5FF',
    elevation: 2,
  },
  folderCardCurrent: {
    borderColor: '#7C3AED',
    backgroundColor: '#FAF5FF',
  },
  folderIconWrap: {
    marginBottom: 8,
  },
  folderThumb: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 2,
    borderColor: '#C084FC',
  },
  folderAvatarCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    justifyContent: 'center',
    alignItems: 'center',
  },
  folderAvatarLetter: {
    fontSize: 26,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  folderName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E1B4B',
  },
  folderSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  currentBadge: {
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: '#EDE9FE',
  },
  currentBadgeTxt: {
    fontSize: 10,
    fontWeight: '700',
    color: '#6D28D9',
  },
  styleThumbWrap: {
    width: '100%',
    height: 92,
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 8,
    backgroundColor: '#F3E8FF',
  },
  styleThumb: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  stylePlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoGridPad: {
    padding: 12,
    paddingBottom: 28,
  },
  photoRowGap: {
    gap: 8,
    marginBottom: 8,
  },
  photoTile: {
    width: PHOTO_SIZE,
    height: PHOTO_SIZE,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#E2E8F0',
    borderWidth: 1,
    borderColor: '#E9D5FF',
  },
  photoTileImg: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  centerFill: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  loadingTxt: {
    marginTop: 10,
    fontSize: 13,
    fontWeight: '600',
    color: '#5B21B6',
  },
  emptyTxt: {
    marginTop: 10,
    fontSize: 14,
    fontWeight: '600',
    color: '#475569',
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: 14,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: '#7C3AED',
  },
  retryBtnTxt: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  cropContainer: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  cropHint: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4C1D95',
    textAlign: 'center',
    marginBottom: 12,
  },
  cropViewport: {
    width: CROP_BOX,
    height: CROP_BOX,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#7C3AED',
  },
  cropCircleGuide: {
    position: 'absolute',
    width: CROP_BOX - 12,
    height: CROP_BOX - 12,
    borderRadius: (CROP_BOX - 12) / 2,
    borderWidth: 2.5,
    borderColor: 'rgba(255, 255, 255, 0.92)',
  },
  cropCornerBox: {
    position: 'absolute',
    inset: 0,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
  },
  zoomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
  },
  zoomBtn: {
    width: 38,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    justifyContent: 'center',
    alignItems: 'center',
  },
  zoomPreset: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
  },
  zoomPresetActive: {
    backgroundColor: '#7C3AED',
    borderColor: '#7C3AED',
  },
  zoomPresetTxt: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4C1D95',
  },
  zoomPresetTxtActive: {
    color: '#FFFFFF',
  },
  savedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
    padding: 10,
    width: '100%',
    borderRadius: 14,
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  savedMiniThumb: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: '#16A34A',
  },
  savedTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#166534',
  },
  savedSub: {
    fontSize: 11,
    color: '#15803D',
    marginTop: 2,
  },
  unsavedHintBox: {
    marginTop: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    width: '100%',
    borderRadius: 12,
    backgroundColor: '#F3E8FF',
    borderWidth: 1,
    borderColor: '#E9D5FF',
  },
  unsavedHintTxt: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#6B21A8',
    textAlign: 'center',
  },
  bottomActionRow: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
    marginTop: 'auto',
    marginBottom: 14,
  },
  saveCropBtn: {
    flex: 1,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#0284C7',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    elevation: 2,
  },
  saveCropBtnDone: {
    backgroundColor: '#16A34A',
  },
  saveCropBtnTxt: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  applyCropBtn: {
    flex: 1,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#7C3AED',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    elevation: 2,
  },
  applyCropBtnDisabled: {
    backgroundColor: '#CBD5E1',
    elevation: 0,
  },
  applyCropBtnTxt: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
});
