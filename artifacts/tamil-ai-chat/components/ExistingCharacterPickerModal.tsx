import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Persona } from '../constants/personas';

const PINK = '#FF3B9A';

export type LoadedCharacterItem = {
  persona: Persona;
  displayName: string;
  mainAvatar?: string;
  normalAvatar?: string;
  presanaAvatar?: string;
  relationship?: string;
  occupation?: string;
  editData: Record<string, any>;
};

type Props = {
  visible: boolean;
  characters: LoadedCharacterItem[];
  selectedId: string | null;
  onClose: () => void;
  onSelect: (item: LoadedCharacterItem) => void;
};

export default function ExistingCharacterPickerModal({
  visible,
  characters,
  selectedId,
  onClose,
  onSelect,
}: Props) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return characters;
    return characters.filter(
      c =>
        c.displayName.toLowerCase().includes(q) ||
        (c.relationship || '').toLowerCase().includes(q) ||
        (c.occupation || '').toLowerCase().includes(q),
    );
  }, [characters, query]);

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={styles.iconWrap}>
              <Ionicons name="people" size={18} color={PINK} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Select Existing Character</Text>
              <Text style={styles.sub}>
                முகம் auto-load ஆகும் • Prompt Normal / Prasana / Reflection-ல் save ஆகும்
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color="#9CA3AF" />
            </TouchableOpacity>
          </View>

          <View style={styles.searchBox}>
            <Ionicons name="search" size={16} color="#6B7280" />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search character..."
              placeholderTextColor="#6B7280"
              style={styles.searchInput}
            />
            {!!query && (
              <TouchableOpacity onPress={() => setQuery('')}>
                <Ionicons name="close-circle" size={16} color="#6B7280" />
              </TouchableOpacity>
            )}
          </View>

          <FlatList
            data={filtered}
            keyExtractor={item => item.persona.id}
            style={{ maxHeight: 380 }}
            showsVerticalScrollIndicator={false}
            ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
            renderItem={({ item }) => {
              const selected = item.persona.id === selectedId;
              const thumb = item.mainAvatar || item.normalAvatar || item.presanaAvatar;
              return (
                <TouchableOpacity
                  activeOpacity={0.82}
                  onPress={() => {
                    onSelect(item);
                    onClose();
                  }}
                  style={[styles.row, selected && styles.rowSelected]}
                >
                  {thumb ? (
                    <Image source={{ uri: thumb }} style={styles.avatar} resizeMode="cover" />
                  ) : (
                    <View
                      style={[
                        styles.avatarFallback,
                        { backgroundColor: item.persona.avatarColor || '#9333EA' },
                      ]}
                    >
                      <Text style={styles.avatarLetter}>
                        {(item.displayName || 'A').charAt(0).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name} numberOfLines={1}>
                      {item.displayName}
                    </Text>
                    <Text style={styles.meta} numberOfLines={1}>
                      {[item.relationship, item.occupation].filter(Boolean).join(' • ') ||
                        'AI Character'}
                    </Text>
                  </View>
                  <View style={styles.badges}>
                    {!!item.mainAvatar && <Text style={styles.badge}>Main</Text>}
                    {!!item.normalAvatar && <Text style={styles.badge}>Norm</Text>}
                    {!!item.presanaAvatar && <Text style={styles.badgePras}>Pras</Text>}
                  </View>
                  {selected && (
                    <Ionicons name="checkmark-circle" size={20} color={PINK} />
                  )}
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <Text style={styles.empty}>No characters found</Text>
            }
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#13131E',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    borderTopWidth: 1,
    borderColor: '#2B2B40',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#3B3B52',
    alignSelf: 'center',
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: 'rgba(255,59,154,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '800',
  },
  sub: {
    color: '#9CA3AF',
    fontSize: 11,
    marginTop: 1,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#1F1F2E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#1B1B2A',
    borderWidth: 1,
    borderColor: '#2D2D44',
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13.5,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 9,
    borderRadius: 14,
    backgroundColor: '#191928',
    borderWidth: 1,
    borderColor: '#28283D',
  },
  rowSelected: {
    borderColor: PINK,
    backgroundColor: 'rgba(255,59,154,0.12)',
  },
  avatar: {
    width: 44,
    height: 54,
    borderRadius: 10,
    backgroundColor: '#0B0B10',
  },
  avatarFallback: {
    width: 44,
    height: 54,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '900',
  },
  name: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  meta: {
    color: '#9CA3AF',
    fontSize: 11.5,
    marginTop: 2,
  },
  badges: {
    flexDirection: 'row',
    gap: 4,
  },
  badge: {
    color: '#93C5FD',
    backgroundColor: 'rgba(59,130,246,0.16)',
    fontSize: 9.5,
    fontWeight: '800',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  badgePras: {
    color: '#D8B4FE',
    backgroundColor: 'rgba(168,85,247,0.2)',
    fontSize: 9.5,
    fontWeight: '800',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  empty: {
    color: '#6B7280',
    textAlign: 'center',
    paddingVertical: 24,
    fontSize: 13,
  },
});
