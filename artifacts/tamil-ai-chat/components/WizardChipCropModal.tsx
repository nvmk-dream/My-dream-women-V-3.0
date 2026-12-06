import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import { LinearGradient } from 'expo-linear-gradient';

const PINK = '#FF3B9A';
const TARGET_W = 420;
const TARGET_H = 560; // Exact 3:4 portrait
const CHIP_DIR = `${FileSystem.documentDirectory}wizard_chip_images/`;

const ZOOM_STEPS = [1, 1.25, 1.5, 1.85, 2.25];

function sanitizeKey(chipKey: string) {
  return chipKey.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export async function ensureChipDir() {
  if (!FileSystem.documentDirectory) return;
  await FileSystem.makeDirectoryAsync(CHIP_DIR, { intermediates: true }).catch(() => {});
}

export async function deleteLocalChipFile(uri?: string) {
  if (!uri || !FileSystem.documentDirectory) return;
  if (uri.startsWith(CHIP_DIR)) {
    await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}

async function resolveLocalUri(uri: string): Promise<{ localUri: string; tempDownloaded: boolean }> {
  if (uri.startsWith('http://') || uri.startsWith('https://')) {
    const tmp = `${FileSystem.cacheDirectory}wizard_crop_src_${Date.now()}.jpg`;
    const dl = await FileSystem.downloadAsync(uri, tmp);
    return { localUri: dl.uri, tempDownloaded: true };
  }
  return { localUri: uri, tempDownloaded: false };
}

type Props = {
  visible: boolean;
  sourceUri: string | null;
  chipKey: string;
  chipLabel: string;
  previousUri?: string;
  onCancel: () => void;
  onSaved: (savedLocalUri: string) => void;
};

export default function WizardChipCropModal({
  visible,
  sourceUri,
  chipKey,
  chipLabel,
  previousUri,
  onCancel,
  onSaved,
}: Props) {
  const { width: winW, height: winH } = useWindowDimensions();
  const frameW = Math.min(Math.round(winW - 56), Math.round((winH - 300) * 0.75), 310);
  const frameH = Math.round(frameW * (4 / 3));

  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [loadingImg, setLoadingImg] = useState(false);
  const [saving, setSaving] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  const offsetRef = useRef({ x: 0, y: 0 });
  const dragStartRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (!visible || !sourceUri) return;
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    offsetRef.current = { x: 0, y: 0 };
    setImgSize(null);
    setLoadingImg(true);

    let active = true;
    Image.getSize(
      sourceUri,
      (w, h) => {
        if (!active) return;
        setImgSize({ w: Math.max(1, w), h: Math.max(1, h) });
        setLoadingImg(false);
      },
      () => {
        if (!active) return;
        // Fallback probe if getSize fails on certain content:// URIs
        ImageManipulator.manipulateAsync(sourceUri, [], {
          compress: 1,
          format: ImageManipulator.SaveFormat.JPEG,
        })
          .then(res => {
            if (!active) return;
            setImgSize({ w: Math.max(1, res.width), h: Math.max(1, res.height) });
            setLoadingImg(false);
          })
          .catch(() => {
            if (!active) return;
            setImgSize({ w: 900, h: 1200 });
            setLoadingImg(false);
          });
      },
    );
    return () => {
      active = false;
    };
  }, [visible, sourceUri]);

  // Base cover dimensions filling the 3:4 frame at zoom=1
  const { dispW, dispH, maxX, maxY } = useMemo(() => {
    if (!imgSize) return { dispW: frameW, dispH: frameH, maxX: 0, maxY: 0 };
    const coverScale = Math.max(frameW / imgSize.w, frameH / imgSize.h);
    const w = imgSize.w * coverScale * zoom;
    const h = imgSize.h * coverScale * zoom;
    return {
      dispW: w,
      dispH: h,
      maxX: Math.max(0, (w - frameW) / 2),
      maxY: Math.max(0, (h - frameH) / 2),
    };
  }, [imgSize, frameW, frameH, zoom]);

  const boundsRef = useRef({ maxX: 0, maxY: 0 });
  boundsRef.current = { maxX, maxY };

  const clampOffset = useCallback((x: number, y: number) => {
    const { maxX: mx, maxY: my } = boundsRef.current;
    return {
      x: Math.max(-mx, Math.min(mx, x)),
      y: Math.max(-my, Math.min(my, y)),
    };
  }, []);

  // Re-clamp offset when zoom shrinks
  useEffect(() => {
    const clamped = clampOffset(offsetRef.current.x, offsetRef.current.y);
    offsetRef.current = clamped;
    setOffset(clamped);
  }, [maxX, maxY, clampOffset]);

  // Default to slightly top-focused (face-friendly) once dimensions load
  useEffect(() => {
    if (imgSize && zoom === 1 && maxY > 0) {
      const topBias = Math.min(maxY, Math.round(maxY * 0.65));
      offsetRef.current = { x: 0, y: topBias };
      setOffset({ x: 0, y: topBias });
    }
  }, [imgSize]); // eslint-disable-line react-hooks/exhaustive-deps

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          dragStartRef.current = { ...offsetRef.current };
        },
        onPanResponderMove: (_, g) => {
          const next = clampOffset(dragStartRef.current.x + g.dx, dragStartRef.current.y + g.dy);
          offsetRef.current = next;
          setOffset(next);
        },
      }),
    [clampOffset],
  );

  const handleSave = useCallback(async () => {
    if (!sourceUri || saving) return;
    setSaving(true);
    let tempUri: string | null = null;
    try {
      const resolved = await resolveLocalUri(sourceUri);
      if (resolved.tempDownloaded) tempUri = resolved.localUri;

      // Probe true decoded pixel size (handles EXIF orientation cleanly)
      const baseW = imgSize?.w || TARGET_W;
      const baseH = imgSize?.h || TARGET_H;

      const coverScale = Math.max(frameW / baseW, frameH / baseH);
      const totalScale = coverScale * zoom;
      const renderedW = baseW * totalScale;
      const renderedH = baseH * totalScale;

      const leftInRendered = (renderedW - frameW) / 2 - offsetRef.current.x;
      const topInRendered = (renderedH - frameH) / 2 - offsetRef.current.y;

      let originX = Math.max(0, Math.round(leftInRendered / totalScale));
      let originY = Math.max(0, Math.round(topInRendered / totalScale));
      let cropW = Math.min(baseW - originX, Math.round(frameW / totalScale));
      let cropH = Math.min(baseH - originY, Math.round(frameH / totalScale));

      cropW = Math.max(10, cropW);
      cropH = Math.max(10, cropH);
      if (originX + cropW > baseW) originX = Math.max(0, baseW - cropW);
      if (originY + cropH > baseH) originY = Math.max(0, baseH - cropH);

      const manipulated = await ImageManipulator.manipulateAsync(
        resolved.localUri,
        [
          { crop: { originX, originY, width: cropW, height: cropH } },
          { resize: { width: TARGET_W, height: TARGET_H } },
        ],
        { compress: 0.88, format: ImageManipulator.SaveFormat.JPEG },
      );

      await ensureChipDir();
      const permanentUri = `${CHIP_DIR}${sanitizeKey(chipKey)}_${Date.now()}.jpg`;
      await FileSystem.copyAsync({ from: manipulated.uri, to: permanentUri });

      // Remove temporary download & previous saved file for this chip
      if (previousUri && previousUri !== permanentUri) {
        await deleteLocalChipFile(previousUri);
      }
      if (manipulated.uri !== permanentUri) {
        await FileSystem.deleteAsync(manipulated.uri, { idempotent: true }).catch(() => {});
      }

      onSaved(permanentUri);
    } catch (e: any) {
      Alert.alert('Crop Error', e?.message || 'Image crop & save முடியவில்லை.');
    } finally {
      if (tempUri) {
        await FileSystem.deleteAsync(tempUri, { idempotent: true }).catch(() => {});
      }
      setSaving(false);
    }
  }, [sourceUri, saving, imgSize, frameW, frameH, zoom, chipKey, previousUri, onSaved]);

  if (!visible || !sourceUri) return null;

  return (
    <Modal visible transparent={false} animationType="slide" onRequestClose={onCancel}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={onCancel} style={styles.headerBtn} disabled={saving}>
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ alignItems: 'center' }}>
            <Text style={styles.headerTitle}>Crop 3:4 — {chipLabel}</Text>
            <Text style={styles.headerSub}>Drag photo to center face • 420 × 560</Text>
          </View>
          <View style={{ width: 38 }} />
        </View>

        {/* Interactive 3:4 Crop Frame */}
        <View style={styles.stage}>
          <View
            style={[styles.frame, { width: frameW, height: frameH }]}
            {...panResponder.panHandlers}
          >
            {loadingImg ? (
              <View style={styles.loaderBox}>
                <ActivityIndicator size="large" color={PINK} />
              </View>
            ) : (
              <Image
                source={{ uri: sourceUri }}
                style={{
                  width: dispW,
                  height: dispH,
                  transform: [{ translateX: offset.x }, { translateY: offset.y }],
                }}
                resizeMode="cover"
              />
            )}

            {/* Rule-of-thirds subtle crop guide */}
            <View style={styles.gridOverlay} pointerEvents="none">
              <View style={[styles.gridH, { top: '33.3%' }]} />
              <View style={[styles.gridH, { top: '66.6%' }]} />
              <View style={[styles.gridV, { left: '33.3%' }]} />
              <View style={[styles.gridV, { left: '66.6%' }]} />
            </View>

            {/* Preview bottom label so user sees exact final chip look */}
            <LinearGradient
              colors={['transparent', 'rgba(8,8,14,0.88)']}
              locations={[0.7, 1]}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
            <Text style={styles.previewChipLabel} pointerEvents="none">
              {chipLabel}
            </Text>
          </View>
        </View>

        {/* Quick Position & Zoom Controls */}
        <View style={styles.controls}>
          <View style={styles.controlRow}>
            <Text style={styles.ctrlLabel}>ALIGN</Text>
            <View style={styles.pillRow}>
              <TouchableOpacity
                style={styles.smallPill}
                onPress={() => {
                  const next = clampOffset(offsetRef.current.x, maxY);
                  offsetRef.current = next;
                  setOffset(next);
                }}
              >
                <Text style={styles.smallPillText}>Top / Face</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.smallPill}
                onPress={() => {
                  offsetRef.current = { x: 0, y: 0 };
                  setOffset({ x: 0, y: 0 });
                }}
              >
                <Text style={styles.smallPillText}>Center</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.smallPill}
                onPress={() => {
                  const next = clampOffset(offsetRef.current.x, -maxY);
                  offsetRef.current = next;
                  setOffset(next);
                }}
              >
                <Text style={styles.smallPillText}>Bottom</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.controlRow}>
            <Text style={styles.ctrlLabel}>ZOOM</Text>
            <View style={styles.pillRow}>
              {ZOOM_STEPS.map(z => {
                const active = zoom === z;
                return (
                  <TouchableOpacity
                    key={z}
                    style={[styles.zoomPill, active && styles.zoomPillActive]}
                    onPress={() => setZoom(z)}
                  >
                    <Text style={[styles.zoomPillText, active && styles.zoomPillTextActive]}>
                      {z}×
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        {/* Bottom Actions */}
        <View style={styles.footer}>
          <TouchableOpacity
            onPress={onCancel}
            disabled={saving}
            style={styles.cancelBtn}
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleSave}
            disabled={saving || loadingImg}
            style={{ flex: 1 }}
            activeOpacity={0.86}
          >
            <LinearGradient
              colors={['#FF3B9A', '#D91B82']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[styles.saveBtn, (saving || loadingImg) && { opacity: 0.65 }]}
            >
              {saving ? (
                <>
                  <ActivityIndicator size="small" color="#FFFFFF" />
                  <Text style={styles.saveText}>Saving 3:4...</Text>
                </>
              ) : (
                <>
                  <Ionicons name="checkmark" size={19} color="#FFFFFF" />
                  <Text style={styles.saveText}>Save 3:4 Crop</Text>
                </>
              )}
            </LinearGradient>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#09090F',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  headerBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#171724',
    borderWidth: 1,
    borderColor: '#2A2A3F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '900',
  },
  headerSub: {
    color: '#9CA3AF',
    fontSize: 11.5,
    marginTop: 2,
  },
  stage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  frame: {
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#141420',
    borderWidth: 2.5,
    borderColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: PINK,
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
  loaderBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridOverlay: {
    ...StyleSheet.absoluteFillObject,
  },
  gridH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  gridV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  previewChipLabel: {
    position: 'absolute',
    bottom: 12,
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.8,
    textShadowColor: 'rgba(0,0,0,0.9)',
    textShadowRadius: 6,
  },
  controls: {
    paddingHorizontal: 18,
    paddingBottom: 12,
    gap: 10,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  ctrlLabel: {
    color: '#9CA3AF',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8,
    width: 46,
  },
  pillRow: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
  },
  smallPill: {
    flex: 1,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#181826',
    borderWidth: 1,
    borderColor: '#2B2B40',
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallPillText: {
    color: '#E5E7EB',
    fontSize: 11.5,
    fontWeight: '700',
  },
  zoomPill: {
    flex: 1,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#181826',
    borderWidth: 1,
    borderColor: '#2B2B40',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomPillActive: {
    backgroundColor: 'rgba(255,59,154,0.2)',
    borderColor: PINK,
  },
  zoomPillText: {
    color: '#9CA3AF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  zoomPillTextActive: {
    color: '#FFFFFF',
    fontWeight: '900',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderColor: '#1C1C2B',
  },
  cancelBtn: {
    height: 50,
    paddingHorizontal: 18,
    borderRadius: 15,
    backgroundColor: '#181826',
    borderWidth: 1,
    borderColor: '#2B2B40',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    color: '#D1D5DB',
    fontSize: 14,
    fontWeight: '700',
  },
  saveBtn: {
    height: 50,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  saveText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '900',
  },
});
