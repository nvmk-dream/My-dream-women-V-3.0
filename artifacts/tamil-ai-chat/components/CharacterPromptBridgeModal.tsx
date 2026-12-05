import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Clipboard,
  Image,
  Modal,
  NativeModules,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { analyzeAvatarProfile } from '../services/api';
import { requestPhotoVideoPermissionsAsync } from '../services/media-permissions';
import CloudAvatarPickerModal, { type SavedCloudAvatarResult } from './CloudAvatarPickerModal';

export interface CharacterPromptBridgeProps {
  visible: boolean;
  onClose: () => void;
  characterId: string;
  characterName: string;
  faceDesc: string;
  bodyDesc: string;
  attireDesc: string;
  mainAvatarUri?: string;
  presanaAvatarUri?: string;
}

type SourceChoice = 'main' | 'presana' | 'sample';

export default function CharacterPromptBridgeModal({
  visible,
  onClose,
  characterId,
  characterName,
  faceDesc,
  bodyDesc,
  attireDesc,
  mainAvatarUri,
  presanaAvatarUri,
}: CharacterPromptBridgeProps) {
  const router = useRouter();
  const [includeFace, setIncludeFace] = useState(true);
  const [includeBody, setIncludeBody] = useState(true);
  const [includeAttire, setIncludeAttire] = useState(false);
  const [customAttire, setCustomAttire] = useState('');
  const [scenePrompt, setScenePrompt] = useState('');
  const [sourceChoice, setSourceChoice] = useState<SourceChoice>('main');

  const [sampleImageUri, setSampleImageUri] = useState<string | null>(null);
  const [sampleImageB64, setSampleImageB64] = useState<string | null>(null);
  const [extractingAttire, setExtractingAttire] = useState(false);
  const [showCloudPicker, setShowCloudPicker] = useState(false);

  const [editedPrompt, setEditedPrompt] = useState('');
  const [manualOverride, setManualOverride] = useState(false);

  useEffect(() => {
    if (visible) {
      setIncludeFace(!!faceDesc?.trim());
      setIncludeBody(!!bodyDesc?.trim());
      setIncludeAttire(false);
      setCustomAttire(attireDesc?.trim() || '');
      setSourceChoice(mainAvatarUri ? 'main' : presanaAvatarUri ? 'presana' : 'sample');
      setManualOverride(false);
    }
  }, [visible, faceDesc, bodyDesc, attireDesc, mainAvatarUri, presanaAvatarUri]);

  const autoCombinedPrompt = useMemo(() => {
    const parts: string[] = [];
    if (includeFace && faceDesc?.trim()) parts.push(faceDesc.trim());
    if (includeBody && bodyDesc?.trim()) parts.push(bodyDesc.trim());
    if (includeAttire && customAttire.trim()) parts.push(customAttire.trim());
    if (scenePrompt.trim()) parts.push(scenePrompt.trim());
    return parts.join(', ');
  }, [includeFace, includeBody, includeAttire, faceDesc, bodyDesc, customAttire, scenePrompt]);

  const finalPrompt = manualOverride ? editedPrompt : autoCombinedPrompt;

  useEffect(() => {
    if (!manualOverride) setEditedPrompt(autoCombinedPrompt);
  }, [autoCombinedPrompt, manualOverride]);

  const activeSourceUrl =
    sourceChoice === 'sample'
      ? sampleImageUri || mainAvatarUri || presanaAvatarUri || ''
      : sourceChoice === 'presana'
      ? presanaAvatarUri || mainAvatarUri || sampleImageUri || ''
      : mainAvatarUri || presanaAvatarUri || sampleImageUri || '';

  const resizeForAnalysis = async (uri: string): Promise<string | null> => {
    try {
      const out = await ImageManipulator.manipulateAsync(
        uri,
        [{ resize: { width: 800 } }],
        { compress: 0.6, format: ImageManipulator.SaveFormat.JPEG, base64: true },
      );
      return out.base64 ?? null;
    } catch {
      return null;
    }
  };

  const pickSampleFromGallery = async () => {
    const perm = await requestPhotoVideoPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission', 'Gallery permission வேணும்.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.85,
      allowsEditing: false,
      base64: true,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setSampleImageUri(asset.uri);
      const small = (await resizeForAnalysis(asset.uri)) ?? asset.base64 ?? null;
      setSampleImageB64(small);
      setSourceChoice('sample');
    }
  };

  const handleCloudSampleApply = (res: SavedCloudAvatarResult) => {
    setShowCloudPicker(false);
    setSampleImageUri(res.url || res.localUri);
    setSampleImageB64(res.base64 ?? null);
    setSourceChoice('sample');
  };

  const extractAttireFromSample = async () => {
    if (!sampleImageB64 && !sampleImageUri) {
      Alert.alert('Sample Image இல்லை', 'முதலில் Gallery அல்லது Cloud-லிருந்து dress sample photo select பண்ணுங்க.');
      return;
    }
    setExtractingAttire(true);
    try {
      const b64 = sampleImageB64 || (sampleImageUri ? await resizeForAnalysis(sampleImageUri) : null);
      if (!b64) throw new Error('Sample image படிக்க முடியல.');
      const profile = await analyzeAvatarProfile(b64, 'image/jpeg');
      const extracted = (profile.attire || '').trim();
      if (!extracted) {
        Alert.alert('⚠️ உடை விவரம் இல்லை', 'AI response-ல் attire விவரம் வரல. மீண்டும் try பண்ணுங்க.');
        return;
      }
      setCustomAttire(extracted);
      setIncludeAttire(true);
      setManualOverride(false);
    } catch (e: any) {
      Alert.alert('⚠️ Analysis Error', String(e?.message ?? e).slice(0, 260));
    } finally {
      setExtractingAttire(false);
    }
  };

  const copyPrompt = () => {
    if (!finalPrompt.trim()) {
      Alert.alert('Prompt இல்லை', 'குறைந்தது ஒரு option-ஐ ON பண்ணவும் அல்லது prompt type பண்ணவும்.');
      return;
    }
    Clipboard.setString(finalPrompt.trim());
    Alert.alert('✅ Copied!', 'Character prompt clipboard-ல் copy ஆச்சு.');
  };

  const launchCloudDreamStudio = async () => {
    if (Platform.OS !== 'android') {
      Alert.alert('Android Only', 'Cloud Dream Studio Android-ல் மட்டுமே இயங்கும்.');
      return;
    }
    const studio = (NativeModules as {
      CloudDreamStudio?: {
        openCloudDream?: () => Promise<boolean>;
        openCloudDreamWithOptions?: (opts: Record<string, string>) => Promise<boolean>;
      };
    }).CloudDreamStudio;
    if (!studio?.openCloudDreamWithOptions && !studio?.openCloudDream) {
      Alert.alert('Cloud Dream Studio', 'Native module இந்த build-ல் இல்லை.');
      return;
    }
    try {
      if (finalPrompt.trim()) Clipboard.setString(finalPrompt.trim());
      const opts: Record<string, string> = {
        characterName,
        prompt: finalPrompt.trim(),
      };
      if (activeSourceUrl) opts.sourceUrl = activeSourceUrl;
      if (sampleImageUri) opts.sampleUrl = sampleImageUri;
      onClose();
      if (studio.openCloudDreamWithOptions) {
        await studio.openCloudDreamWithOptions(opts);
      } else {
        await studio.openCloudDream?.();
      }
    } catch (err: any) {
      Alert.alert('Cloud Dream Studio', err?.message || 'Open பண்ண முடியல.');
    }
  };

  const launchInpaintStudio = async () => {
    if (Platform.OS !== 'android') {
      Alert.alert('Android Only', 'Inpaint Studio Android-ல் மட்டுமே இயங்கும்.');
      return;
    }
    const studio = (NativeModules as {
      InpaintStudio?: { openInpaint?: (opts: Record<string, string>) => Promise<boolean> };
    }).InpaintStudio;
    if (!studio?.openInpaint) {
      Alert.alert('Inpaint Studio', 'Inpaint native module இந்த build-ல் இல்லை.');
      return;
    }
    try {
      if (finalPrompt.trim()) Clipboard.setString(finalPrompt.trim());
      const [serverUrl, customChars, stylesAll, stylesActive] = await Promise.all([
        AsyncStorage.getItem('custom_server_url').catch(() => null),
        AsyncStorage.getItem('cloud_custom_chars').catch(() => null),
        AsyncStorage.getItem('photo_styles_cache_all').catch(() => null),
        AsyncStorage.getItem('photo_styles_cache_active').catch(() => null),
      ]);
      const opts: Record<string, string> = {
        cloudApiBase: serverUrl || 'https://my-dream-women-v-3-0.onrender.com',
        characterName,
        prompt: finalPrompt.trim(),
      };
      if (customChars) opts.customCharsJson = customChars;
      const styleRaw = stylesAll || stylesActive;
      if (styleRaw) opts.photoStylesJson = styleRaw;
      if (activeSourceUrl.startsWith('http://') || activeSourceUrl.startsWith('https://')) {
        opts.sourceUrl = activeSourceUrl;
      } else if (activeSourceUrl) {
        opts.sourceUri = activeSourceUrl;
      }
      if (sampleImageUri) opts.sampleUrl = sampleImageUri;
      onClose();
      await studio.openInpaint(opts);
    } catch (err: any) {
      Alert.alert('Inpaint Studio', err?.message || 'Open பண்ண முடியல.');
    }
  };

  const launchFaceSwap = async () => {
    if (Platform.OS !== 'android') {
      onClose();
      router.push('/face-swap' as any);
      return;
    }
    const studio = (NativeModules as {
      FaceFusionStudio?: {
        openFaceFusion?: () => Promise<boolean>;
        openFaceFusionWithOptions?: (opts: Record<string, string>) => Promise<boolean>;
      };
    }).FaceFusionStudio;
    try {
      if (finalPrompt.trim()) Clipboard.setString(finalPrompt.trim());
      const opts: Record<string, string> = {
        characterName,
        prompt: finalPrompt.trim(),
      };
      if (mainAvatarUri) opts.sourceUrl = mainAvatarUri;
      if (sampleImageUri || presanaAvatarUri) opts.targetUrl = sampleImageUri || presanaAvatarUri || '';
      onClose();
      if (studio?.openFaceFusionWithOptions) {
        await studio.openFaceFusionWithOptions(opts);
      } else if (studio?.openFaceFusion) {
        await studio.openFaceFusion();
      } else {
        router.push('/face-swap' as any);
      }
    } catch {
      router.push('/face-swap' as any);
    }
  };

  return (
    <>
      <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
        <TouchableOpacity style={s.overlay} activeOpacity={1} onPress={onClose}>
          <TouchableOpacity activeOpacity={1} style={s.sheet}>
            <View style={s.handle} />
            <View style={s.header}>
              <View style={s.headerLeft}>
                {mainAvatarUri ? (
                  <Image source={{ uri: mainAvatarUri }} style={s.avatar} />
                ) : (
                  <View style={[s.avatar, s.avatarFallback]}>
                    <Ionicons name="sparkles" size={18} color="#C084FC" />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={s.title} numberOfLines={1}>✨ Prompt Bridge — {characterName}</Text>
                  <Text style={s.sub}>Face (Main) + Body (Presana) → Studio Tools</Text>
                </View>
              </View>
              <TouchableOpacity onPress={onClose} style={s.closeBtn} accessibilityLabel="Close Prompt Bridge">
                <Ionicons name="close" size={20} color="#E2E8F0" />
              </TouchableOpacity>
            </View>

            <ScrollView style={s.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {/* Part toggles */}
              <Text style={s.label}>1. சேர்க்க வேண்டிய விவரங்கள்</Text>
              <View style={s.chipRow}>
                <TouchableOpacity
                  style={[s.chip, includeFace && s.chipOn]}
                  onPress={() => { setIncludeFace(v => !v); setManualOverride(false); }}
                >
                  <Text style={[s.chipTxt, includeFace && s.chipTxtOn]}>
                    {includeFace ? '✓ ' : ''}😊 Face (Main)
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.chip, includeBody && s.chipOn]}
                  onPress={() => { setIncludeBody(v => !v); setManualOverride(false); }}
                >
                  <Text style={[s.chipTxt, includeBody && s.chipTxtOn]}>
                    {includeBody ? '✓ ' : ''}💃 Body (Presana)
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.chip, includeAttire && s.chipOn]}
                  onPress={() => { setIncludeAttire(v => !v); setManualOverride(false); }}
                >
                  <Text style={[s.chipTxt, includeAttire && s.chipTxtOn]}>
                    {includeAttire ? '✓ ' : ''}👗 Attire (Optional)
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Optional Attire prompt + Sample Image */}
              <Text style={s.label}>2. உடை (Attire) — Prompt / Sample Image (Optional)</Text>
              <TextInput
                style={s.input}
                value={customAttire}
                onChangeText={(t) => {
                  setCustomAttire(t);
                  if (t.trim() && !includeAttire) setIncludeAttire(true);
                  setManualOverride(false);
                }}
                placeholder="உதா: red silk saree, natural pleats, cotton nighty..."
                placeholderTextColor="#64748B"
                multiline
              />

              <View style={s.sampleBtnRow}>
                <TouchableOpacity style={s.sampleBtn} onPress={pickSampleFromGallery}>
                  <Text style={s.sampleBtnTxt}>📸 Gallery Sample</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.sampleBtn, s.sampleBtnBlue]} onPress={() => setShowCloudPicker(true)}>
                  <Text style={[s.sampleBtnTxt, { color: '#93C5FD' }]}>☁️ Cloud Sample</Text>
                </TouchableOpacity>
              </View>

              {sampleImageUri && (
                <View style={s.samplePreviewCard}>
                  <Image source={{ uri: sampleImageUri }} style={s.sampleThumb} resizeMode="cover" />
                  <View style={{ flex: 1, gap: 6 }}>
                    <Text style={s.sampleTitle}>Sample Image Selected</Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TouchableOpacity
                        style={s.extractBtn}
                        onPress={extractAttireFromSample}
                        disabled={extractingAttire}
                      >
                        {extractingAttire ? (
                          <ActivityIndicator size="small" color="#FFF" />
                        ) : (
                          <Text style={s.extractBtnTxt}>✨ Extract Attire</Text>
                        )}
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={s.clearSampleBtn}
                        onPress={() => {
                          setSampleImageUri(null);
                          setSampleImageB64(null);
                          if (sourceChoice === 'sample') setSourceChoice('main');
                        }}
                      >
                        <Text style={s.clearSampleTxt}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              )}

              {/* Scene / Pose extra prompt */}
              <Text style={s.label}>3. Scene / Pose / Extra Prompt</Text>
              <TextInput
                style={s.input}
                value={scenePrompt}
                onChangeText={(t) => { setScenePrompt(t); setManualOverride(false); }}
                placeholder="உதா: warm golden hour sunlight, balcony, soft smile..."
                placeholderTextColor="#64748B"
              />

              {/* Reference image choice for Inpaint / Studio */}
              <Text style={s.label}>4. அனுப்ப வேண்டிய Reference Photo</Text>
              <View style={s.chipRow}>
                <TouchableOpacity
                  style={[s.chip, sourceChoice === 'main' && s.chipOn, !mainAvatarUri && s.chipDisabled]}
                  disabled={!mainAvatarUri}
                  onPress={() => setSourceChoice('main')}
                >
                  <Text style={[s.chipTxt, sourceChoice === 'main' && s.chipTxtOn]}>Main Avatar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.chip, sourceChoice === 'presana' && s.chipOn, !presanaAvatarUri && s.chipDisabled]}
                  disabled={!presanaAvatarUri}
                  onPress={() => setSourceChoice('presana')}
                >
                  <Text style={[s.chipTxt, sourceChoice === 'presana' && s.chipTxtOn]}>Presana Avatar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.chip, sourceChoice === 'sample' && s.chipOn, !sampleImageUri && s.chipDisabled]}
                  disabled={!sampleImageUri}
                  onPress={() => setSourceChoice('sample')}
                >
                  <Text style={[s.chipTxt, sourceChoice === 'sample' && s.chipTxtOn]}>Sample Image</Text>
                </TouchableOpacity>
              </View>

              {/* Live Combined Prompt */}
              <View style={s.promptHeader}>
                <Text style={s.label}>Final Prompt Preview (auto-copied)</Text>
                <TouchableOpacity onPress={copyPrompt} style={s.copyBtn}>
                  <Text style={s.copyBtnTxt}>📋 Copy</Text>
                </TouchableOpacity>
              </View>
              <TextInput
                style={[s.input, s.finalPromptBox]}
                value={finalPrompt}
                onChangeText={(t) => { setEditedPrompt(t); setManualOverride(true); }}
                placeholder="Face / Body / Attire prompt இங்கே தெரியும்..."
                placeholderTextColor="#64748B"
                multiline
              />

              {/* 3 Studio Launch Actions */}
              <Text style={s.label}>5. Open in Studio Tool</Text>
              <View style={s.launchCol}>
                <TouchableOpacity style={[s.launchBtn, s.launchCloud]} onPress={launchCloudDreamStudio}>
                  <Ionicons name="cloud-outline" size={20} color="#FFF" />
                  <View style={{ flex: 1 }}>
                    <Text style={s.launchTitle}>Cloud Dream Studio</Text>
                    <Text style={s.launchSub}>Prompt copy + reference link உடன் open ஆகும்</Text>
                  </View>
                  <Ionicons name="arrow-forward" size={18} color="#E9D5FF" />
                </TouchableOpacity>

                <TouchableOpacity style={[s.launchBtn, s.launchInpaint]} onPress={launchInpaintStudio}>
                  <Ionicons name="brush-outline" size={20} color="#FFF" />
                  <View style={{ flex: 1 }}>
                    <Text style={s.launchTitle}>Inpaint Studio</Text>
                    <Text style={s.launchSub}>தேர்ந்தெடுத்த photo canvas-ல் auto-load + prompt copy</Text>
                  </View>
                  <Ionicons name="arrow-forward" size={18} color="#BAE6FD" />
                </TouchableOpacity>

                <TouchableOpacity style={[s.launchBtn, s.launchSwap]} onPress={launchFaceSwap}>
                  <Ionicons name="swap-horizontal-outline" size={20} color="#FFF" />
                  <View style={{ flex: 1 }}>
                    <Text style={s.launchTitle}>Face Swap (FaceFusion)</Text>
                    <Text style={s.launchSub}>Main Avatar source face உடன் open ஆகும்</Text>
                  </View>
                  <Ionicons name="arrow-forward" size={18} color="#FBCFE8" />
                </TouchableOpacity>
              </View>
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <CloudAvatarPickerModal
        visible={showCloudPicker}
        title="☁️ Dress / Target Sample Photo"
        initialCharId={characterId}
        targetSlot="sample"
        onClose={() => setShowCloudPicker(false)}
        onApply={handleCloudSampleApply}
      />
    </>
  );
}

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#0F172A',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: 'rgba(192, 132, 252, 0.35)',
    maxHeight: '88%',
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#475569',
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#C084FC',
  },
  avatarFallback: {
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '800',
  },
  sub: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    maxHeight: 540,
  },
  label: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 10,
    marginBottom: 6,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
  },
  chipOn: {
    backgroundColor: 'rgba(147, 51, 234, 0.28)',
    borderColor: '#C084FC',
  },
  chipDisabled: {
    opacity: 0.4,
  },
  chipTxt: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  chipTxtOn: {
    color: '#F3E8FF',
    fontWeight: '700',
  },
  input: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 12,
    color: '#F8FAFC',
    fontSize: 13,
    paddingHorizontal: 12,
    paddingVertical: 9,
    minHeight: 42,
    textAlignVertical: 'top',
  },
  finalPromptBox: {
    minHeight: 74,
    borderColor: 'rgba(192, 132, 252, 0.45)',
  },
  sampleBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  sampleBtn: {
    flex: 1,
    backgroundColor: 'rgba(147, 51, 234, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(192, 132, 252, 0.6)',
    borderRadius: 12,
    paddingVertical: 9,
    alignItems: 'center',
  },
  sampleBtnBlue: {
    backgroundColor: 'rgba(59, 130, 246, 0.16)',
    borderColor: 'rgba(96, 165, 250, 0.6)',
  },
  sampleBtnTxt: {
    color: '#D8B4FE',
    fontSize: 12,
    fontWeight: '700',
  },
  samplePreviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 8,
    padding: 8,
    backgroundColor: '#1E293B',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#475569',
  },
  sampleThumb: {
    width: 54,
    height: 54,
    borderRadius: 10,
  },
  sampleTitle: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
  },
  extractBtn: {
    backgroundColor: '#7C3AED',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 10,
    minWidth: 112,
    alignItems: 'center',
  },
  extractBtnTxt: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '700',
  },
  clearSampleBtn: {
    backgroundColor: '#334155',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  clearSampleTxt: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
  },
  promptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  copyBtn: {
    backgroundColor: '#334155',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  copyBtnTxt: {
    color: '#E2E8F0',
    fontSize: 11,
    fontWeight: '700',
  },
  launchCol: {
    gap: 9,
    marginBottom: 14,
  },
  launchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
  },
  launchCloud: {
    backgroundColor: '#6D28D9',
  },
  launchInpaint: {
    backgroundColor: '#0369A1',
  },
  launchSwap: {
    backgroundColor: '#BE185D',
  },
  launchTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  launchSub: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 11,
    marginTop: 1,
  },
});
