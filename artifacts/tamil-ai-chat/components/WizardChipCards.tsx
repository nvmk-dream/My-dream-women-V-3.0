import React, { useState, useEffect } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import {
  WIZARD_IMAGES,
  type ColorSwatchOption,
  type DetailCategoryMeta,
  type ImageChipOption,
  type WizardStyle,
} from '../constants/character-wizard-data';

export const PINK = '#FF3B9A';
export const PINK_SOFT = 'rgba(255, 59, 154, 0.16)';
export const CARD_BG = '#151521';
export const CARD_BORDER = '#27273A';

type ImageChipGridProps = {
  options: ImageChipOption[];
  selectedId: string;
  onSelect: (id: string) => void;
  columns?: 3 | 4;
  wizardStyle?: WizardStyle;
  cardWidth: number;
  customValue?: string;
  onCustomChange?: (text: string) => void;
  customPlaceholder?: string;
  categoryPrefix?: string;
  customImages?: Record<string, string>;
  editImagesMode?: boolean;
  onEditChipImage?: (chipKey: string, chipLabel: string) => void;
};

export function ImageChipGrid({
  options,
  selectedId,
  onSelect,
  columns = 4,
  wizardStyle = 'realistic',
  cardWidth,
  customValue,
  onCustomChange,
  customPlaceholder = 'Type custom option...',
  categoryPrefix,
  customImages,
  editImagesMode = false,
  onEditChipImage,
}: ImageChipGridProps) {
  // Exact 3:4 portrait aspect ratio so cropped photos fit edge-to-edge without distortion
  const cardHeight = Math.round(cardWidth * (4 / 3));
  const showCustomInput = selectedId === 'custom' && !!onCustomChange;

  return (
    <View>
      <View style={styles.gridWrap}>
        {options.map(opt => {
          const selected = opt.id === selectedId;
          const chipKey = categoryPrefix ? `${categoryPrefix}:${opt.id}` : opt.id;
          const customUri = customImages?.[chipKey];
          const defaultSrc =
            wizardStyle === 'anime' && opt.imageKey === 'realistic'
              ? WIZARD_IMAGES.anime
              : WIZARD_IMAGES[opt.imageKey];
          const imgSrc = customUri ? { uri: customUri } : defaultSrc;

          const canEdit = !!onEditChipImage && !opt.isCustom;

          return (
            <TouchableOpacity
              key={opt.id}
              activeOpacity={0.84}
              delayLongPress={300}
              onPress={() => {
                if (editImagesMode && canEdit) {
                  onEditChipImage(chipKey, opt.label);
                } else {
                  onSelect(opt.id);
                }
              }}
              onLongPress={() => {
                if (canEdit) {
                  onEditChipImage(chipKey, opt.label);
                }
              }}
              style={[
                styles.chipCard,
                { width: cardWidth, height: cardHeight },
                selected && styles.chipCardSelected,
                editImagesMode && canEdit && styles.chipCardEditing,
              ]}
            >
              {/* Unpadded full-bleed media layer */}
              <View style={styles.chipMediaLayer}>
                <Image
                  source={imgSrc}
                  style={styles.chipImage}
                  resizeMode="cover"
                />
                {!customUri && (
                  <View style={[StyleSheet.absoluteFill, { backgroundColor: opt.tint }]} />
                )}
                <LinearGradient
                  colors={['transparent', 'rgba(10,10,16,0.28)', 'rgba(8,8,14,0.92)']}
                  locations={[0.45, 0.72, 1]}
                  style={StyleSheet.absoluteFill}
                />
              </View>

              {opt.isCustom && (
                <View style={styles.customPlusWrap} pointerEvents="none">
                  <View style={styles.customPlusCircle}>
                    <Ionicons name="add" size={20} color="#fff" />
                  </View>
                </View>
              )}

              {selected && !editImagesMode && (
                <View style={styles.checkBadge} pointerEvents="none">
                  <Ionicons name="checkmark" size={12} color="#fff" />
                </View>
              )}

              {editImagesMode && canEdit && (
                <View style={styles.editBadge} pointerEvents="none">
                  <Ionicons name="pencil" size={11} color="#fff" />
                </View>
              )}

              {!!customUri && !editImagesMode && (
                <View style={styles.customDotBadge} pointerEvents="none">
                  <Ionicons name="image" size={9} color="#fff" />
                </View>
              )}

              {/* Separate label overlay so padding never shifts the background Image */}
              <View style={styles.chipLabelOverlay} pointerEvents="none">
                <Text
                  style={[
                    styles.chipLabel,
                    columns === 3 && styles.chipLabelLarge,
                    selected && styles.chipLabelSelected,
                  ]}
                  numberOfLines={2}
                >
                  {opt.label}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
      {showCustomInput && (
        <View style={styles.customInputBox}>
          <Ionicons name="create-outline" size={16} color={PINK} style={{ marginRight: 8 }} />
          <TextInput
            value={customValue}
            onChangeText={onCustomChange}
            placeholder={customPlaceholder}
            placeholderTextColor="#6B7280"
            style={styles.customInput}
            returnKeyType="done"
          />
        </View>
      )}
    </View>
  );
}

type HorizontalImageChipRowProps = {
  options: ImageChipOption[];
  selectedId: string;
  onSelect: (id: string) => void;
  wizardStyle?: WizardStyle;
  chipWidth?: number;
  categoryPrefix?: string;
  customImages?: Record<string, string>;
  editImagesMode?: boolean;
  onEditChipImage?: (chipKey: string, chipLabel: string) => void;
};

export function HorizontalImageChipRow({
  options,
  selectedId,
  onSelect,
  wizardStyle = 'realistic',
  chipWidth = 90,
  categoryPrefix,
  customImages,
  editImagesMode = false,
  onEditChipImage,
}: HorizontalImageChipRowProps) {
  // Exact 3:4 portrait ratio
  const chipHeight = Math.round(chipWidth * (4 / 3));
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.hRowContent}
    >
      {options.map(opt => {
        const selected = opt.id === selectedId;
        const chipKey = categoryPrefix ? `${categoryPrefix}:${opt.id}` : opt.id;
        const customUri = customImages?.[chipKey];
        const defaultSrc =
          wizardStyle === 'anime' && opt.imageKey === 'realistic'
            ? WIZARD_IMAGES.anime
            : WIZARD_IMAGES[opt.imageKey];
        const imgSrc = customUri ? { uri: customUri } : defaultSrc;
        const canEdit = !!onEditChipImage && !opt.isCustom;

        return (
          <TouchableOpacity
            key={opt.id}
            activeOpacity={0.84}
            delayLongPress={300}
            onPress={() => {
              if (editImagesMode && canEdit) {
                onEditChipImage(chipKey, opt.label);
              } else {
                onSelect(opt.id);
              }
            }}
            onLongPress={() => {
              if (canEdit) onEditChipImage(chipKey, opt.label);
            }}
            style={[
              styles.chipCard,
              { width: chipWidth, height: chipHeight },
              selected && styles.chipCardSelected,
              editImagesMode && canEdit && styles.chipCardEditing,
            ]}
          >
            <View style={styles.chipMediaLayer}>
              <Image source={imgSrc} style={styles.chipImage} resizeMode="cover" />
              {!customUri && (
                <View style={[StyleSheet.absoluteFill, { backgroundColor: opt.tint }]} />
              )}
              <LinearGradient
                colors={['transparent', 'rgba(8,8,14,0.92)']}
                locations={[0.5, 1]}
                style={StyleSheet.absoluteFill}
              />
            </View>

            {selected && !editImagesMode && (
              <View style={styles.checkBadge} pointerEvents="none">
                <Ionicons name="checkmark" size={12} color="#fff" />
              </View>
            )}
            {editImagesMode && canEdit && (
              <View style={styles.editBadge} pointerEvents="none">
                <Ionicons name="pencil" size={11} color="#fff" />
              </View>
            )}
            {!!customUri && !editImagesMode && (
              <View style={styles.customDotBadge} pointerEvents="none">
                <Ionicons name="image" size={9} color="#fff" />
              </View>
            )}

            <View style={styles.chipLabelOverlay} pointerEvents="none">
              <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]} numberOfLines={1}>
                {opt.label}
              </Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

type ChipImageActionModalProps = {
  visible: boolean;
  chipLabel: string;
  currentCustomUri?: string;
  onClose: () => void;
  onPickGallery: () => void;
  onPickCloud: () => void;
  onRecropCurrent?: () => void;
  onResetDefault: () => void;
};

export function ChipImageActionModal({
  visible,
  chipLabel,
  currentCustomUri,
  onClose,
  onPickGallery,
  onPickCloud,
  onRecropCurrent,
  onResetDefault,
}: ChipImageActionModalProps) {
  if (!visible) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.modalBackdrop} onPress={onClose}>
        <Pressable style={styles.modalSheet} onPress={() => {}}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <View style={[styles.modalIconWrap, { backgroundColor: PINK_SOFT }]}>
              <Ionicons name="crop-outline" size={19} color={PINK} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>{chipLabel} — Chip Image</Text>
              <Text style={styles.modalSub}>Auto 3:4 crop • Saved to Cloudinary permanently</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.modalCloseBtn}>
              <Ionicons name="close" size={20} color="#9CA3AF" />
            </TouchableOpacity>
          </View>

          {!!currentCustomUri && (
            <View style={styles.actionPreviewRow}>
              <Image
                source={{ uri: currentCustomUri }}
                style={styles.actionPreviewThumb}
                resizeMode="cover"
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.actionPreviewTitle}>Custom image set ✓</Text>
                <Text style={styles.actionPreviewHint}>
                  3:4 size-ல் Cloudinary (my-girls/chips-image) backup-உடன் save ஆகும் — reinstall செய்தாலும் இருக்கும்.
                </Text>
              </View>
            </View>
          )}

          <TouchableOpacity style={styles.actionRowBtn} activeOpacity={0.82} onPress={onPickGallery}>
            <View style={[styles.actionRowIcon, { backgroundColor: 'rgba(56,189,248,0.16)' }]}>
              <Ionicons name="images-outline" size={20} color="#38BDF8" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.actionRowTitle}>Choose from Phone Gallery</Text>
              <Text style={styles.actionRowSub}>Interactive 3:4 crop tool-உடன் set ஆகும்</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#6B7280" />
          </TouchableOpacity>

          <TouchableOpacity style={styles.actionRowBtn} activeOpacity={0.82} onPress={onPickCloud}>
            <View style={[styles.actionRowIcon, { backgroundColor: 'rgba(52,211,153,0.16)' }]}>
              <Ionicons name="cloud-outline" size={20} color="#34D399" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.actionRowTitle}>Choose from My Cloud</Text>
              <Text style={styles.actionRowSub}>AI Girls Cloud / Avatars-லிருந்து 3:4 crop</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#6B7280" />
          </TouchableOpacity>

          {!!currentCustomUri && !!onRecropCurrent && (
            <TouchableOpacity style={styles.actionRowBtn} activeOpacity={0.82} onPress={onRecropCurrent}>
              <View style={[styles.actionRowIcon, { backgroundColor: 'rgba(192,132,252,0.16)' }]}>
                <Ionicons name="crop" size={20} color="#C084FC" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.actionRowTitle}>Adjust 3:4 Crop</Text>
                <Text style={styles.actionRowSub}>இருக்கும் image-ஐ zoom / reposition செய்ய</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#6B7280" />
            </TouchableOpacity>
          )}

          {!!currentCustomUri && (
            <TouchableOpacity
              style={[styles.actionRowBtn, styles.actionRowDanger]}
              activeOpacity={0.82}
              onPress={onResetDefault}
            >
              <View style={[styles.actionRowIcon, { backgroundColor: 'rgba(244,63,94,0.16)' }]}>
                <Ionicons name="refresh-outline" size={20} color="#FB7185" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.actionRowTitle, { color: '#FDA4AF' }]}>Reset to Default</Text>
                <Text style={styles.actionRowSub}>Custom image-ஐ நீக்கி default வைக்க</Text>
              </View>
            </TouchableOpacity>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

type ColorSwatchRowProps = {
  options: ColorSwatchOption[];
  selectedId: string;
  onSelect: (id: string) => void;
};

export function ColorSwatchRow({ options, selectedId, onSelect }: ColorSwatchRowProps) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.swatchRow}
    >
      {options.map(opt => {
        const selected = opt.id === selectedId;
        const isLight = ['#FBE3D3', '#F3CFAF', '#E9C97B', '#CBD5E1'].includes(opt.color);
        return (
          <TouchableOpacity
            key={opt.id}
            activeOpacity={0.8}
            onPress={() => onSelect(opt.id)}
            style={styles.swatchItem}
          >
            <View style={[styles.swatchRing, selected && styles.swatchRingSelected]}>
              <View style={[styles.swatchCircle, { backgroundColor: opt.color }]}>
                {selected && (
                  <Ionicons
                    name="checkmark"
                    size={16}
                    color={isLight ? '#111827' : '#FFFFFF'}
                  />
                )}
              </View>
            </View>
            <Text
              style={[styles.swatchLabel, selected && styles.swatchLabelSelected]}
              numberOfLines={1}
            >
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

type DetailPickerModalProps = {
  category: DetailCategoryMeta | null;
  currentValue: string;
  onClose: () => void;
  onSave: (value: string) => void;
};

export function DetailPickerModal({
  category,
  currentValue,
  onClose,
  onSave,
}: DetailPickerModalProps) {
  const [customText, setCustomText] = useState('');

  useEffect(() => {
    if (!category) return;
    const isPreset = category.options.some(o => o.label === currentValue);
    setCustomText(isPreset ? '' : currentValue);
  }, [category, currentValue]);

  if (!category) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.modalBackdrop} onPress={onClose}>
        <Pressable style={styles.modalSheet} onPress={() => {}}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <View style={[styles.modalIconWrap, { backgroundColor: `${category.accent}22` }]}>
              <Ionicons name={category.icon as any} size={18} color={category.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>Select {category.title}</Text>
              <Text style={styles.modalSub}>{category.subtitle}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.modalCloseBtn}>
              <Ionicons name="close" size={20} color="#9CA3AF" />
            </TouchableOpacity>
          </View>

          <ScrollView style={{ maxHeight: 310 }} showsVerticalScrollIndicator={false}>
            <View style={styles.pillGrid}>
              {category.options.map(opt => {
                const selected = currentValue === opt.label;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    activeOpacity={0.8}
                    onPress={() => {
                      onSave(opt.label);
                      onClose();
                    }}
                    style={[styles.detailPill, selected && styles.detailPillSelected]}
                  >
                    <Text style={styles.detailPillEmoji}>{opt.emoji}</Text>
                    <Text style={[styles.detailPillText, selected && styles.detailPillTextSelected]}>
                      {opt.label}
                    </Text>
                    {selected && <Ionicons name="checkmark-circle" size={16} color={PINK} />}
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>

          <View style={styles.modalCustomRow}>
            <TextInput
              value={customText}
              onChangeText={setCustomText}
              placeholder={`Custom ${category.title.toLowerCase()}...`}
              placeholderTextColor="#6B7280"
              style={styles.modalCustomInput}
              returnKeyType="done"
              onSubmitEditing={() => {
                if (customText.trim()) {
                  onSave(customText.trim());
                  onClose();
                }
              }}
            />
            <TouchableOpacity
              disabled={!customText.trim()}
              onPress={() => {
                if (customText.trim()) {
                  onSave(customText.trim());
                  onClose();
                }
              }}
              style={[
                styles.modalApplyBtn,
                !customText.trim() && { opacity: 0.45 },
              ]}
            >
              <Text style={styles.modalApplyText}>Apply</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  gridWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  hRowContent: {
    gap: 8,
    paddingRight: 8,
  },
  chipCard: {
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: CARD_BG,
    borderWidth: 1.5,
    borderColor: '#262638',
    position: 'relative',
  },
  chipCardSelected: {
    borderColor: PINK,
    borderWidth: 2.3,
    shadowColor: PINK,
    shadowOpacity: 0.5,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
    elevation: 6,
  },
  chipCardEditing: {
    borderColor: '#38BDF8',
    borderStyle: 'dashed',
    borderWidth: 1.8,
  },
  chipMediaLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  chipImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: undefined,
    height: undefined,
  },
  chipLabelOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 5,
    paddingBottom: 7,
    paddingTop: 10,
    alignItems: 'center',
  },
  checkBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  editBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#0284C7',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  customDotBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: 'rgba(11,11,16,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
  },
  customPlusWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 14,
  },
  customPlusCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 59, 154, 0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.55)',
  },
  chipLabel: {
    color: '#F3F4F6',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.35,
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.9)',
    textShadowRadius: 5,
    textShadowOffset: { width: 0, height: 1 },
  },
  chipLabelLarge: {
    fontSize: 11,
    letterSpacing: 0.45,
  },
  chipLabelSelected: {
    color: '#FFFFFF',
  },
  customInputBox: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: CARD_BG,
    borderRadius: 12,
    borderWidth: 1.2,
    borderColor: PINK,
    paddingHorizontal: 12,
    height: 44,
  },
  customInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13.5,
  },
  swatchRow: {
    gap: 12,
    paddingVertical: 4,
    paddingRight: 10,
  },
  swatchItem: {
    alignItems: 'center',
    width: 52,
  },
  swatchRing: {
    width: 44,
    height: 44,
    borderRadius: 22,
    padding: 3,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchRingSelected: {
    borderColor: PINK,
    backgroundColor: PINK_SOFT,
  },
  swatchCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchLabel: {
    marginTop: 4,
    color: '#9CA3AF',
    fontSize: 10.5,
    fontWeight: '600',
  },
  swatchLabelSelected: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.74)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#13131E',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingBottom: 26,
    paddingTop: 10,
    borderTopWidth: 1,
    borderColor: '#2B2B40',
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#3B3B52',
    alignSelf: 'center',
    marginBottom: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  modalIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  modalSub: {
    color: '#9CA3AF',
    fontSize: 12,
  },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#1F1F2E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#1A1A29',
    borderRadius: 14,
    padding: 10,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,59,154,0.35)',
  },
  actionPreviewThumb: {
    width: 48,
    height: 64,
    borderRadius: 10,
    backgroundColor: '#0B0B10',
  },
  actionPreviewTitle: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  actionPreviewHint: {
    color: '#9CA3AF',
    fontSize: 11.5,
    marginTop: 2,
  },
  actionRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#1A1A28',
    borderRadius: 14,
    padding: 12,
    marginBottom: 9,
    borderWidth: 1,
    borderColor: '#28283E',
  },
  actionRowDanger: {
    borderColor: 'rgba(244,63,94,0.3)',
    backgroundColor: 'rgba(244,63,94,0.08)',
  },
  actionRowIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionRowTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  actionRowSub: {
    color: '#9CA3AF',
    fontSize: 11.5,
    marginTop: 1,
  },
  pillGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingBottom: 12,
  },
  detailPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#1C1C2B',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderWidth: 1.2,
    borderColor: '#2E2E44',
  },
  detailPillSelected: {
    borderColor: PINK,
    backgroundColor: PINK_SOFT,
  },
  detailPillEmoji: {
    fontSize: 14,
  },
  detailPillText: {
    color: '#E5E7EB',
    fontSize: 13,
    fontWeight: '600',
  },
  detailPillTextSelected: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  modalCustomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderColor: '#242436',
  },
  modalCustomInput: {
    flex: 1,
    height: 44,
    backgroundColor: '#1B1B2A',
    borderRadius: 12,
    paddingHorizontal: 12,
    color: '#FFFFFF',
    fontSize: 13.5,
    borderWidth: 1,
    borderColor: '#2E2E44',
  },
  modalApplyBtn: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalApplyText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
});
