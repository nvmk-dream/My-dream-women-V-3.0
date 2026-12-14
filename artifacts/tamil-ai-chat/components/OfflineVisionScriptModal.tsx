import React, { useState, useEffect, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { requestPhotoVideoPermissionsAsync } from '../services/media-permissions';
import {
  OFFLINE_VISION_PRESETS,
  type OfflineVisionModelId,
  type VisionModelStatus,
  type VisionDownloadProgress,
  getSelectedVisionModelId,
  setSelectedVisionModelId,
  getVisionModelStatus,
  downloadVisionModel,
  cancelVisionDownload,
  importCustomVisionFile,
  deleteVisionModel,
} from '../services/offline-vision';

interface Props {
  visible: boolean;
  onClose: () => void;
  onPickImage: (uri: string, modelId: OfflineVisionModelId) => void;
}

function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${Math.round(mb)} MB`;
}

export default function OfflineVisionScriptModal({
  visible,
  onClose,
  onPickImage,
}: Props) {
  const [selectedId, setSelectedId] =
    useState<OfflineVisionModelId>('minicpm-v-4.7-1b');
  const [statuses, setStatuses] = useState<
    Record<OfflineVisionModelId, VisionModelStatus | null>
  >({
    'minicpm-v-4.7-1b': null,
    'qwen3-vl-2b-abliterated': null,
    custom: null,
  });
  const [downloadingId, setDownloadingId] =
    useState<OfflineVisionModelId | null>(null);
  const [dlProgress, setDlProgress] = useState<VisionDownloadProgress | null>(
    null,
  );
  const [copyingCustom, setCopyingCustom] = useState<'model' | 'mmproj' | null>(
    null,
  );
  const [errorText, setErrorText] = useState<string>('');

  const refreshStatuses = useCallback(async () => {
    try {
      const [savedId, s1, s2, s3] = await Promise.all([
        getSelectedVisionModelId(),
        getVisionModelStatus('minicpm-v-4.7-1b'),
        getVisionModelStatus('qwen3-vl-2b-abliterated'),
        getVisionModelStatus('custom'),
      ]);
      setSelectedId(savedId);
      setStatuses({
        'minicpm-v-4.7-1b': s1,
        'qwen3-vl-2b-abliterated': s2,
        custom: s3,
      });
    } catch {}
  }, []);

  useEffect(() => {
    if (visible) {
      setErrorText('');
      void refreshStatuses();
    }
  }, [visible, refreshStatuses]);

  const handleSelectModel = async (id: OfflineVisionModelId) => {
    setErrorText('');
    setSelectedId(id);
    await setSelectedVisionModelId(id).catch(() => {});
  };

  const handleStartDownload = async (
    id: Exclude<OfflineVisionModelId, 'custom'>,
  ) => {
    if (downloadingId) return;
    setErrorText('');
    setDownloadingId(id);
    setDlProgress({
      modelId: id,
      stageLabel: 'Download தொடங்குகிறது...',
      progress: 0,
      bytesWritten: 0,
      totalBytes: 1,
    });
    try {
      await downloadVisionModel(id, (p) => setDlProgress(p));
      await refreshStatuses();
    } catch (e: any) {
      if (e?.message !== 'Download cancelled') {
        setErrorText(e?.message || 'Download failed. மீண்டும் try பண்ணுங்க.');
      }
    } finally {
      setDownloadingId(null);
      setDlProgress(null);
      void refreshStatuses();
    }
  };

  const handleCancelDownload = () => {
    cancelVisionDownload();
    setDownloadingId(null);
    setDlProgress(null);
  };

  const handleDeleteModel = (id: OfflineVisionModelId, label: string) => {
    Alert.alert(
      'Model Delete?',
      `${label} offline files-ஐ delete செய்யவா? Storage space free ஆகும்.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteVisionModel(id);
            await refreshStatuses();
          },
        },
      ],
    );
  };

  const handlePickCustomFile = async (kind: 'model' | 'mmproj') => {
    if (copyingCustom) return;
    setErrorText('');
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      const name = asset.name || `${kind}.gguf`;
      if (!name.toLowerCase().endsWith('.gguf')) {
        Alert.alert('GGUF File தேவை', 'தயவு செய்து .gguf file மட்டும் select பண்ணுங்க.');
        return;
      }
      setCopyingCustom(kind);
      await importCustomVisionFile(kind, asset.uri, name);
      await handleSelectModel('custom');
      await refreshStatuses();
    } catch (e: any) {
      setErrorText(e?.message || 'File import ஆகவில்லை.');
    } finally {
      setCopyingCustom(null);
    }
  };

  const handlePickGallery = async () => {
    const status = statuses[selectedId];
    if (!status?.downloaded) {
      Alert.alert(
        'Model Ready இல்லை',
        'முதலில் Offline Vision model-ஐ download (அல்லது select) செய்யுங்க.',
      );
      return;
    }
    const perm = await requestPhotoVideoPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission வேணும்', 'Photos access allow பண்ணுங்க');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.9,
    });
    if (res.canceled || !res.assets?.[0]?.uri) return;
    onPickImage(res.assets[0].uri, selectedId);
  };

  const activePreset =
    selectedId === 'custom'
      ? null
      : (OFFLINE_VISION_PRESETS.find((p) => p.id === selectedId) ??
        OFFLINE_VISION_PRESETS[0]);
  const activeStatus = statuses[selectedId];
  const isDownloadingSelected = downloadingId === selectedId;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={s.overlay}>
        <View style={s.card}>
          <View style={s.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>📱 Offline Vision (llama.cpp)</Text>
              <Text style={s.subtitle}>
                Internet இல்லாமல் phone-லேயே accurate script generate ஆகும்
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={s.closeBtn}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Text style={s.closeTxt}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView
            style={{ maxHeight: 460 }}
            showsVerticalScrollIndicator={false}
          >
            {/* Model selector cards */}
            {OFFLINE_VISION_PRESETS.map((preset) => {
              const st = statuses[preset.id];
              const isSelected = selectedId === preset.id;
              return (
                <TouchableOpacity
                  key={preset.id}
                  activeOpacity={0.85}
                  onPress={() => void handleSelectModel(preset.id)}
                  style={[
                    s.modelCard,
                    isSelected && s.modelCardSelected,
                  ]}
                >
                  <View style={s.modelTopRow}>
                    <Text
                      style={[
                        s.modelName,
                        isSelected && { color: '#065F46' },
                      ]}
                    >
                      {preset.name}
                    </Text>
                    <View
                      style={[
                        s.badge,
                        preset.id === 'minicpm-v-4.7-1b'
                          ? s.badgePrimary
                          : s.badgeUncensored,
                      ]}
                    >
                      <Text
                        style={[
                          s.badgeTxt,
                          preset.id === 'minicpm-v-4.7-1b'
                            ? { color: '#065F46' }
                            : { color: '#9D174D' },
                        ]}
                      >
                        {preset.badge}
                      </Text>
                    </View>
                  </View>
                  <Text style={s.modelSub}>{preset.subtitle}</Text>
                  <View style={s.metaRow}>
                    <Text style={s.metaTxt}>
                      💾 {preset.sizeLabel} · 🧠 {preset.ramLabel}
                    </Text>
                    <Text
                      style={[
                        s.statusPill,
                        st?.downloaded ? s.statusReady : s.statusMissing,
                      ]}
                    >
                      {st?.downloaded ? '✅ Ready' : '⬇️ Not Downloaded'}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}

            {/* Custom GGUF option */}
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => void handleSelectModel('custom')}
              style={[
                s.modelCard,
                selectedId === 'custom' && s.modelCardSelected,
              ]}
            >
              <View style={s.modelTopRow}>
                <Text
                  style={[
                    s.modelName,
                    selectedId === 'custom' && { color: '#065F46' },
                  ]}
                >
                  Custom Local GGUF + mmproj
                </Text>
                <View style={[s.badge, { backgroundColor: '#EDE9FE' }]}>
                  <Text style={[s.badgeTxt, { color: '#5B21B6' }]}>Local</Text>
                </View>
              </View>
              <Text style={s.modelSub}>
                Phone-ல் உள்ள உங்கள் சொந்த GGUF & mmproj files select செய்ய
              </Text>
              <View style={s.metaRow}>
                <Text style={s.metaTxt}>
                  {statuses.custom?.downloaded
                    ? `💾 ${formatSize(statuses.custom.totalBytes)}`
                    : 'model.gguf + mmproj.gguf'}
                </Text>
                <Text
                  style={[
                    s.statusPill,
                    statuses.custom?.downloaded ? s.statusReady : s.statusMissing,
                  ]}
                >
                  {statuses.custom?.downloaded ? '✅ Ready' : '📁 Pick Files'}
                </Text>
              </View>
            </TouchableOpacity>

            {/* Custom File Pickers */}
            {selectedId === 'custom' && (
              <View style={s.customBox}>
                <TouchableOpacity
                  style={s.customPickBtn}
                  onPress={() => void handlePickCustomFile('model')}
                  disabled={copyingCustom !== null}
                >
                  <Text style={s.customPickTxt}>
                    {copyingCustom === 'model'
                      ? '⏳ Copying Model GGUF...'
                      : statuses.custom?.hasModelFile
                        ? `✅ Model: ${statuses.custom.customInfo?.modelName}`
                        : '1️⃣ Pick Model (.gguf)'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={s.customPickBtn}
                  onPress={() => void handlePickCustomFile('mmproj')}
                  disabled={copyingCustom !== null}
                >
                  <Text style={s.customPickTxt}>
                    {copyingCustom === 'mmproj'
                      ? '⏳ Copying mmproj GGUF...'
                      : statuses.custom?.hasMmprojFile
                        ? `✅ mmproj: ${statuses.custom.customInfo?.mmprojName}`
                        : '2️⃣ Pick Projector (mmproj*.gguf)'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Download progress box */}
            {isDownloadingSelected && dlProgress && (
              <View style={s.dlBox}>
                <View style={s.dlTop}>
                  <ActivityIndicator size="small" color="#059669" />
                  <Text style={s.dlStage}>{dlProgress.stageLabel}</Text>
                  <Text style={s.dlPct}>
                    {Math.round(dlProgress.progress * 100)}%
                  </Text>
                </View>
                <View style={s.progressTrack}>
                  <View
                    style={[
                      s.progressFill,
                      {
                        width: `${Math.max(
                          2,
                          Math.min(100, Math.round(dlProgress.progress * 100)),
                        )}%`,
                      },
                    ]}
                  />
                </View>
                <Text style={s.dlBytes}>
                  {formatSize(dlProgress.bytesWritten)} /{' '}
                  {formatSize(dlProgress.totalBytes)}
                </Text>
                <TouchableOpacity
                  style={s.cancelDlBtn}
                  onPress={handleCancelDownload}
                >
                  <Text style={s.cancelDlTxt}>Cancel Download</Text>
                </TouchableOpacity>
              </View>
            )}

            {errorText ? <Text style={s.errTxt}>⚠️ {errorText}</Text> : null}
          </ScrollView>

          {/* Bottom Primary Actions */}
          <View style={s.footerActions}>
            {activeStatus?.downloaded ? (
              <>
                <TouchableOpacity
                  style={s.primaryBtn}
                  activeOpacity={0.85}
                  onPress={() => void handlePickGallery()}
                >
                  <Text style={s.primaryBtnTxt}>
                    🖼️ Pick Photo (Run Offline)
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={s.deleteBtn}
                  onPress={() =>
                    handleDeleteModel(
                      selectedId,
                      activePreset?.name || 'Custom GGUF',
                    )
                  }
                >
                  <Text style={s.deleteBtnTxt}>🗑️ Delete Model Files</Text>
                </TouchableOpacity>
              </>
            ) : activePreset && !isDownloadingSelected ? (
              <TouchableOpacity
                style={[s.primaryBtn, { backgroundColor: '#059669' }]}
                activeOpacity={0.85}
                onPress={() => void handleStartDownload(activePreset.id)}
                disabled={downloadingId !== null}
              >
                <Text style={s.primaryBtnTxt}>
                  ⬇️ Download {activePreset.name} ({activePreset.sizeLabel})
                </Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity style={s.backBtn} onPress={onClose}>
              <Text style={s.backBtnTxt}>← Online / Offline Mode Chooser</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 18,
    borderWidth: 1.5,
    borderColor: '#A7F3D0',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
    gap: 10,
  },
  title: { fontSize: 17, fontWeight: '800', color: '#064E3B' },
  subtitle: { fontSize: 12, color: '#6B7280', marginTop: 2, fontWeight: '600' },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeTxt: { fontSize: 15, fontWeight: '800', color: '#374151' },
  modelCard: {
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    backgroundColor: '#F9FAFB',
    padding: 12,
    marginBottom: 10,
  },
  modelCardSelected: {
    borderColor: '#10B981',
    backgroundColor: '#ECFDF5',
  },
  modelTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modelName: { fontSize: 14, fontWeight: '800', color: '#111827', flex: 1 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  badgePrimary: { backgroundColor: '#D1FAE5' },
  badgeUncensored: { backgroundColor: '#FCE7F3' },
  badgeTxt: { fontSize: 11, fontWeight: '800' },
  modelSub: { fontSize: 12, color: '#4B5563', marginTop: 4, fontWeight: '600' },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  metaTxt: { fontSize: 11, color: '#6B7280', fontWeight: '700' },
  statusPill: {
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    overflow: 'hidden',
  },
  statusReady: { backgroundColor: '#D1FAE5', color: '#065F46' },
  statusMissing: { backgroundColor: '#F3F4F6', color: '#4B5563' },
  customBox: { gap: 8, marginBottom: 10 },
  customPickBtn: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
  },
  customPickTxt: { fontSize: 12, fontWeight: '700', color: '#5B21B6' },
  dlBox: {
    backgroundColor: '#ECFDF5',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    marginBottom: 10,
  },
  dlTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dlStage: { flex: 1, fontSize: 12, fontWeight: '800', color: '#065F46' },
  dlPct: { fontSize: 12, fontWeight: '800', color: '#059669' },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: '#D1FAE5',
    overflow: 'hidden',
    marginTop: 8,
  },
  progressFill: { height: '100%', backgroundColor: '#059669', borderRadius: 4 },
  dlBytes: {
    fontSize: 11,
    color: '#047857',
    fontWeight: '700',
    marginTop: 6,
    textAlign: 'right',
  },
  cancelDlBtn: {
    marginTop: 8,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
  },
  cancelDlTxt: { fontSize: 12, fontWeight: '700', color: '#B91C1C' },
  errTxt: {
    fontSize: 12,
    color: '#DC2626',
    fontWeight: '700',
    marginTop: 4,
    marginBottom: 8,
  },
  footerActions: { marginTop: 8, gap: 8 },
  primaryBtn: {
    backgroundColor: '#059669',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnTxt: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  deleteBtn: {
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
  },
  deleteBtnTxt: { fontSize: 12, fontWeight: '700', color: '#DC2626' },
  backBtn: {
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
  },
  backBtnTxt: { fontSize: 13, fontWeight: '700', color: '#374151' },
});
