import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Clipboard,
  Image,
  KeyboardAvoidingView,
  NativeModules,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { ParamsStore } from '../context/params-store';
import { ALL_PERSONAS, type Persona } from '../constants/personas';
import CloudAvatarPickerModal from '../components/CloudAvatarPickerModal';
import ExistingCharacterPickerModal, { type LoadedCharacterItem } from '../components/ExistingCharacterPickerModal';
import {
  ACTIVE_CLOUD_STYLES,
  AVATAR_COLORS,
  BODY_TYPE_OPTIONS,
  DETAIL_CATEGORIES,
  ETHNICITY_OPTIONS,
  EYE_COLOR_OPTIONS,
  GENDER_OPTIONS,
  HAIR_COLOR_OPTIONS,
  HAIR_STYLE_OPTIONS,
  INITIAL_WIZARD_STATE,
  LANGUAGE_OPTIONS,
  LOWER_BUILD_OPTIONS,
  OUTFIT_OPTIONS,
  RANDOM_NAMES_FEMALE,
  RANDOM_NAMES_MALE,
  SKIN_TONE_OPTIONS,
  STYLE_OPTIONS,
  UPPER_BUILD_OPTIONS,
  WIZARD_IMAGES,
  buildRandomWizardState,
  buildWizardDescriptions,
  pickRandom,
  type DetailCategoryKey,
  type DetailCategoryMeta,
  type WizardState,
} from '../constants/character-wizard-data';
import {
  CARD_BG,
  CARD_BORDER,
  ChipImageActionModal,
  ColorSwatchRow,
  DetailPickerModal,
  HorizontalImageChipRow,
  ImageChipGrid,
  PINK,
  PINK_SOFT,
} from '../components/WizardChipCards';
import WizardChipCropModal, { deleteLocalChipFile } from '../components/WizardChipCropModal';
import {
  createCloudinaryFolder,
  generateAndSaveCharacterChip,
  generateImage,
  getCloudinaryMeta,
  generateImageHuggingFace,
  runServerFaceSwap,
  setCloudinaryMeta,
  trackCloudinaryUpload,
  uploadToCloudinary,
  uploadUriToCloudinary,
} from '../services/api';

const TOTAL_STEPS = 6;
const CUSTOM_CHIP_IMAGES_KEY = 'wizard_custom_chip_images_v1';
const CUSTOM_CHIP_CLOUD_KEY = 'wizard_custom_chip_cloud_v1';
const CHIPS_CLOUDINARY_FOLDER = 'my-girls/chips-image';

function avProfileHash(uri: string) {
  return uri.replace(/[^a-zA-Z0-9]/g, '').slice(-24);
}

function buildReflectionBlock(opts: {
  name: string;
  faceDesc: string;
  bodyDesc: string;
  attireDesc: string;
  imagePrompt: string;
}) {
  return [
    `[Wizard Look — ${opts.name}]`,
    `FACE: ${opts.faceDesc}`,
    `BODY: ${opts.bodyDesc}`,
    `ATTIRE: ${opts.attireDesc}`,
    `FULL PROMPT: ${opts.imagePrompt}`,
    '[/Wizard Look]',
  ].join('\n');
}

function mergeAvatarReflectionPrompt(existing: string | undefined, block: string) {
  const prev = (existing || '').trim();
  if (!prev) return block;
  const cleaned = prev.replace(/\[Wizard Look[\s\S]*?\[\/Wizard Look\]/g, '').trim();
  return cleaned ? `${cleaned}\n\n${block}` : block;
}
const AGES = Array.from({ length: 28 }, (_, i) => 18 + i); // 18..45

type GeneratedAvatar = {
  previewUri: string;
  b64?: string;
  mimeType?: string;
  remoteUrl?: string;
};

const STEP_TITLES: Record<number, { title: string; subtitle: string }> = {
  1: { title: 'Create Your AI', subtitle: 'Choose gender & visual style' },
  2: { title: 'Ethnicity & Skin', subtitle: 'Select heritage and skin tone' },
  3: { title: 'Hair & Eyes', subtitle: 'Pick hairstyle, hair & eye color' },
  4: { title: 'Body & Outfit', subtitle: 'Choose build & default attire' },
  5: { title: 'Personality', subtitle: 'Name, age & character traits' },
  6: { title: 'Meet Your AI', subtitle: 'Generate avatar & bring to life' },
};

export default function CreateCharacterWizardScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ editId?: string }>();
  const initialEditId = typeof params.editId === 'string' ? params.editId : '';
  const { width: windowWidth } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);

  const [step, setStep] = useState(1);
  const [state, setState] = useState<WizardState>(INITIAL_WIZARD_STATE);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [activeDetailKey, setActiveDetailKey] = useState<DetailCategoryKey | null>(null);
  const [previewTab, setPreviewTab] = useState<'appearance' | 'personality'>('appearance');

  const [hfToken, setHfToken] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<GeneratedAvatar | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genStatus, setGenStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState('');
  const [showCloudPicker, setShowCloudPicker] = useState(false);
  const [cloudPickerTarget, setCloudPickerTarget] = useState<'avatar' | 'chip' | 'sourceFace'>('avatar');
  const [wizardMode, setWizardMode] = useState<'new' | 'existing'>(initialEditId ? 'existing' : 'new');
  const [allCharacters, setAllCharacters] = useState<LoadedCharacterItem[]>([]);
  const [selectedExisting, setSelectedExisting] = useState<LoadedCharacterItem | null>(null);
  const [showCharPicker, setShowCharPicker] = useState(false);

  // Step 1 Optional Source Face Reference (Face Lock)
  const [sourceFaceUri, setSourceFaceUri] = useState<string | null>(null);
  const [sourceFaceRemoteUrl, setSourceFaceRemoteUrl] = useState<string | null>(null);
  const [autoFaceLock, setAutoFaceLock] = useState(true);

  // Step 6 Save Slot Toggles (Normal / Prasana / Main / Avatar Reflection)
  const [saveToNormal, setSaveToNormal] = useState(true);
  const [saveToPrasana, setSaveToPrasana] = useState(true);
  const [saveToMain, setSaveToMain] = useState(!initialEditId);
  const [saveToReflection, setSaveToReflection] = useState(true);
  const [customChipImages, setCustomChipImages] = useState<Record<string, string>>({});
  const [customChipCloudUrls, setCustomChipCloudUrls] = useState<Record<string, string>>({});
  const [chipSyncStatus, setChipSyncStatus] = useState<string>('');
  const chipCloudRef = useRef<Record<string, string>>({});
  chipCloudRef.current = customChipCloudUrls;
  const [editImagesMode, setEditImagesMode] = useState(false);
  const [ethnicityCols, setEthnicityCols] = useState<3 | 4>(3);
  const [editingChip, setEditingChip] = useState<{ key: string; label: string } | null>(null);
  const [cropSession, setCropSession] = useState<{
    key: string;
    label: string;
    sourceUri: string;
    target?: 'chip' | 'sourceFace';
  } | null>(null);

  const contentWidth = Math.min(windowWidth, 640);
  const innerWidth = contentWidth - 32; // 16px horizontal padding
  const chip4Width = Math.floor((innerWidth - 8 * 3) / 4);
  const chip3Width = Math.floor((innerWidth - 8 * 2) / 3);
  const styleCardWidth = Math.floor((innerWidth - 12) / 2);

  const desc = useMemo(() => buildWizardDescriptions(state), [state]);

  const activeCategory: DetailCategoryMeta | null = useMemo(
    () => DETAIL_CATEGORIES.find(c => c.key === activeDetailKey) ?? null,
    [activeDetailKey],
  );

  // Load saved HuggingFace token (same keys used in prompt-image.tsx / keys.tsx)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [raw, legacy] = await Promise.all([
          AsyncStorage.getItem('api_keys_store'),
          AsyncStorage.getItem('hf_api_key'),
        ]);
        let token: string | null = null;
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, string>;
          token = parsed.hf || parsed.huggingface || null;
        }
        if (!token && legacy) token = legacy;
        if (active) setHfToken(token?.trim() || null);
      } catch {}
      try {
        const [chipRaw, cloudRaw] = await Promise.all([
          AsyncStorage.getItem(CUSTOM_CHIP_IMAGES_KEY),
          AsyncStorage.getItem(CUSTOM_CHIP_CLOUD_KEY),
        ]);
        const localMap: Record<string, string> =
          chipRaw ? (JSON.parse(chipRaw) as Record<string, string>) : {};
        let cloudMap: Record<string, string> =
          cloudRaw ? (JSON.parse(cloudRaw) as Record<string, string>) : {};
        if (!localMap || typeof localMap !== 'object' || Array.isArray(localMap)) {
          throw new Error('bad local map');
        }
        if (!cloudMap || typeof cloudMap !== 'object' || Array.isArray(cloudMap)) {
          cloudMap = {};
        }

        // Validate local file:// paths; fall back to cached Cloudinary URL if missing
        const validated: Record<string, string> = {};
        for (const [k, uri] of Object.entries(localMap)) {
          if (!uri) continue;
          if (uri.startsWith('http://') || uri.startsWith('https://')) {
            validated[k] = uri;
            if (!cloudMap[k]) cloudMap[k] = uri;
          } else {
            const info = await FileSystem.getInfoAsync(uri).catch(() => ({ exists: false }));
            if (info.exists) {
              validated[k] = uri;
            } else if (cloudMap[k]) {
              validated[k] = cloudMap[k];
            }
          }
        }
        for (const [k, url] of Object.entries(cloudMap)) {
          if (!validated[k] && url) validated[k] = url;
        }
        if (active) {
          setCustomChipImages(validated);
          setCustomChipCloudUrls(cloudMap);
          chipCloudRef.current = cloudMap;
        }

        // Restore permanent chip images from Cloudinary meta (survives uninstall / reinstall!)
        getCloudinaryMeta(CUSTOM_CHIP_IMAGES_KEY)
          .then(async remote => {
            if (!active || !remote || typeof remote !== 'object' || Array.isArray(remote)) return;
            const remoteMap = remote as Record<string, string>;
            const mergedCloud = { ...remoteMap, ...cloudMap };
            const mergedDisplay = { ...validated };
            let changed = false;
            for (const [k, url] of Object.entries(remoteMap)) {
              if (typeof url !== 'string' || !url.startsWith('http')) continue;
              if (!mergedDisplay[k]) {
                mergedDisplay[k] = url;
                changed = true;
              }
              if (cloudMap[k] !== url) {
                mergedCloud[k] = cloudMap[k] || url;
                changed = true;
              }
            }
            if (changed && active) {
              setCustomChipImages(mergedDisplay);
              setCustomChipCloudUrls(mergedCloud);
              chipCloudRef.current = mergedCloud;
              await Promise.all([
                AsyncStorage.setItem(CUSTOM_CHIP_IMAGES_KEY, JSON.stringify(mergedDisplay)),
                AsyncStorage.setItem(CUSTOM_CHIP_CLOUD_KEY, JSON.stringify(mergedCloud)),
              ]).catch(() => {});
            }

            // Quietly upload any previously offline local-only chip images to my-girls/chips-image
            const pendingKeys = Object.keys(mergedDisplay).filter(
              k => mergedDisplay[k] && !mergedDisplay[k].startsWith('http') && !mergedCloud[k],
            );
            if (pendingKeys.length > 0 && active) {
              createCloudinaryFolder(CHIPS_CLOUDINARY_FOLDER).catch(() => {});
              const updatedCloud = { ...mergedCloud };
              let uploadedAny = false;
              for (const k of pendingKeys) {
                try {
                  const up = await uploadUriToCloudinary(
                    mergedDisplay[k],
                    'image/jpeg',
                    CHIPS_CLOUDINARY_FOLDER,
                  );
                  if (up.url) {
                    updatedCloud[k] = up.url;
                    uploadedAny = true;
                    trackCloudinaryUpload(CHIPS_CLOUDINARY_FOLDER, up.public_id, up.url).catch(() => {});
                  }
                } catch {}
              }
              if (uploadedAny && active) {
                setCustomChipCloudUrls(updatedCloud);
                chipCloudRef.current = updatedCloud;
                await AsyncStorage.setItem(CUSTOM_CHIP_CLOUD_KEY, JSON.stringify(updatedCloud)).catch(() => {});
                setCloudinaryMeta(CUSTOM_CHIP_IMAGES_KEY, updatedCloud).catch(() => {});
              }
            }
          })
          .catch(() => {});
      } catch {}
      try {
        const customRaw = await AsyncStorage.getItem('custom_personas_v1');
        const customs: Persona[] = customRaw ? JSON.parse(customRaw) : [];
        const combined: Persona[] = [...ALL_PERSONAS, ...(Array.isArray(customs) ? customs : [])];
        const editKeys = combined.map(p => `persona_edit_${p.id}`);
        const pairs = await AsyncStorage.multiGet(editKeys);
        const loaded: LoadedCharacterItem[] = combined.map((p, idx) => {
          let editData: Record<string, any> = {};
          try {
            if (pairs[idx]?.[1]) editData = JSON.parse(pairs[idx][1] as string);
          } catch {}
          return {
            persona: p,
            displayName: (editData.name || p.name || '').trim() || p.name,
            mainAvatar: editData.avatarPhotoUri || p.avatarPhotoUri || undefined,
            normalAvatar: editData.normalAvatarUri || undefined,
            presanaAvatar: editData.presanaAvatarUri || undefined,
            relationship: editData.relationship || p.relationship || '',
            occupation: p.profession || '',
            editData,
          };
        });
        if (active) {
          setAllCharacters(loaded);
          if (initialEditId) {
            const match = loaded.find(c => c.persona.id === initialEditId);
            if (match) {
              setWizardMode('existing');
              setSelectedExisting(match);
              setSaveToMain(false);
              setSaveToNormal(true);
              setSaveToPrasana(true);
              setSaveToReflection(true);
              setState(prev => ({
                ...prev,
                name: match.displayName,
                gender: match.persona.gender === 'male' ? 'male' : 'female',
                relationship: match.relationship || prev.relationship,
                occupation: match.occupation || prev.occupation,
              }));
              const face = match.mainAvatar || match.normalAvatar || match.presanaAvatar;
              if (face) {
                setSourceFaceUri(face);
                setSourceFaceRemoteUrl(face.startsWith('http') ? face : null);
              }
            }
          }
        }
      } catch {}
    })();
    return () => {
      active = false;
    };
  }, []);

  const goToStep = useCallback((next: number) => {
    const clamped = Math.max(1, Math.min(TOTAL_STEPS, next));
    setStep(clamped);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, []);

  const handleBack = useCallback(() => {
    if (step > 1) {
      goToStep(step - 1);
      return true;
    }
    router.back();
    return true;
  }, [step, goToStep, router]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', handleBack);
    return () => sub.remove();
  }, [handleBack]);

  const patch = useCallback(<K extends keyof WizardState>(key: K, value: WizardState[K]) => {
    setState(prev => ({ ...prev, [key]: value }));
  }, []);

  const handleDesignWithAI = useCallback(() => {
    const next = buildRandomWizardState(state.gender);
    setState(next);
    setAvatar(null);
    goToStep(6);
  }, [state.gender, goToStep]);

  const handleRandomName = useCallback(() => {
    const pool = state.gender === 'male' ? RANDOM_NAMES_MALE : RANDOM_NAMES_FEMALE;
    const filtered = pool.filter(n => n !== state.name);
    patch('name', pickRandom(filtered.length ? filtered : pool));
  }, [state.gender, state.name, patch]);

  const handleSelectExistingCharacter = useCallback((item: LoadedCharacterItem) => {
    setWizardMode('existing');
    setSelectedExisting(item);
    setSaveToNormal(true);
    setSaveToPrasana(true);
    setSaveToReflection(true);
    setSaveToMain(false);
    setState(prev => ({
      ...prev,
      name: item.displayName,
      gender: item.persona.gender === 'male' ? 'male' : 'female',
      relationship: item.relationship || prev.relationship,
      occupation: item.occupation || prev.occupation,
    }));
    const face = item.mainAvatar || item.normalAvatar || item.presanaAvatar || null;
    setSourceFaceUri(face);
    setSourceFaceRemoteUrl(face && face.startsWith('http') ? face : null);
  }, []);

  const handlePickSourceFaceGallery = useCallback(async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
      });
      if (!res.canceled && res.assets?.[0]?.uri) {
        setCropSession({
          key: 'source_face_ref',
          label: 'Source Face',
          sourceUri: res.assets[0].uri,
          target: 'sourceFace',
        });
      }
    } catch (e: any) {
      Alert.alert('Gallery Error', e?.message || 'Face photo select முடியவில்லை.');
    }
  }, []);

  const toFaceDataOrUrl = useCallback(async (uri: string): Promise<string> => {
    if (uri.startsWith('http://') || uri.startsWith('https://') || uri.startsWith('data:')) {
      return uri;
    }
    const b64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return `data:image/jpeg;base64,${b64}`;
  }, []);

  const ensureHttpsUrl = useCallback(async (uri: string | null, cachedRemote?: string | null): Promise<string> => {
    if (cachedRemote && cachedRemote.startsWith('http')) return cachedRemote;
    if (!uri) return '';
    if (uri.startsWith('http://') || uri.startsWith('https://')) return uri;
    try {
      if (uri.startsWith('data:')) {
        const m = uri.match(/^data:([^;]+);base64,(.+)$/);
        if (m) {
          const up = await uploadToCloudinary(m[2], m[1], 'my-girls/avatars');
          trackCloudinaryUpload('my-girls/avatars', up.public_id, up.url).catch(() => {});
          return up.url;
        }
      } else {
        const up = await uploadUriToCloudinary(uri, 'image/jpeg', 'my-girls/avatars');
        trackCloudinaryUpload('my-girls/avatars', up.public_id, up.url).catch(() => {});
        return up.url;
      }
    } catch {}
    return '';
  }, []);

  const handleGenerateAvatar = useCallback(async () => {
    if (generating) return;
    setGenerating(true);
    setGenStatus(hfToken ? 'HuggingFace-ல் portrait உருவாகுது...' : 'AI Server-ல் portrait உருவாகுது...');
    try {
      let result: { b64_json: string; mimeType: string } | null = null;
      if (hfToken) {
        try {
          result = await generateImageHuggingFace(
            desc.imagePrompt,
            hfToken,
            undefined,
            msg => setGenStatus(msg),
          );
        } catch {
          setGenStatus('Backup AI server முயற்சிக்கிறது...');
        }
      }
      if (!result) {
        result = await generateImage({
          imgFace: desc.faceDesc,
          imgBody: desc.bodyDesc,
          imgAttire: desc.attireDesc,
          imagePrompt: desc.imagePrompt,
          personaName: desc.personaName,
          mode: 'single',
        });
      }
      const mime = result.mimeType || 'image/jpeg';
      const baseDataUri = `data:${mime};base64,${result.b64_json}`;
      setAvatar({
        previewUri: baseDataUri,
        b64: result.b64_json,
        mimeType: mime,
      });

      // Step B: Auto Face-Lock via Render /api/face-swap when Source Face is provided
      if (sourceFaceUri && autoFaceLock) {
        setGenStatus('Step 2/2: Source face apply ஆகுது...');
        try {
          const faceInput = await toFaceDataOrUrl(sourceFaceRemoteUrl || sourceFaceUri);
          const swapped = await runServerFaceSwap(
            faceInput,
            baseDataUri,
            hfToken,
            msg => setGenStatus(`Step 2/2: ${msg}`),
          );
          if (swapped.resultUrl) {
            setAvatar({
              previewUri: swapped.resultUrl,
              remoteUrl: swapped.resultUrl.startsWith('http') ? swapped.resultUrl : undefined,
              b64: swapped.resultUrl.startsWith('data:')
                ? swapped.resultUrl.split(',')[1]
                : undefined,
              mimeType: 'image/jpeg',
            });
          }
        } catch (swapErr: any) {
          Alert.alert(
            'Base Image Ready (Face-Swap Busy)',
            `புதிய body/hair/outfit image உருவாச்சு! ஆனால் free Face-Swap server busy (${swapErr?.message || 'timeout'}). கீழே உள்ள "Face Swap" அல்லது "Cloud Dream" button-ஐ 1-tap பண்ணி முகம் apply பண்ணலாம்.`,
          );
        }
      }
    } catch (err: any) {
      Alert.alert(
        'Generate முடியவில்லை',
        err?.message || 'AI image generation தோல்வியடைந்தது. Gallery, Cloud அல்லது Cloud Dream பயன்படுத்தலாம்.',
      );
    } finally {
      setGenerating(false);
      setGenStatus('');
    }
  }, [generating, hfToken, desc, sourceFaceUri, sourceFaceRemoteUrl, autoFaceLock, toFaceDataOrUrl]);

  const handleOpenCloudDream = useCallback(async () => {
    const studio = (
      NativeModules as {
        CloudDreamStudio?: {
          openCloudDream?: () => Promise<boolean>;
          openCloudDreamWithOptions?: (opts: Record<string, string>) => Promise<boolean>;
        };
      }
    ).CloudDreamStudio;

    if (!studio?.openCloudDreamWithOptions && !studio?.openCloudDream) {
      Alert.alert('Cloud Dream Studio', 'இந்த build-ல் Cloud Dream Studio native module இல்லை.');
      return;
    }
    try {
      Clipboard.setString(desc.imagePrompt);
      const opts: Record<string, string> = {
        prompt: desc.imagePrompt,
        characterName: desc.personaName,
      };
      if (sourceFaceUri) {
        setGenStatus('Source face Cloud-க்கு அனுப்பப்படுது...');
        const faceHttps = await ensureHttpsUrl(sourceFaceUri, sourceFaceRemoteUrl);
        if (faceHttps) {
          setSourceFaceRemoteUrl(faceHttps);
          opts.faceUrl = faceHttps;
          opts.sourceUrl = faceHttps;
        }
        setGenStatus('');
      }
      if (studio.openCloudDreamWithOptions) {
        await studio.openCloudDreamWithOptions(opts);
      } else {
        await studio.openCloudDream?.();
      }
    } catch (e: any) {
      setGenStatus('');
      Alert.alert('Cloud Dream Studio', e?.message || 'App open ஆகவில்லை.');
    }
  }, [desc.imagePrompt, desc.personaName, sourceFaceUri, sourceFaceRemoteUrl, ensureHttpsUrl]);

  const handleOpenFaceSwapApp = useCallback(async () => {
    const studio = (
      NativeModules as {
        FaceFusionStudio?: {
          openFaceFusion?: () => Promise<boolean>;
          openFaceFusionWithOptions?: (opts: Record<string, string>) => Promise<boolean>;
        };
      }
    ).FaceFusionStudio;
    try {
      Clipboard.setString(desc.imagePrompt);
      const opts: Record<string, string> = {
        characterName: desc.personaName,
        prompt: desc.imagePrompt,
      };
      if (sourceFaceUri) {
        const fUrl = await ensureHttpsUrl(sourceFaceUri, sourceFaceRemoteUrl);
        if (fUrl) {
          setSourceFaceRemoteUrl(fUrl);
          opts.sourceUrl = fUrl;
        }
      }
      if (avatar?.previewUri) {
        const tUrl = await ensureHttpsUrl(avatar.previewUri, avatar.remoteUrl);
        if (tUrl) opts.targetUrl = tUrl;
      }
      if (Platform.OS === 'android' && studio?.openFaceFusionWithOptions) {
        await studio.openFaceFusionWithOptions(opts);
      } else if (Platform.OS === 'android' && studio?.openFaceFusion) {
        await studio.openFaceFusion();
      } else {
        router.push('/face-swap' as any);
      }
    } catch {
      router.push('/face-swap' as any);
    }
  }, [desc.imagePrompt, desc.personaName, sourceFaceUri, sourceFaceRemoteUrl, avatar, ensureHttpsUrl, router]);

  const handlePickGallery = useCallback(async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [3, 4],
        quality: 0.85,
      });
      if (!res.canceled && res.assets?.[0]?.uri) {
        const asset = res.assets[0];
        setAvatar({
          previewUri: asset.uri,
          mimeType: asset.mimeType || 'image/jpeg',
        });
      }
    } catch (e: any) {
      Alert.alert('Gallery Error', e?.message || 'Photo select பண்ண முடியவில்லை.');
    }
  }, []);

  const persistChipImages = useCallback(async (next: Record<string, string>) => {
    setCustomChipImages(next);
    await AsyncStorage.setItem(CUSTOM_CHIP_IMAGES_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const backupChipImageToCloudinary = useCallback(async (chipKey: string, localUri: string) => {
    setChipSyncStatus('☁️ Cloudinary-ல் save ஆகுது...');
    try {
      createCloudinaryFolder(CHIPS_CLOUDINARY_FOLDER).catch(() => {});
      const up = await uploadUriToCloudinary(localUri, 'image/jpeg', CHIPS_CLOUDINARY_FOLDER);
      if (up.url) {
        trackCloudinaryUpload(CHIPS_CLOUDINARY_FOLDER, up.public_id, up.url).catch(() => {});
        const nextCloud = { ...chipCloudRef.current, [chipKey]: up.url };
        chipCloudRef.current = nextCloud;
        setCustomChipCloudUrls(nextCloud);
        await AsyncStorage.setItem(CUSTOM_CHIP_CLOUD_KEY, JSON.stringify(nextCloud)).catch(() => {});
        await setCloudinaryMeta(CUSTOM_CHIP_IMAGES_KEY, nextCloud).catch(() => {});
        setChipSyncStatus('☁️ Cloudinary permanent save ✓');
        setTimeout(() => setChipSyncStatus(prev => (prev.includes('✓') ? '' : prev)), 2600);
        return;
      }
    } catch {
      setChipSyncStatus('⚠️ Local saved (online வந்ததும் auto-sync ஆகும்)');
      setTimeout(() => setChipSyncStatus(prev => (prev.includes('Local') ? '' : prev)), 3200);
    }
  }, []);

  const handleOpenChipEditor = useCallback((chipKey: string, chipLabel: string) => {
    setEditingChip({ key: chipKey, label: chipLabel });
  }, []);

  const handlePickChipFromGallery = useCallback(async () => {
    const target = editingChip;
    if (!target) return;
    setEditingChip(null);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
      });
      if (!res.canceled && res.assets?.[0]?.uri) {
        setCropSession({
          key: target.key,
          label: target.label,
          sourceUri: res.assets[0].uri,
        });
      }
    } catch (e: any) {
      Alert.alert('Gallery Error', e?.message || 'Image select பண்ண முடியவில்லை.');
    }
  }, [editingChip]);

  const handlePickChipFromCloud = useCallback(() => {
    if (!editingChip) return;
    setCloudPickerTarget('chip');
    setShowCloudPicker(true);
  }, [editingChip]);

  const handleRecropCurrentChip = useCallback(() => {
    const target = editingChip;
    if (!target) return;
    const uri = customChipImages[target.key];
    setEditingChip(null);
    if (uri) {
      setCropSession({ key: target.key, label: target.label, sourceUri: uri });
    }
  }, [editingChip, customChipImages]);

  const handleResetChipImage = useCallback(async () => {
    const target = editingChip;
    if (!target) return;
    setEditingChip(null);
    const prevUri = customChipImages[target.key];
    const next = { ...customChipImages };
    delete next[target.key];
    await persistChipImages(next);
    await deleteLocalChipFile(prevUri);
    // Also remove from permanent Cloudinary meta so reset stays after reinstall
    const nextCloud = { ...chipCloudRef.current };
    if (nextCloud[target.key]) {
      delete nextCloud[target.key];
      chipCloudRef.current = nextCloud;
      setCustomChipCloudUrls(nextCloud);
      await AsyncStorage.setItem(CUSTOM_CHIP_CLOUD_KEY, JSON.stringify(nextCloud)).catch(() => {});
      setCloudinaryMeta(CUSTOM_CHIP_IMAGES_KEY, nextCloud).catch(() => {});
    }
  }, [editingChip, customChipImages, persistChipImages]);

  const handleBringToLife = useCallback(async () => {
    if (saving) return;
    const finalName = state.name.trim();
    if (!finalName) {
      Alert.alert('பெயர் வேணும்', 'Character பெயர் type பண்ணுங்க (Step 5).');
      goToStep(5);
      return;
    }

    setSaving(true);
    try {
      let finalAvatarUrl = avatar?.remoteUrl || '';

      // Upload generated / gallery avatar to Cloudinary my-girls/avatars (if any)
      if (!finalAvatarUrl && avatar) {
        setSaveStatus('Avatar Cloud-ல் save ஆகுது...');
        try {
          if (avatar.b64) {
            const up = await uploadToCloudinary(
              avatar.b64,
              avatar.mimeType || 'image/jpeg',
              'my-girls/avatars',
            );
            finalAvatarUrl = up.url;
            trackCloudinaryUpload('my-girls/avatars', up.public_id, up.url).catch(() => {});
          } else if (avatar.previewUri && !avatar.previewUri.startsWith('http')) {
            const up = await uploadUriToCloudinary(
              avatar.previewUri,
              avatar.mimeType || 'image/jpeg',
              'my-girls/avatars',
            );
            finalAvatarUrl = up.url;
            trackCloudinaryUpload('my-girls/avatars', up.public_id, up.url).catch(() => {});
          } else if (avatar.previewUri.startsWith('http')) {
            finalAvatarUrl = avatar.previewUri;
          }
        } catch {
          finalAvatarUrl = avatar.previewUri;
        }
      }

      const reflectionBlock = buildReflectionBlock({
        name: finalName,
        faceDesc: desc.faceDesc,
        bodyDesc: desc.bodyDesc,
        attireDesc: desc.attireDesc,
        imagePrompt: desc.imagePrompt,
      });

      const writeSlotReflectionCaches = async (uris: {
        main?: string;
        normal?: string;
        presana?: string;
      }) => {
        if (!saveToReflection) return;
        const writes: [string, string][] = [];
        if (saveToMain && uris.main) {
          writes.push([`avprofile_edit_avprofile_chmain_${avProfileHash(uris.main)}`, reflectionBlock]);
        }
        if (saveToNormal && uris.normal) {
          writes.push([`avprofile_edit_avprofile_chnorm_${avProfileHash(uris.normal)}`, reflectionBlock]);
        }
        if (saveToPrasana && uris.presana) {
          writes.push([`avprofile_edit_avprofile_chpres_${avProfileHash(uris.presana)}`, reflectionBlock]);
        }
        if (writes.length > 0) {
          await AsyncStorage.multiSet(writes).catch(() => {});
        }
      };

      // ── EXISTING CHARACTER UPDATE ────────────────────────────
      if (wizardMode === 'existing' && selectedExisting) {
        const targetId = selectedExisting.persona.id;
        setSaveStatus(`${finalName} — Normal / Prasana / Reflection update ஆகுது...`);
        const prevRaw = await AsyncStorage.getItem(`persona_edit_${targetId}`).catch(() => null);
        const prevData: Record<string, any> = prevRaw
          ? JSON.parse(prevRaw)
          : { ...(selectedExisting.editData || {}) };

        const nextMain =
          finalAvatarUrl && saveToMain
            ? finalAvatarUrl
            : (prevData.avatarPhotoUri || selectedExisting.mainAvatar || '');
        const nextNormal =
          finalAvatarUrl && saveToNormal
            ? finalAvatarUrl
            : (prevData.normalAvatarUri || selectedExisting.normalAvatar || '');
        const nextPrasana =
          finalAvatarUrl && saveToPrasana
            ? finalAvatarUrl
            : (prevData.presanaAvatarUri || selectedExisting.presanaAvatar || '');

        const mergedEdit: Record<string, any> = {
          ...prevData,
          name: prevData.name || selectedExisting.displayName,
          faceDesc: desc.faceDesc,
          bodyDesc: desc.bodyDesc,
          attireDesc: desc.attireDesc,
          imageVideoPrompt: desc.imagePrompt,
          avatarPhotoUri: nextMain || prevData.avatarPhotoUri,
          normalAvatarUri: nextNormal || prevData.normalAvatarUri,
          presanaAvatarUri: nextPrasana || prevData.presanaAvatarUri,
        };

        if (saveToReflection) {
          mergedEdit.avatarReflectionEnabled = true;
          mergedEdit.avatarReflectionPrompt = mergeAvatarReflectionPrompt(
            prevData.avatarReflectionPrompt,
            reflectionBlock,
          );
        }

        await AsyncStorage.setItem(`persona_edit_${targetId}`, JSON.stringify(mergedEdit));
        setCloudinaryMeta(`persona_edit_${targetId}`, mergedEdit).catch(() => {});
        if (nextMain && nextMain.startsWith('http')) {
          generateAndSaveCharacterChip({
            characterId: targetId,
            characterName: mergedEdit.name || finalName,
            imageUrl: nextMain,
            fallbackFaceDesc: desc.faceDesc,
          }).catch(() => {});
        }

        // Also update custom_personas_v1 if this is a custom character
        try {
          const customRaw = await AsyncStorage.getItem('custom_personas_v1');
          if (customRaw) {
            const customs: Persona[] = JSON.parse(customRaw);
            const idx = customs.findIndex(c => c.id === targetId);
            if (idx >= 0) {
              customs[idx] = {
                ...customs[idx],
                faceDesc: desc.faceDesc,
                bodyDesc: desc.bodyDesc,
                attireDesc: desc.attireDesc,
                artStyleDesc: desc.artStyleDesc,
                avatarPhotoUri: nextMain || customs[idx].avatarPhotoUri,
              };
              await AsyncStorage.setItem('custom_personas_v1', JSON.stringify(customs));
            }
          }
        } catch {}

        await writeSlotReflectionCaches({
          main: nextMain || undefined,
          normal: nextNormal || undefined,
          presana: nextPrasana || undefined,
        });

        await AsyncStorage.setItem(`last_chat_time_${targetId}`, Date.now().toString()).catch(() => {});
        ParamsStore.setChatParams({
          personaId: targetId,
          provider: 'gemini',
          providerLabel: mergedEdit.name || finalName,
        });
        ParamsStore.setPendingPhotoStyle('');
        router.replace('/chat');
        return;
      }

      // ── NEW CHARACTER CREATION ───────────────────────────────
      const slug = finalName
        .toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9-]/g, '');
      const id = `custom_${slug || 'ai'}_${Date.now().toString(36)}`;
      const avatarColor = pickRandom(AVATAR_COLORS);
      const avatarLetter = finalName.charAt(0).toUpperCase();

      setSaveStatus('Character சேமிக்கப்படுகிறது...');
      const newPersona: Persona = {
        id,
        name: finalName,
        emoji: state.style === 'anime' ? '🌸' : '✨',
        avatarColor,
        avatarLetter,
        lastMsg: desc.greeting,
        time: 'now',
        prompt: desc.systemPrompt,
        gender: state.gender === 'male' ? 'male' : 'female',
        profession: state.occupation,
        relationship: state.relationship,
        greeting: desc.greeting,
        faceDesc: desc.faceDesc,
        bodyDesc: desc.bodyDesc,
        attireDesc: desc.attireDesc,
        artStyleDesc: desc.artStyleDesc,
        avatarPhotoUri: finalAvatarUrl || undefined,
      };

      const existingRaw = await AsyncStorage.getItem('custom_personas_v1').catch(() => null);
      const existing: Persona[] = existingRaw ? JSON.parse(existingRaw) : [];
      await AsyncStorage.setItem('custom_personas_v1', JSON.stringify([...existing, newPersona]));

      const mainUri = saveToMain ? finalAvatarUrl : finalAvatarUrl;
      const normalUri = saveToNormal ? finalAvatarUrl : undefined;
      const presanaUri = saveToPrasana ? finalAvatarUrl : undefined;

      const editData = {
        name: finalName,
        avatarLetter,
        greeting: desc.greeting,
        prompt: desc.systemPrompt,
        faceDesc: desc.faceDesc,
        bodyDesc: desc.bodyDesc,
        attireDesc: desc.attireDesc,
        avatarPhotoUri: mainUri,
        normalAvatarUri: normalUri,
        presanaAvatarUri: presanaUri,
        relationship: state.relationship,
        imageVideoPrompt: desc.imagePrompt,
        avatarReflectionEnabled: saveToReflection,
        avatarReflectionPrompt: saveToReflection ? reflectionBlock : '',
      };
      await AsyncStorage.setItem(`persona_edit_${id}`, JSON.stringify(editData));
      setCloudinaryMeta(`persona_edit_${id}`, editData).catch(() => {});
      if (finalAvatarUrl?.startsWith('http') || desc.faceDesc) {
        generateAndSaveCharacterChip({
          characterId: id,
          characterName: finalName,
          imageUrl: finalAvatarUrl?.startsWith('http') ? finalAvatarUrl : undefined,
          fallbackFaceDesc: desc.faceDesc,
        }).catch(() => {});
      }

      await writeSlotReflectionCaches({
        main: mainUri || undefined,
        normal: normalUri || undefined,
        presana: presanaUri || undefined,
      });

      try {
        const cloudRaw = await AsyncStorage.getItem('cloud_custom_chars').catch(() => null);
        const cloudChars = cloudRaw ? JSON.parse(cloudRaw) : [];
        if (Array.isArray(cloudChars)) {
          const updatedCloud = [
            ...cloudChars.filter((c: any) => c?.id !== id),
            { id, name: finalName, color: avatarColor, letter: avatarLetter },
          ];
          await AsyncStorage.setItem('cloud_custom_chars', JSON.stringify(updatedCloud));
          setCloudinaryMeta('custom_chars', updatedCloud).catch(() => {});
        }
      } catch {}

      Promise.allSettled([
        createCloudinaryFolder(`my-girls/${id}`),
        createCloudinaryFolder(`my-girls/videos/${id}`),
        ...ACTIVE_CLOUD_STYLES.map(st => createCloudinaryFolder(`my-girls/${id}/${st}`)),
      ]).catch(() => {});

      await AsyncStorage.setItem(`last_chat_time_${id}`, Date.now().toString()).catch(() => {});
      ParamsStore.setChatParams({
        personaId: id,
        provider: 'gemini',
        providerLabel: finalName,
      });
      ParamsStore.setPendingPhotoStyle('');
      router.replace('/chat');
    } catch (e: any) {
      Alert.alert('Save Error', e?.message || 'Character save பண்ண முடியவில்லை.');
    } finally {
      setSaving(false);
      setSaveStatus('');
    }
  }, [saving, state, avatar, desc, goToStep, router, wizardMode, selectedExisting, saveToMain, saveToNormal, saveToPrasana, saveToReflection]);

  const headerMeta = STEP_TITLES[step];

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor="#0B0B10" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[styles.container, { width: contentWidth, alignSelf: 'center' }]}>
          {/* Top Header */}
          <View style={styles.header}>
            <TouchableOpacity
              onPress={handleBack}
              style={styles.iconBtn}
              hitSlop={8}
            >
              <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
            </TouchableOpacity>

            <View style={styles.progressWrap}>
              <View style={styles.progressBarRow}>
                {Array.from({ length: TOTAL_STEPS }, (_, idx) => {
                  const sNum = idx + 1;
                  const active = sNum <= step;
                  return (
                    <TouchableOpacity
                      key={sNum}
                      activeOpacity={0.8}
                      onPress={() => goToStep(sNum)}
                      style={[
                        styles.progressSeg,
                        active && styles.progressSegActive,
                        sNum === step && styles.progressSegCurrent,
                      ]}
                    />
                  );
                })}
              </View>
              <Text style={styles.stepCounter}>
                STEP {step} / {TOTAL_STEPS}
              </Text>
            </View>

            <TouchableOpacity
              onPress={() => router.push('/ai-girls')}
              style={styles.myGirlsBtn}
              activeOpacity={0.82}
            >
              <Ionicons name="people-outline" size={14} color="#FF7AC2" />
              <Text style={styles.myGirlsText}>My Girls</Text>
            </TouchableOpacity>
          </View>

          {/* Step Heading */}
          <View style={styles.headingBox}>
            <View style={styles.headingRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.headingTitle}>{headerMeta.title}</Text>
                <Text style={styles.headingSub}>
                  {step <= 4 && editImagesMode
                    ? 'Tap any card to pick & crop 3:4 image'
                    : headerMeta.subtitle}
                </Text>
              </View>
              {step <= 4 && (
                <TouchableOpacity
                  activeOpacity={0.82}
                  onPress={() => setEditImagesMode(v => !v)}
                  style={[
                    styles.editModePill,
                    editImagesMode && styles.editModePillActive,
                  ]}
                >
                  <Ionicons
                    name={editImagesMode ? 'checkmark' : 'crop-outline'}
                    size={13}
                    color={editImagesMode ? '#FFFFFF' : '#7DD3FC'}
                  />
                  <Text
                    style={[
                      styles.editModePillText,
                      editImagesMode && styles.editModePillTextActive,
                    ]}
                  >
                    {editImagesMode ? 'Done' : 'Edit Photos'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
            {!!chipSyncStatus && step <= 4 && (
              <View style={styles.cloudSyncBadge}>
                <Text style={styles.cloudSyncText}>{chipSyncStatus}</Text>
              </View>
            )}
          </View>

          {/* Scrollable Step Body */}
          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* STEP 1: GENDER & STYLE */}
            {step === 1 && (
              <View>
                {/* New vs Existing Character Switch */}
                <View style={styles.modeSwitchRow}>
                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={() => {
                      setWizardMode('new');
                      setSelectedExisting(null);
                      setSaveToMain(true);
                    }}
                    style={[
                      styles.modeSwitchBtn,
                      wizardMode === 'new' && styles.modeSwitchBtnActive,
                    ]}
                  >
                    <Ionicons
                      name="sparkles-outline"
                      size={14}
                      color={wizardMode === 'new' ? '#FFFFFF' : '#9CA3AF'}
                    />
                    <Text
                      style={[
                        styles.modeSwitchText,
                        wizardMode === 'new' && styles.modeSwitchTextActive,
                      ]}
                    >
                      New Character
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={() => {
                      setWizardMode('existing');
                      setShowCharPicker(true);
                    }}
                    style={[
                      styles.modeSwitchBtn,
                      wizardMode === 'existing' && styles.modeSwitchBtnActive,
                    ]}
                  >
                    <Ionicons
                      name="person-circle-outline"
                      size={15}
                      color={wizardMode === 'existing' ? '#FFFFFF' : '#9CA3AF'}
                    />
                    <Text
                      style={[
                        styles.modeSwitchText,
                        wizardMode === 'existing' && styles.modeSwitchTextActive,
                      ]}
                    >
                      Existing Character
                    </Text>
                  </TouchableOpacity>
                </View>

                {wizardMode === 'existing' && (
                  <TouchableOpacity
                    activeOpacity={0.84}
                    onPress={() => setShowCharPicker(true)}
                    style={styles.existingBanner}
                  >
                    {selectedExisting ? (
                      <>
                        {selectedExisting.mainAvatar ||
                        selectedExisting.normalAvatar ||
                        selectedExisting.presanaAvatar ? (
                          <Image
                            source={{
                              uri:
                                selectedExisting.mainAvatar ||
                                selectedExisting.normalAvatar ||
                                selectedExisting.presanaAvatar,
                            }}
                            style={styles.existingThumb}
                            resizeMode="cover"
                          />
                        ) : (
                          <View
                            style={[
                              styles.existingThumbFallback,
                              { backgroundColor: selectedExisting.persona.avatarColor || PINK },
                            ]}
                          >
                            <Text style={{ color: '#fff', fontWeight: '900', fontSize: 16 }}>
                              {selectedExisting.displayName.charAt(0).toUpperCase()}
                            </Text>
                          </View>
                        )}
                        <View style={{ flex: 1 }}>
                          <Text style={styles.existingName}>{selectedExisting.displayName}</Text>
                          <Text style={styles.existingSub}>
                            Prompt → Normal / Prasana / Reflection save ஆகும்
                          </Text>
                          {(selectedExisting.mainAvatar ||
                            selectedExisting.normalAvatar ||
                            selectedExisting.presanaAvatar) && (
                            <View style={styles.slotQuickRow}>
                              {!!selectedExisting.mainAvatar && (
                                <TouchableOpacity
                                  onPress={() => {
                                    setSourceFaceUri(selectedExisting.mainAvatar!);
                                    setSourceFaceRemoteUrl(
                                      selectedExisting.mainAvatar!.startsWith('http')
                                        ? selectedExisting.mainAvatar!
                                        : null,
                                    );
                                  }}
                                  style={[
                                    styles.slotQuickChip,
                                    sourceFaceUri === selectedExisting.mainAvatar &&
                                      styles.slotQuickChipActive,
                                  ]}
                                >
                                  <Text style={styles.slotQuickText}>Main Face</Text>
                                </TouchableOpacity>
                              )}
                              {!!selectedExisting.normalAvatar && (
                                <TouchableOpacity
                                  onPress={() => {
                                    setSourceFaceUri(selectedExisting.normalAvatar!);
                                    setSourceFaceRemoteUrl(
                                      selectedExisting.normalAvatar!.startsWith('http')
                                        ? selectedExisting.normalAvatar!
                                        : null,
                                    );
                                  }}
                                  style={[
                                    styles.slotQuickChip,
                                    sourceFaceUri === selectedExisting.normalAvatar &&
                                      styles.slotQuickChipActive,
                                  ]}
                                >
                                  <Text style={styles.slotQuickText}>Normal Face</Text>
                                </TouchableOpacity>
                              )}
                              {!!selectedExisting.presanaAvatar && (
                                <TouchableOpacity
                                  onPress={() => {
                                    setSourceFaceUri(selectedExisting.presanaAvatar!);
                                    setSourceFaceRemoteUrl(
                                      selectedExisting.presanaAvatar!.startsWith('http')
                                        ? selectedExisting.presanaAvatar!
                                        : null,
                                    );
                                  }}
                                  style={[
                                    styles.slotQuickChip,
                                    sourceFaceUri === selectedExisting.presanaAvatar &&
                                      styles.slotQuickChipActive,
                                  ]}
                                >
                                  <Text style={styles.slotQuickText}>Prasana Face</Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          )}
                        </View>
                        <Text style={styles.changeLink}>Change</Text>
                      </>
                    ) : (
                      <>
                        <Ionicons name="add-circle-outline" size={24} color={PINK} />
                        <Text style={{ color: '#E5E7EB', fontWeight: '700', flex: 1 }}>
                          Tap to choose an existing My Dream Woman character
                        </Text>
                        <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
                      </>
                    )}
                  </TouchableOpacity>
                )}

                {/* Optional Source Face Reference (Face Lock) */}
                <View style={styles.faceRefCard}>
                  <View style={styles.faceRefLeft}>
                    {sourceFaceUri ? (
                      <Image
                        source={{ uri: sourceFaceUri }}
                        style={styles.faceRefThumb}
                        resizeMode="cover"
                      />
                    ) : (
                      <View style={styles.faceRefPlaceholder}>
                        <Ionicons name="happy-outline" size={24} color="#FF7AC2" />
                        <Text style={styles.faceRefPhText}>3:4</Text>
                      </View>
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={styles.faceRefTitle}>Source Face (Optional)</Text>
                      {!!sourceFaceUri && (
                        <View style={styles.faceLockPill}>
                          <Ionicons name="lock-closed" size={9} color="#fff" />
                          <Text style={styles.faceLockPillText}>LOCKED</Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.faceRefSub}>
                      {sourceFaceUri
                        ? 'இந்த முகம் மாறாமல் Steps 2–4 style / hair / body / outfit மாறும்.'
                        : 'AI/own portrait கொடுத்தால் அதே முகத்துடன் output வரும்.'}
                    </Text>
                    <View style={styles.faceRefBtnRow}>
                      <TouchableOpacity
                        style={styles.faceRefBtn}
                        onPress={handlePickSourceFaceGallery}
                      >
                        <Ionicons name="images-outline" size={12} color="#38BDF8" />
                        <Text style={styles.faceRefBtnText}>Gallery</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.faceRefBtn}
                        onPress={() => {
                          setCloudPickerTarget('sourceFace');
                          setShowCloudPicker(true);
                        }}
                      >
                        <Ionicons name="cloud-outline" size={12} color="#34D399" />
                        <Text style={styles.faceRefBtnText}>Cloud</Text>
                      </TouchableOpacity>
                      {!!sourceFaceUri && (
                        <>
                          <TouchableOpacity
                            style={styles.faceRefBtn}
                            onPress={() =>
                              setCropSession({
                                key: 'source_face_ref',
                                label: 'Source Face',
                                sourceUri: sourceFaceUri,
                                target: 'sourceFace',
                              })
                            }
                          >
                            <Ionicons name="crop-outline" size={12} color="#C084FC" />
                            <Text style={styles.faceRefBtnText}>Crop</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.faceRefBtn, { borderColor: 'rgba(244,63,94,0.45)' }]}
                            onPress={() => {
                              setSourceFaceUri(null);
                              setSourceFaceRemoteUrl(null);
                            }}
                          >
                            <Ionicons name="close" size={12} color="#FDA4AF" />
                          </TouchableOpacity>
                        </>
                      )}
                    </View>
                  </View>
                </View>

                <Text style={styles.sectionLabel}>GENDER</Text>
                <View style={styles.genderRow}>
                  {GENDER_OPTIONS.map(g => {
                    const selected = state.gender === g.id;
                    return (
                      <TouchableOpacity
                        key={g.id}
                        activeOpacity={0.82}
                        onPress={() => patch('gender', g.id)}
                        style={[styles.genderPill, selected && styles.genderPillSelected]}
                      >
                        <Ionicons
                          name={g.icon as any}
                          size={16}
                          color={selected ? '#FFFFFF' : '#9CA3AF'}
                        />
                        <Text
                          style={[
                            styles.genderPillText,
                            selected && styles.genderPillTextSelected,
                          ]}
                        >
                          {g.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.sectionLabel, { marginTop: 22 }]}>CHOOSE STYLE</Text>
                <View style={styles.styleCardRow}>
                  {STYLE_OPTIONS.map(opt => {
                    const selected = state.style === opt.id;
                    const chipKey = `style:${opt.id}`;
                    const customUri = customChipImages[chipKey];
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        activeOpacity={0.85}
                        delayLongPress={300}
                        onPress={() => {
                          if (editImagesMode) {
                            handleOpenChipEditor(chipKey, opt.label);
                          } else {
                            patch('style', opt.id);
                          }
                        }}
                        onLongPress={() => handleOpenChipEditor(chipKey, opt.label)}
                        style={[
                          styles.styleCard,
                          {
                            width: styleCardWidth,
                            height: Math.min(320, Math.round(styleCardWidth * (4 / 3))),
                          },
                          selected && styles.styleCardSelected,
                          editImagesMode && styles.styleCardEditing,
                        ]}
                      >
                        <Image
                          source={customUri ? { uri: customUri } : WIZARD_IMAGES[opt.imageKey]}
                          style={styles.fullBleedImage}
                          resizeMode="cover"
                        />
                        <LinearGradient
                          colors={['rgba(0,0,0,0.05)', 'rgba(8,8,14,0.35)', 'rgba(8,8,14,0.95)']}
                          locations={[0, 0.55, 1]}
                          style={StyleSheet.absoluteFill}
                        />
                        {selected && !editImagesMode && (
                          <View style={styles.styleCheckBadge}>
                            <Ionicons name="checkmark" size={16} color="#FFFFFF" />
                          </View>
                        )}
                        {editImagesMode && (
                          <View style={styles.styleEditBadge}>
                            <Ionicons name="pencil" size={14} color="#FFFFFF" />
                          </View>
                        )}
                        <View style={styles.styleCardFooter}>
                          <Text style={styles.styleCardTitle}>{opt.label}</Text>
                          <Text style={styles.styleCardTagline}>{opt.tagline}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={handleDesignWithAI}
                  style={styles.designAiBtn}
                >
                  <Ionicons name="sparkles" size={17} color={PINK} />
                  <Text style={styles.designAiText}>Design with AI (1-Tap Random)</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* STEP 2: ETHNICITY & SKIN TONE */}
            {step === 2 && (
              <View>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.sectionLabel, { marginBottom: 0 }]}>ETHNICITY</Text>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setEthnicityCols(c => (c === 3 ? 4 : 3))}
                    style={styles.gridToggleBtn}
                  >
                    <Ionicons name="grid-outline" size={12} color="#D1D5DB" />
                    <Text style={styles.gridToggleText}>{ethnicityCols} Col</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.chipHintText}>
                  Long-press any card (or tap Edit Photos) to set Gallery / Cloud 3:4 photo
                </Text>
                <ImageChipGrid
                  options={ETHNICITY_OPTIONS}
                  selectedId={state.ethnicityId}
                  onSelect={id => patch('ethnicityId', id)}
                  columns={ethnicityCols}
                  wizardStyle={state.style}
                  cardWidth={ethnicityCols === 3 ? chip3Width : chip4Width}
                  customValue={state.customEthnicity}
                  onCustomChange={t => patch('customEthnicity', t)}
                  customPlaceholder="e.g. Malayali, Sri Lankan Tamil..."
                  categoryPrefix="ethnicity"
                  customImages={customChipImages}
                  editImagesMode={editImagesMode}
                  onEditChipImage={handleOpenChipEditor}
                />

                <Text style={[styles.sectionLabel, { marginTop: 22 }]}>SKIN TONE</Text>
                <ColorSwatchRow
                  options={SKIN_TONE_OPTIONS}
                  selectedId={state.skinToneId}
                  onSelect={id => patch('skinToneId', id)}
                />
              </View>
            )}

            {/* STEP 3: HAIR & EYES */}
            {step === 3 && (
              <View>
                <Text style={styles.sectionLabel}>HAIR STYLE</Text>
                <ImageChipGrid
                  options={HAIR_STYLE_OPTIONS}
                  selectedId={state.hairStyleId}
                  onSelect={id => patch('hairStyleId', id)}
                  columns={4}
                  wizardStyle={state.style}
                  cardWidth={chip4Width}
                  customValue={state.customHairStyle}
                  onCustomChange={t => patch('customHairStyle', t)}
                  customPlaceholder="e.g. Side braid with flowers..."
                  categoryPrefix="hair"
                  customImages={customChipImages}
                  editImagesMode={editImagesMode}
                  onEditChipImage={handleOpenChipEditor}
                />

                <Text style={[styles.sectionLabel, { marginTop: 20 }]}>HAIR COLOR</Text>
                <ColorSwatchRow
                  options={HAIR_COLOR_OPTIONS}
                  selectedId={state.hairColorId}
                  onSelect={id => patch('hairColorId', id)}
                />

                <Text style={[styles.sectionLabel, { marginTop: 20 }]}>EYE COLOR</Text>
                <ColorSwatchRow
                  options={EYE_COLOR_OPTIONS}
                  selectedId={state.eyeColorId}
                  onSelect={id => patch('eyeColorId', id)}
                />
              </View>
            )}

            {/* STEP 4: BODY TYPE, PROPORTIONS & OUTFIT */}
            {step === 4 && (
              <View>
                <Text style={styles.sectionLabel}>BODY TYPE</Text>
                <ImageChipGrid
                  options={BODY_TYPE_OPTIONS}
                  selectedId={state.bodyTypeId}
                  onSelect={id => patch('bodyTypeId', id)}
                  columns={4}
                  wizardStyle={state.style}
                  cardWidth={chip4Width}
                  categoryPrefix="body"
                  customImages={customChipImages}
                  editImagesMode={editImagesMode}
                  onEditChipImage={handleOpenChipEditor}
                />

                <Text style={[styles.sectionLabel, { marginTop: 20 }]}>BUST / UPPER BUILD</Text>
                <HorizontalImageChipRow
                  options={UPPER_BUILD_OPTIONS}
                  selectedId={state.upperBuildId}
                  onSelect={id => patch('upperBuildId', id)}
                  wizardStyle={state.style}
                  categoryPrefix="upper"
                  customImages={customChipImages}
                  editImagesMode={editImagesMode}
                  onEditChipImage={handleOpenChipEditor}
                />

                <Text style={[styles.sectionLabel, { marginTop: 20 }]}>HIP / LOWER BUILD</Text>
                <HorizontalImageChipRow
                  options={LOWER_BUILD_OPTIONS}
                  selectedId={state.lowerBuildId}
                  onSelect={id => patch('lowerBuildId', id)}
                  wizardStyle={state.style}
                  categoryPrefix="lower"
                  customImages={customChipImages}
                  editImagesMode={editImagesMode}
                  onEditChipImage={handleOpenChipEditor}
                />

                <Text style={[styles.sectionLabel, { marginTop: 20 }]}>DEFAULT OUTFIT</Text>
                <ImageChipGrid
                  options={OUTFIT_OPTIONS}
                  selectedId={state.outfitId}
                  onSelect={id => patch('outfitId', id)}
                  columns={3}
                  wizardStyle={state.style}
                  cardWidth={chip3Width}
                  customValue={state.customOutfit}
                  onCustomChange={t => patch('customOutfit', t)}
                  customPlaceholder="e.g. Red bridal saree, white hoodie..."
                  categoryPrefix="outfit"
                  customImages={customChipImages}
                  editImagesMode={editImagesMode}
                  onEditChipImage={handleOpenChipEditor}
                />
              </View>
            )}

            {/* STEP 5: NAME, AGE & PERSONALITY DETAILS */}
            {step === 5 && (
              <View>
                <Text style={styles.sectionLabel}>CHARACTER NAME</Text>
                <View style={styles.nameRow}>
                  <TextInput
                    value={state.name}
                    onChangeText={t => patch('name', t)}
                    placeholder="Enter name (e.g. Nila)"
                    placeholderTextColor="#6B7280"
                    style={styles.nameInput}
                  />
                  <TouchableOpacity
                    onPress={handleRandomName}
                    style={styles.diceBtn}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="dice-outline" size={20} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>

                <View style={styles.ageHeaderRow}>
                  <Text style={styles.sectionLabel}>AGE</Text>
                  <View style={styles.ageStepper}>
                    <TouchableOpacity
                      onPress={() => patch('age', Math.max(18, state.age - 1))}
                      style={styles.ageStepBtn}
                    >
                      <Ionicons name="remove" size={15} color="#fff" />
                    </TouchableOpacity>
                    <Text style={styles.ageValueText}>{state.age}</Text>
                    <TouchableOpacity
                      onPress={() => patch('age', Math.min(45, state.age + 1))}
                      style={styles.ageStepBtn}
                    >
                      <Ionicons name="add" size={15} color="#fff" />
                    </TouchableOpacity>
                  </View>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.ageScroll}
                >
                  {AGES.map(a => {
                    const selected = state.age === a;
                    return (
                      <TouchableOpacity
                        key={a}
                        onPress={() => patch('age', a)}
                        style={[styles.agePill, selected && styles.agePillSelected]}
                      >
                        <Text style={[styles.agePillText, selected && styles.agePillTextSelected]}>
                          {a}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <Text style={[styles.sectionLabel, { marginTop: 20 }]}>PERSONALITY DETAILS</Text>
                <View style={styles.detailGrid}>
                  {DETAIL_CATEGORIES.map(cat => {
                    const val = state[cat.key];
                    return (
                      <TouchableOpacity
                        key={cat.key}
                        activeOpacity={0.82}
                        onPress={() => setActiveDetailKey(cat.key)}
                        style={[styles.detailCard, { width: Math.floor((innerWidth - 10) / 2) }]}
                      >
                        <View style={styles.detailCardTop}>
                          <View
                            style={[styles.detailIconCircle, { backgroundColor: `${cat.accent}22` }]}
                          >
                            <Ionicons name={cat.icon as any} size={17} color={cat.accent} />
                          </View>
                          <Ionicons name="chevron-forward" size={15} color="#6B7280" />
                        </View>
                        <Text style={styles.detailCardLabel}>{cat.title}</Text>
                        <Text style={styles.detailCardValue} numberOfLines={1}>
                          {val}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Collapsible Advanced Details */}
                <TouchableOpacity
                  onPress={() => setShowAdvanced(v => !v)}
                  style={styles.advancedToggle}
                  activeOpacity={0.8}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Ionicons name="options-outline" size={17} color="#FF7AC2" />
                    <Text style={styles.advancedToggleText}>Advanced Details (optional)</Text>
                  </View>
                  <Ionicons
                    name={showAdvanced ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color="#9CA3AF"
                  />
                </TouchableOpacity>

                {showAdvanced && (
                  <View style={styles.advancedCard}>
                    <Text style={styles.advLabel}>CHAT LANGUAGE</Text>
                    <View style={styles.langRow}>
                      {LANGUAGE_OPTIONS.map(l => {
                        const selected = state.language === l.id;
                        return (
                          <TouchableOpacity
                            key={l.id}
                            onPress={() => patch('language', l.id)}
                            style={[styles.langPill, selected && styles.langPillSelected]}
                          >
                            <Text
                              style={[
                                styles.langPillText,
                                selected && styles.langPillTextSelected,
                              ]}
                            >
                              {l.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <Text style={[styles.advLabel, { marginTop: 14 }]}>BACKSTORY / BIO</Text>
                    <TextInput
                      value={state.backstory}
                      onChangeText={t => patch('backstory', t)}
                      placeholder="Short story, memories, or special traits..."
                      placeholderTextColor="#6B7280"
                      multiline
                      style={styles.advTextarea}
                    />

                    <Text style={[styles.advLabel, { marginTop: 14 }]}>
                      EXTRA APPEARANCE PROMPT
                    </Text>
                    <TextInput
                      value={state.extraPrompt}
                      onChangeText={t => patch('extraPrompt', t)}
                      placeholder="e.g. small bindi, gold jhumkas, dimple smile..."
                      placeholderTextColor="#6B7280"
                      multiline
                      style={styles.advTextarea}
                    />
                  </View>
                )}
              </View>
            )}

            {/* STEP 6: PREVIEW & BRING TO LIFE */}
            {step === 6 && (
              <View>
                <View
                  style={[
                    styles.previewCard,
                    { height: Math.min(420, Math.round(innerWidth * 1.18)) },
                  ]}
                >
                  <Image
                    source={
                      avatar
                        ? { uri: avatar.previewUri }
                        : state.style === 'anime'
                        ? WIZARD_IMAGES.anime
                        : WIZARD_IMAGES.realistic
                    }
                    style={StyleSheet.absoluteFill}
                    resizeMode="cover"
                  />
                  <LinearGradient
                    colors={['rgba(0,0,0,0.2)', 'transparent', 'rgba(8,8,14,0.95)']}
                    locations={[0, 0.45, 1]}
                    style={StyleSheet.absoluteFill}
                  />

                  {!avatar && !generating && (
                    <View style={styles.sampleBadge}>
                      <Ionicons name="sparkles-outline" size={12} color="#FF7AC2" />
                      <Text style={styles.sampleBadgeText}>
                        Sample Preview • Tap Generate AI
                      </Text>
                    </View>
                  )}

                  <TouchableOpacity
                    activeOpacity={0.85}
                    disabled={generating}
                    onPress={handleGenerateAvatar}
                    style={styles.regenFab}
                  >
                    {generating ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Ionicons name="refresh" size={20} color="#FFFFFF" />
                    )}
                  </TouchableOpacity>

                  {generating && (
                    <View style={styles.genOverlay}>
                      <ActivityIndicator size="large" color={PINK} />
                      <Text style={styles.genOverlayText}>
                        {genStatus || 'Generating portrait...'}
                      </Text>
                    </View>
                  )}

                  <View style={styles.previewOverlayFooter}>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                      <Text style={styles.previewName}>{desc.personaName}</Text>
                      <Text style={styles.previewAge}>{state.age}</Text>
                    </View>
                    <Text style={styles.previewTagline} numberOfLines={1}>
                      {state.relationship} • {state.occupation} • {state.personality}
                    </Text>
                  </View>
                </View>

                {/* Face-Lock active strip */}
                {!!sourceFaceUri && (
                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={() => setAutoFaceLock(v => !v)}
                    style={styles.faceLockStrip}
                  >
                    <Image
                      source={{ uri: sourceFaceUri }}
                      style={styles.faceLockMiniThumb}
                      resizeMode="cover"
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.faceLockStripTitle}>
                        Source Face Lock: {autoFaceLock ? 'AUTO ON' : 'OFF (Manual)'}
                      </Text>
                      <Text style={styles.faceLockStripSub}>
                        Generate AI முடிந்ததும் முகம் auto-swap ஆகும் • Cloud Dream-க்கு faceUrl போகும்
                      </Text>
                    </View>
                    <Ionicons
                      name={autoFaceLock ? 'checkbox' : 'square-outline'}
                      size={20}
                      color={autoFaceLock ? PINK : '#6B7280'}
                    />
                  </TouchableOpacity>
                )}

                {/* Avatar source action buttons */}
                <View style={styles.sourceRow}>
                  <TouchableOpacity
                    style={[styles.sourceBtn, styles.sourceBtnPrimary]}
                    onPress={handleGenerateAvatar}
                    disabled={generating}
                  >
                    <Ionicons name="flash" size={14} color="#FFFFFF" />
                    <Text style={styles.sourceBtnTextPrimary}>
                      {sourceFaceUri && autoFaceLock ? 'Gen + Face' : 'Generate AI'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.sourceBtn} onPress={handleOpenCloudDream}>
                    <Ionicons name="color-wand-outline" size={14} color="#C084FC" />
                    <Text style={styles.sourceBtnText}>Cloud Dream</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.sourceBtn} onPress={handleOpenFaceSwapApp}>
                    <Ionicons name="swap-horizontal" size={14} color="#F472B6" />
                    <Text style={styles.sourceBtnText}>Face Swap</Text>
                  </TouchableOpacity>
                </View>
                <View style={[styles.sourceRow, { marginTop: 7 }]}>
                  <TouchableOpacity style={styles.sourceBtn} onPress={handlePickGallery}>
                    <Ionicons name="images-outline" size={14} color="#38BDF8" />
                    <Text style={styles.sourceBtnText}>Pick Gallery</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.sourceBtn}
                    onPress={() => {
                      setCloudPickerTarget('avatar');
                      setShowCloudPicker(true);
                    }}
                  >
                    <Ionicons name="cloud-outline" size={14} color="#34D399" />
                    <Text style={styles.sourceBtnText}>Pick My Cloud</Text>
                  </TouchableOpacity>
                </View>

                {/* Save Destination Slot Toggles (Normal / Prasana / Main / Avatar Reflection) */}
                <View style={styles.saveSlotsCard}>
                  <Text style={styles.saveSlotsTitle}>
                    SAVE PROMPT & PHOTO TO ({wizardMode === 'existing' && selectedExisting ? selectedExisting.displayName : 'NEW AI'})
                  </Text>
                  <View style={styles.saveSlotsRow}>
                    <TouchableOpacity
                      onPress={() => setSaveToNormal(v => !v)}
                      style={[styles.slotToggle, saveToNormal && styles.slotToggleActive]}
                    >
                      <Ionicons
                        name={saveToNormal ? 'checkmark-circle' : 'ellipse-outline'}
                        size={14}
                        color={saveToNormal ? PINK : '#6B7280'}
                      />
                      <Text style={[styles.slotToggleText, saveToNormal && styles.slotToggleTextActive]}>
                        Normal Mode
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setSaveToPrasana(v => !v)}
                      style={[styles.slotToggle, saveToPrasana && styles.slotToggleActive]}
                    >
                      <Ionicons
                        name={saveToPrasana ? 'checkmark-circle' : 'ellipse-outline'}
                        size={14}
                        color={saveToPrasana ? '#C084FC' : '#6B7280'}
                      />
                      <Text style={[styles.slotToggleText, saveToPrasana && styles.slotToggleTextActive]}>
                        Prasana Mode
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setSaveToMain(v => !v)}
                      style={[styles.slotToggle, saveToMain && styles.slotToggleActive]}
                    >
                      <Ionicons
                        name={saveToMain ? 'checkmark-circle' : 'ellipse-outline'}
                        size={14}
                        color={saveToMain ? '#38BDF8' : '#6B7280'}
                      />
                      <Text style={[styles.slotToggleText, saveToMain && styles.slotToggleTextActive]}>
                        Main Avatar
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setSaveToReflection(v => !v)}
                      style={[styles.slotToggle, saveToReflection && styles.slotToggleActive]}
                    >
                      <Ionicons
                        name={saveToReflection ? 'checkmark-circle' : 'ellipse-outline'}
                        size={14}
                        color={saveToReflection ? '#34D399' : '#6B7280'}
                      />
                      <Text style={[styles.slotToggleText, saveToReflection && styles.slotToggleTextActive]}>
                        Avatar Reflection
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Appearance / Personality summary toggle */}
                <View style={styles.segRow}>
                  <TouchableOpacity
                    onPress={() => setPreviewTab('appearance')}
                    style={[
                      styles.segBtn,
                      previewTab === 'appearance' && styles.segBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segText,
                        previewTab === 'appearance' && styles.segTextActive,
                      ]}
                    >
                      Appearance
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setPreviewTab('personality')}
                    style={[
                      styles.segBtn,
                      previewTab === 'personality' && styles.segBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segText,
                        previewTab === 'personality' && styles.segTextActive,
                      ]}
                    >
                      Personality
                    </Text>
                  </TouchableOpacity>
                </View>

                {previewTab === 'appearance' ? (
                  <View style={styles.summaryBox}>
                    <View style={styles.summaryChipWrap}>
                      {desc.summaryChips.map((chip, i) => (
                        <View key={`${chip}-${i}`} style={styles.summaryChip}>
                          <Text style={styles.summaryChipText}>{chip}</Text>
                        </View>
                      ))}
                    </View>
                    <Text style={styles.summaryPromptLabel}>AI IMAGE PROMPT</Text>
                    <Text style={styles.summaryPromptText}>{desc.imagePrompt}</Text>
                  </View>
                ) : (
                  <View style={styles.summaryBox}>
                    <View style={styles.traitList}>
                      <TraitRow label="Voice" value={state.voice} />
                      <TraitRow label="Personality" value={state.personality} />
                      <TraitRow label="Occupation" value={state.occupation} />
                      <TraitRow label="Relationship" value={state.relationship} />
                      <TraitRow label="Hobby" value={state.hobby} />
                      <TraitRow label="Vibe" value={state.vibe} />
                      <TraitRow label="Language" value={state.language.toUpperCase()} />
                    </View>
                    <Text style={[styles.summaryPromptLabel, { marginTop: 10 }]}>
                      FIRST MESSAGE
                    </Text>
                    <Text style={styles.summaryPromptText}>{desc.greeting}</Text>
                  </View>
                )}
              </View>
            )}
          </ScrollView>

          {/* Bottom Primary CTA Bar */}
          <View style={styles.bottomBar}>
            {step > 1 && step < TOTAL_STEPS && (
              <TouchableOpacity
                onPress={() => goToStep(step - 1)}
                style={styles.backPillBtn}
                activeOpacity={0.8}
              >
                <Ionicons name="arrow-back" size={18} color="#E5E7EB" />
              </TouchableOpacity>
            )}

            {step < TOTAL_STEPS ? (
              <TouchableOpacity
                style={{ flex: 1 }}
                activeOpacity={0.88}
                onPress={() => goToStep(step + 1)}
              >
                <LinearGradient
                  colors={['#FF3B9A', '#D91B82']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.primaryCta}
                >
                  <Text style={styles.primaryCtaText}>
                    {step === 1 ? 'Begin' : step === 5 ? 'Preview AI' : 'Next'}
                  </Text>
                  <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
                </LinearGradient>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={{ flex: 1 }}
                activeOpacity={0.88}
                disabled={saving}
                onPress={handleBringToLife}
              >
                <LinearGradient
                  colors={['#FF3B9A', '#EC4899', '#A855F7']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={[styles.primaryCta, saving && { opacity: 0.75 }]}
                >
                  {saving ? (
                    <>
                      <ActivityIndicator size="small" color="#FFFFFF" />
                      <Text style={styles.primaryCtaText}>
                        {saveStatus || 'Saving...'}
                      </Text>
                    </>
                  ) : (
                    <>
                      <Ionicons name="sparkles" size={18} color="#FFFFFF" />
                      <Text style={styles.primaryCtaText}>{wizardMode === 'existing' && selectedExisting ? `Update ${selectedExisting.displayName} & Save Prompt` : 'Bring Your AI To Life'}</Text>
                    </>
                  )}
                </LinearGradient>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Personality Detail Picker Modal */}
      <DetailPickerModal
        category={activeCategory}
        currentValue={activeCategory ? state[activeCategory.key] : ''}
        onClose={() => setActiveDetailKey(null)}
        onSave={val => {
          if (activeDetailKey) patch(activeDetailKey, val);
        }}
      />

      {/* Chip Image Action Sheet */}
      <ChipImageActionModal
        visible={!!editingChip && !showCloudPicker}
        chipLabel={editingChip?.label || ''}
        currentCustomUri={editingChip ? customChipImages[editingChip.key] : undefined}
        onClose={() => setEditingChip(null)}
        onPickGallery={handlePickChipFromGallery}
        onPickCloud={handlePickChipFromCloud}
        onRecropCurrent={handleRecropCurrentChip}
        onResetDefault={handleResetChipImage}
      />

      {/* Interactive 3:4 Portrait Crop Modal */}
      <WizardChipCropModal
        visible={!!cropSession}
        sourceUri={cropSession?.sourceUri ?? null}
        chipKey={cropSession?.key ?? ''}
        chipLabel={cropSession?.label ?? ''}
        previousUri={cropSession ? customChipImages[cropSession.key] : undefined}
        onCancel={() => setCropSession(null)}
        onSaved={async savedUri => {
          if (cropSession?.target === 'sourceFace') {
            setSourceFaceUri(savedUri);
            setSourceFaceRemoteUrl(null);
          } else if (cropSession) {
            const savedKey = cropSession.key;
            const next = { ...customChipImages, [savedKey]: savedUri };
            await persistChipImages(next);
            backupChipImageToCloudinary(savedKey, savedUri);
          }
          setCropSession(null);
        }}
      />

      {/* Cloud Picker Modal (shared by Step 6 avatar & chip image customization) */}
      <CloudAvatarPickerModal
        visible={showCloudPicker}
        title={
          cloudPickerTarget === 'chip' && editingChip
            ? `☁️ Pick Photo — ${editingChip.label}`
            : '☁️ Select Avatar from Cloud'
        }
        targetSlot={cloudPickerTarget === 'chip' ? 'sample' : 'main'}
        directSelect
        onClose={() => {
          setShowCloudPicker(false);
          if (cloudPickerTarget === 'chip') setEditingChip(null);
        }}
        onApply={result => {
          setShowCloudPicker(false);
          if (cloudPickerTarget === 'sourceFace') {
            setSourceFaceUri(result.localUri || result.url);
            setSourceFaceRemoteUrl(result.url || null);
          } else if (cloudPickerTarget === 'chip' && editingChip) {
            const target = editingChip;
            setEditingChip(null);
            setCropSession({
              key: target.key,
              label: target.label,
              sourceUri: result.localUri || result.url,
              target: 'chip',
            });
          } else {
            setAvatar({
              previewUri: result.localUri || result.url,
              remoteUrl: result.url,
            });
          }
        }}
      />

      {/* Existing Character Picker Modal */}
      <ExistingCharacterPickerModal
        visible={showCharPicker}
        characters={allCharacters}
        selectedId={selectedExisting?.persona.id ?? null}
        onClose={() => setShowCharPicker(false)}
        onSelect={handleSelectExistingCharacter}
      />
    </SafeAreaView>
  );
}

function TraitRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.traitRow}>
      <Text style={styles.traitLabel}>{label}</Text>
      <Text style={styles.traitValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#0B0B10',
  },
  container: {
    flex: 1,
    paddingHorizontal: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    paddingBottom: 8,
    gap: 10,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#161622',
    borderWidth: 1,
    borderColor: '#26263A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressWrap: {
    flex: 1,
    alignItems: 'center',
  },
  progressBarRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 5,
  },
  progressSeg: {
    flex: 1,
    height: 4.5,
    borderRadius: 3,
    backgroundColor: '#232334',
  },
  progressSegActive: {
    backgroundColor: '#FF3B9A',
  },
  progressSegCurrent: {
    shadowColor: PINK,
    shadowOpacity: 0.75,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },
  stepCounter: {
    marginTop: 5,
    color: '#9CA3AF',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  myGirlsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#191425',
    borderWidth: 1,
    borderColor: 'rgba(255, 59, 154, 0.35)',
    borderRadius: 999,
    paddingHorizontal: 11,
    height: 34,
  },
  myGirlsText: {
    color: '#FF9BD1',
    fontSize: 11.5,
    fontWeight: '700',
  },
  headingBox: {
    paddingTop: 4,
    paddingBottom: 12,
  },
  modeSwitchRow: {
    flexDirection: 'row',
    backgroundColor: CARD_BG,
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    marginBottom: 12,
    gap: 4,
  },
  modeSwitchBtn: {
    flex: 1,
    height: 38,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  modeSwitchBtnActive: {
    backgroundColor: PINK,
  },
  modeSwitchText: {
    color: '#9CA3AF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  modeSwitchTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  existingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#1B1427',
    borderRadius: 14,
    borderWidth: 1.2,
    borderColor: 'rgba(255,59,154,0.45)',
    padding: 10,
    marginBottom: 12,
  },
  existingThumb: {
    width: 44,
    height: 58,
    borderRadius: 10,
    backgroundColor: '#0B0B10',
  },
  existingThumbFallback: {
    width: 44,
    height: 58,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  existingName: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '900',
  },
  existingSub: {
    color: '#D1D5DB',
    fontSize: 10.5,
    marginTop: 1,
  },
  slotQuickRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 6,
  },
  slotQuickChip: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
    backgroundColor: '#242038',
    borderWidth: 1,
    borderColor: '#3B3656',
  },
  slotQuickChipActive: {
    borderColor: PINK,
    backgroundColor: PINK_SOFT,
  },
  slotQuickText: {
    color: '#F3F4F6',
    fontSize: 9.5,
    fontWeight: '700',
  },
  changeLink: {
    color: '#FF7AC2',
    fontSize: 12,
    fontWeight: '800',
    paddingHorizontal: 4,
  },
  faceRefCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#131320',
    borderRadius: 16,
    borderWidth: 1.1,
    borderColor: '#2A2A42',
    padding: 11,
    marginBottom: 18,
  },
  faceRefLeft: {
    width: 56,
    height: 74,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#1C1C2D',
    borderWidth: 1,
    borderColor: 'rgba(255,59,154,0.35)',
  },
  faceRefThumb: {
    width: '100%',
    height: '100%',
  },
  faceRefPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  faceRefPhText: {
    color: '#9CA3AF',
    fontSize: 9.5,
    fontWeight: '700',
  },
  faceRefTitle: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  faceLockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: PINK,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  faceLockPillText: {
    color: '#FFFFFF',
    fontSize: 8.5,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  faceRefSub: {
    color: '#9CA3AF',
    fontSize: 11,
    lineHeight: 15,
    marginTop: 2,
  },
  faceRefBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  faceRefBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#1B1B2C',
    borderWidth: 1,
    borderColor: '#2F2F48',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  faceRefBtnText: {
    color: '#E5E7EB',
    fontSize: 11,
    fontWeight: '700',
  },
  faceLockStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
    backgroundColor: '#1D1226',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(255,59,154,0.45)',
    padding: 8,
  },
  faceLockMiniThumb: {
    width: 34,
    height: 44,
    borderRadius: 8,
    backgroundColor: '#0B0B10',
  },
  faceLockStripTitle: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  faceLockStripSub: {
    color: '#F9A8D4',
    fontSize: 10,
    marginTop: 1,
  },
  saveSlotsCard: {
    marginTop: 12,
    backgroundColor: '#131320',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#2B2B42',
    padding: 11,
  },
  saveSlotsTitle: {
    color: '#9CA3AF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
    marginBottom: 8,
  },
  saveSlotsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  slotToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#1B1B2B',
    borderWidth: 1,
    borderColor: '#2E2E46',
  },
  slotToggleActive: {
    borderColor: PINK,
    backgroundColor: 'rgba(255,59,154,0.14)',
  },
  slotToggleText: {
    color: '#9CA3AF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  slotToggleTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  cloudSyncBadge: {
    marginTop: 7,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(52, 211, 153, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.45)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  cloudSyncText: {
    color: '#A7F3D0',
    fontSize: 11,
    fontWeight: '700',
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  editModePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 999,
    backgroundColor: '#122030',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.45)',
  },
  editModePillActive: {
    backgroundColor: '#0284C7',
    borderColor: '#FFFFFF',
  },
  editModePillText: {
    color: '#7DD3FC',
    fontSize: 11.5,
    fontWeight: '800',
  },
  editModePillTextActive: {
    color: '#FFFFFF',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  gridToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#171725',
    borderWidth: 1,
    borderColor: '#2B2B40',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  gridToggleText: {
    color: '#D1D5DB',
    fontSize: 10.5,
    fontWeight: '700',
  },
  chipHintText: {
    color: '#9CA3AF',
    fontSize: 11,
    marginBottom: 10,
  },
  fullBleedImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: undefined,
    height: undefined,
  },
  styleCardEditing: {
    borderColor: '#38BDF8',
    borderStyle: 'dashed',
    borderWidth: 2,
  },
  styleEditBadge: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#0284C7',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  headingTitle: {
    color: '#FFFFFF',
    fontSize: 23,
    fontWeight: '900',
    letterSpacing: 0.2,
  },
  headingSub: {
    color: '#9CA3AF',
    fontSize: 13,
    marginTop: 2,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 24,
  },
  sectionLabel: {
    color: '#D1D5DB',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.9,
    marginBottom: 10,
  },
  genderRow: {
    flexDirection: 'row',
    gap: 10,
  },
  genderPill: {
    flex: 1,
    height: 44,
    borderRadius: 999,
    backgroundColor: CARD_BG,
    borderWidth: 1.2,
    borderColor: CARD_BORDER,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  genderPillSelected: {
    backgroundColor: PINK_SOFT,
    borderColor: PINK,
    borderWidth: 1.8,
  },
  genderPillText: {
    color: '#9CA3AF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  genderPillTextSelected: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  styleCardRow: {
    flexDirection: 'row',
    gap: 12,
  },
  styleCard: {
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: CARD_BG,
    borderWidth: 1.5,
    borderColor: CARD_BORDER,
    justifyContent: 'flex-end',
  },
  styleCardSelected: {
    borderColor: PINK,
    borderWidth: 2.6,
    shadowColor: PINK,
    shadowOpacity: 0.55,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
  styleCheckBadge: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  styleCardFooter: {
    padding: 14,
  },
  styleCardTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  styleCardTagline: {
    color: '#D1D5DB',
    fontSize: 11.5,
    marginTop: 2,
  },
  designAiBtn: {
    marginTop: 18,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#191324',
    borderWidth: 1.2,
    borderColor: 'rgba(255, 59, 154, 0.45)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  designAiText: {
    color: '#FF9BD1',
    fontSize: 14,
    fontWeight: '800',
  },
  nameRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 18,
  },
  nameInput: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    backgroundColor: CARD_BG,
    borderWidth: 1.2,
    borderColor: CARD_BORDER,
    paddingHorizontal: 14,
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  diceBtn: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#241830',
    borderWidth: 1.2,
    borderColor: 'rgba(255, 59, 154, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ageHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  ageStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: CARD_BG,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: CARD_BORDER,
  },
  ageStepBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#252538',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ageValueText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    minWidth: 24,
    textAlign: 'center',
  },
  ageScroll: {
    gap: 8,
    paddingVertical: 2,
  },
  agePill: {
    width: 44,
    height: 40,
    borderRadius: 12,
    backgroundColor: CARD_BG,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  agePillSelected: {
    backgroundColor: PINK,
    borderColor: '#FFFFFF',
    borderWidth: 1.4,
  },
  agePillText: {
    color: '#9CA3AF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  agePillTextSelected: {
    color: '#FFFFFF',
    fontWeight: '900',
  },
  detailGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  detailCard: {
    backgroundColor: CARD_BG,
    borderRadius: 16,
    borderWidth: 1.1,
    borderColor: CARD_BORDER,
    padding: 12,
  },
  detailCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  detailIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailCardLabel: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '700',
  },
  detailCardValue: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
    marginTop: 2,
  },
  advancedToggle: {
    marginTop: 18,
    height: 46,
    borderRadius: 14,
    backgroundColor: '#13131E',
    borderWidth: 1,
    borderColor: '#26263A',
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  advancedToggleText: {
    color: '#E5E7EB',
    fontSize: 13.5,
    fontWeight: '700',
  },
  advancedCard: {
    marginTop: 10,
    backgroundColor: '#12121C',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#26263A',
    padding: 14,
  },
  advLabel: {
    color: '#9CA3AF',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  langRow: {
    flexDirection: 'row',
    gap: 8,
  },
  langPill: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#1A1A28',
    borderWidth: 1,
    borderColor: CARD_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langPillSelected: {
    backgroundColor: PINK_SOFT,
    borderColor: PINK,
  },
  langPillText: {
    color: '#9CA3AF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  langPillTextSelected: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  advTextarea: {
    minHeight: 68,
    borderRadius: 12,
    backgroundColor: '#1A1A28',
    borderWidth: 1,
    borderColor: CARD_BORDER,
    padding: 10,
    color: '#FFFFFF',
    fontSize: 13,
    textAlignVertical: 'top',
  },
  previewCard: {
    width: '100%',
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: CARD_BG,
    borderWidth: 1.8,
    borderColor: 'rgba(255, 59, 154, 0.55)',
    justifyContent: 'flex-end',
  },
  sampleBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(11, 11, 16, 0.78)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: 'rgba(255, 59, 154, 0.45)',
  },
  sampleBadgeText: {
    color: '#F9A8D4',
    fontSize: 11,
    fontWeight: '700',
  },
  regenFab: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    elevation: 6,
  },
  genOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(8,8,14,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 12,
  },
  genOverlayText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  previewOverlayFooter: {
    padding: 16,
  },
  previewName: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '900',
  },
  previewAge: {
    color: '#FF9BD1',
    fontSize: 20,
    fontWeight: '800',
  },
  previewTagline: {
    color: '#D1D5DB',
    fontSize: 12.5,
    marginTop: 2,
  },
  sourceRow: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 12,
  },
  sourceBtn: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    backgroundColor: CARD_BG,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  sourceBtnPrimary: {
    backgroundColor: '#2A1224',
    borderColor: PINK,
  },
  sourceBtnText: {
    color: '#E5E7EB',
    fontSize: 10.5,
    fontWeight: '700',
  },
  sourceBtnTextPrimary: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '800',
  },
  segRow: {
    flexDirection: 'row',
    backgroundColor: CARD_BG,
    borderRadius: 12,
    padding: 4,
    marginTop: 14,
    borderWidth: 1,
    borderColor: CARD_BORDER,
  },
  segBtn: {
    flex: 1,
    height: 36,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segBtnActive: {
    backgroundColor: PINK,
  },
  segText: {
    color: '#9CA3AF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  segTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  summaryBox: {
    marginTop: 10,
    backgroundColor: CARD_BG,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    padding: 14,
  },
  summaryChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  summaryChip: {
    backgroundColor: PINK_SOFT,
    borderColor: 'rgba(255,59,154,0.45)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  summaryChipText: {
    color: '#FBCFE8',
    fontSize: 11,
    fontWeight: '700',
  },
  summaryPromptLabel: {
    color: '#9CA3AF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  summaryPromptText: {
    color: '#D1D5DB',
    fontSize: 12,
    lineHeight: 18,
  },
  traitList: {
    gap: 7,
  },
  traitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderColor: '#222234',
    paddingBottom: 6,
  },
  traitLabel: {
    color: '#9CA3AF',
    fontSize: 12,
    fontWeight: '600',
  },
  traitValue: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    paddingBottom: 10,
    borderTopWidth: 1,
    borderColor: '#1B1B29',
    backgroundColor: '#0B0B10',
  },
  backPillBtn: {
    width: 50,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#181826',
    borderWidth: 1,
    borderColor: CARD_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryCta: {
    height: 52,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: PINK,
    shadowOpacity: 0.45,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  primaryCtaText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
});
