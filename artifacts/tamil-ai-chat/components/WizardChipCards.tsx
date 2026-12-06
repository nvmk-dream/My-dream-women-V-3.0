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
}: ImageChipGridProps) {
  const cardHeight = Math.round(cardWidth * (columns === 3 ? 1.18 : 1.24));
  const showCustomInput = selectedId === 'custom' && !!onCustomChange;

  return (
    <View>
      <View style={styles.gridWrap}>
        {options.map(opt => {
          const selected = opt.id === selectedId;
          const imgSrc =
            wizardStyle === 'anime' && opt.imageKey === 'realistic'
              ? WIZARD_IMAGES.anime
              : WIZARD_IMAGES[opt.imageKey];
          return (
            <TouchableOpacity
              key={opt.id}
              activeOpacity={0.82}
              onPress={() => onSelect(opt.id)}
              style={[
                styles.chipCard,
                { width: cardWidth, height: cardHeight },
                selected && styles.chipCardSelected,
              ]}
            >
              <Image source={imgSrc} style={styles.chipImage} resizeMode="cover" />
              <View style={[StyleSheet.absoluteFill, { backgroundColor: opt.tint }]} />
              {opt.isCustom && (
                <View style={styles.customPlusWrap}>
                  <View style={styles.customPlusCircle}>
                    <Ionicons name="add" size={20} color="#fff" />
                  </View>
                </View>
              )}
              <LinearGradient
                colors={['transparent', 'rgba(10,10,16,0.35)', 'rgba(8,8,14,0.92)']}
                locations={[0.35, 0.65, 1]}
                style={StyleSheet.absoluteFill}
              />
              {selected && (
                <View style={styles.checkBadge}>
                  <Ionicons name="checkmark" size={12} color="#fff" />
                </View>
              )}
              <Text
                style={[styles.chipLabel, selected && styles.chipLabelSelected]}
                numberOfLines={2}
              >
                {opt.label}
              </Text>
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
};

export function HorizontalImageChipRow({
  options,
  selectedId,
  onSelect,
  wizardStyle = 'realistic',
  chipWidth = 86,
}: HorizontalImageChipRowProps) {
  const chipHeight = Math.round(chipWidth * 1.18);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.hRowContent}
    >
      {options.map(opt => {
        const selected = opt.id === selectedId;
        const imgSrc =
          wizardStyle === 'anime' && opt.imageKey === 'realistic'
            ? WIZARD_IMAGES.anime
            : WIZARD_IMAGES[opt.imageKey];
        return (
          <TouchableOpacity
            key={opt.id}
            activeOpacity={0.82}
            onPress={() => onSelect(opt.id)}
            style={[
              styles.chipCard,
              { width: chipWidth, height: chipHeight },
              selected && styles.chipCardSelected,
            ]}
          >
            <Image source={imgSrc} style={styles.chipImage} resizeMode="cover" />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: opt.tint }]} />
            <LinearGradient
              colors={['transparent', 'rgba(8,8,14,0.92)']}
              locations={[0.45, 1]}
              style={StyleSheet.absoluteFill}
            />
            {selected && (
              <View style={styles.checkBadge}>
                <Ionicons name="checkmark" size={12} color="#fff" />
              </View>
            )}
            <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]} numberOfLines={1}>
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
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
    borderWidth: 1.4,
    borderColor: '#262638',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 4,
    paddingBottom: 7,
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
  chipImage: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  checkBadge: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 19,
    height: 19,
    borderRadius: 10,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  customPlusWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 14,
  },
  customPlusCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 59, 154, 0.78)',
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
    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowRadius: 4,
    textShadowOffset: { width: 0, height: 1 },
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
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#13131E',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingBottom: 24,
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
