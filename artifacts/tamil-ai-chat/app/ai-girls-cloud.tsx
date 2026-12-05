import React, { useState, useCallback, useEffect } from 'react';
import {
  View, Text, TouchableOpacity, FlatList,
  StyleSheet, Alert, ActivityIndicator, StatusBar,
  Image, Dimensions, ScrollView, Platform, TextInput, Modal, BackHandler, NativeModules,
  ImageBackground,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import * as DocumentPicker from 'expo-document-picker';
import { ALL_PERSONAS } from '../constants/personas';
import {
  listCloudinaryImages,
  trackCloudinaryUpload,
  uploadToCloudinary,
  uploadUriToCloudinary,
  deleteFromCloudinary,
  createCloudinaryFolder,
  getCloudinaryMeta,
  getPhotoStyles,
  type PhotoStyleRecord,
  setCloudinaryMeta,
  getCloudinaryUsage,
  type CloudinaryUsage,
} from '../services/api';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requestPhotoVideoPermissionsAsync } from '../services/media-permissions';
import { Ionicons } from '@expo/vector-icons';
import { projectTwoTheme as ct } from '../constants/project-two-theme';

const CUSTOM_CHARS_KEY = 'cloud_custom_chars';

const { width } = Dimensions.get('window');
const PHOTO_COL = 3;
const PHOTO_SIZE = (width - 4 * (PHOTO_COL + 1)) / PHOTO_COL;


const CLOUDINARY_CLOUD = 'dazmrxsyc';

interface CloudPhoto {
  /** Original Cloudinary asset URL. Keep this for full-screen view and saving. */
  url: string;
  /** Stable Cloudinary asset id used for keys and deletion. */
  public_id: string;
  originalUrl?: string;
  thumbnailUrl?: string;
}

function isUsableImageUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const url = value.trim();
  if (!/^https?:\/\//i.test(url)) return false;
  if (/placeholder|undefined|null|about:blank/i.test(url)) return false;
  return !/\/image\/upload\/(?:\?|$)/i.test(url);
}

function buildCloudinaryOriginalUrl(publicId: string): string {
  const encodedPublicId = publicId
    .split('/')
    .map(part => encodeURIComponent(part))
    .join('/');
  return `https://res.cloudinary.com/${CLOUDINARY_CLOUD}/image/upload/${encodedPublicId}`;
}

function getCloudinaryThumbnailUrl(originalUrl: string): string {
  const marker = '/image/upload/';
  if (!originalUrl.includes(marker)) return originalUrl;
  return originalUrl.replace(
    marker,
    `${marker}f_auto,q_auto,c_fill,w_320,h_320/`,
  );
}

function normalizeCloudPhoto(value: any): CloudPhoto | null {
  const publicId = typeof value?.public_id === 'string' ? value.public_id.trim() : '';
  if (!publicId || /placeholder|undefined|null/i.test(publicId)) return null;
  const candidateUrl =
    value?.originalUrl ??
    value?.url ??
    value?.secure_url ??
    value?.thumbnailUrl;
  const originalUrl = buildCloudinaryOriginalUrl(publicId);
  if (!isUsableImageUrl(originalUrl) && !isUsableImageUrl(candidateUrl)) return null;
  return {
    url: originalUrl,
    originalUrl,
    thumbnailUrl: getCloudinaryThumbnailUrl(originalUrl),
    public_id: publicId,
  };
}

function normalizeCloudPhotos(value: unknown): CloudPhoto[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value
    .map(normalizeCloudPhoto)
    .filter((photo): photo is CloudPhoto => {
      if (!photo || seen.has(photo.public_id)) return false;
      seen.add(photo.public_id);
      return true;
    });
}

type PickerAssetMetadata = {
  uri: string;
  assetId: string | null;
  fileName: string | null;
  fileSize: number | null;
  width: number;
  height: number;
  mediaType: string;
  type: string;
  duration: number | null;
  creationTime: number | null;
  modificationTime: number | null;
};

type PickerAssetWithMetadata = {
  uri: string;
  assetId?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  width: number;
  height: number;
  type: string;
  mimeType?: string | null;
  duration?: number | null;
  creationTime?: number | null;
  modificationTime?: number | null;
  exif?: Record<string, unknown>;
  cutMetadata?: PickerAssetMetadata;
};

type PickerAssetForDeletion = {
  pickerAsset: PickerAssetWithMetadata;
  folder: string;
  uploaded: { url: string; public_id: string };
};

type DeletionVerification = {
  deleted: boolean;
  detail: string;
};

type SafDocumentDeleteResult = {
  deleted: boolean;
  rows: number;
  detail: string;
  originalUri: string;
  uriAuthority: string;
  uriType: string;
  provider: string;
  deleteMethod: string;
  deleteResult: string;
  postDeleteVerification: string;
  supportsDelete?: boolean | null;
};

const SafDocument = NativeModules.SafDocument as {
  inspectUri?: (uri: string) => Promise<{
    originalUri: string;
    uriAuthority: string;
    uriType: string;
    provider: string;
    isDocumentProvider: boolean;
    supportsDelete?: boolean | null;
  }>;
  deleteDocument: (uri: string) => Promise<SafDocumentDeleteResult>;
} | undefined;

function uriAuthorityFallback(uri: string): string {
  if (!uri.startsWith('content://')) return 'none';
  const authority = uri.slice('content://'.length).split('/')[0];
  return authority || 'unknown';
}

function providerFallback(uri: string): string {
  const authority = uriAuthorityFallback(uri);
  if (authority === 'media') return 'MediaStore';
  if (authority === 'com.android.providers.media.documents') return 'MediaStore DocumentsProvider';
  if (
    authority === 'com.android.providers.downloads.documents' ||
    authority === 'com.android.providers.downloads'
  ) return 'Downloads/Documents provider';
  if (uri.startsWith('content://')) return 'DocumentsProvider or Other provider';
  return 'Other provider';
}

async function inspectOriginalUri(
  uri: string,
  metadata: PickerAssetMetadata,
): Promise<{
  originalUri: string;
  uriAuthority: string;
  uriType: string;
  provider: string;
  supportsDelete?: boolean | null;
}> {
  if (SafDocument?.inspectUri) {
    try {
      return await SafDocument.inspectUri(uri);
    } catch (error) {
      console.warn(`[CUT] URI audit failed | originalUri=${uri} | error=${String(error)}`);
    }
  }
  return {
    originalUri: uri,
    uriAuthority: uriAuthorityFallback(uri),
    uriType: metadata.mediaType || 'unknown',
    provider: providerFallback(uri),
    supportsDelete: null,
  };
}

async function deleteOriginalDocument(uri: string): Promise<SafDocumentDeleteResult> {
  if (!uri.startsWith('content://')) {
    return {
      deleted: false,
      rows: 0,
      detail: 'SAF deletion requires the original content:// URI',
      originalUri: uri,
      uriAuthority: uriAuthorityFallback(uri),
      uriType: 'non-content URI',
      provider: 'Other provider',
      deleteMethod: 'none',
      deleteResult: 'invalid URI',
      postDeleteVerification: 'not attempted',
    };
  }
  if (!SafDocument?.deleteDocument) {
    return {
      deleted: false,
      rows: 0,
      detail: 'SafDocument native module is unavailable in this APK',
      originalUri: uri,
      uriAuthority: uriAuthorityFallback(uri),
      uriType: 'unknown',
      provider: providerFallback(uri),
      deleteMethod: 'none',
      deleteResult: 'native module unavailable',
      postDeleteVerification: 'not attempted',
    };
  }
  return SafDocument.deleteDocument(uri);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseExifDate(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = value.match(/^(\d{4})[:/-](\d{2})[:/-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  const timestamp = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  );
  return Number.isFinite(timestamp) ? timestamp : null;
}

function getPickerMetadata(asset: PickerAssetWithMetadata): PickerAssetMetadata {
  const raw = asset as any;
  const exif = raw.exif ?? {};
  return {
    uri: asset.uri,
    assetId: asset.assetId ?? null,
    fileName: asset.fileName ?? null,
    fileSize: finiteNumber(raw.fileSize),
    width: asset.width,
    height: asset.height,
    mediaType: asset.type,
    type: asset.type,
    duration: finiteNumber(asset.duration),
    creationTime:
      finiteNumber(raw.creationTime) ??
      parseExifDate(exif.DateTimeOriginal) ??
      parseExifDate(exif.DateTimeDigitized) ??
      parseExifDate(exif.DateTime),
    modificationTime: finiteNumber(raw.modificationTime),
  };
}

async function verifyMediaLibraryDeletion(assetId: string): Promise<DeletionVerification> {
  try {
    const info = await MediaLibrary.getAssetInfoAsync(assetId);
    if (info) {
      return { deleted: false, detail: 'asset still returned by getAssetInfoAsync' };
    }
    return { deleted: true, detail: 'getAssetInfoAsync returned no asset' };
  } catch (error) {
    const detail = String(error);
    const notFound = /not found|no asset|does not exist|could not find|couldn't find/i.test(detail);
    return { deleted: notFound, detail: notFound ? `asset lookup not found: ${detail}` : detail };
  }
}

type Depth = 0 | 1 | 2;

const FOLDER_COLORS = ['#E91E63','#9C27B0','#3F51B5','#2196F3','#009688','#FF5722','#795548','#607D8B'];
const COMMON_CHAR_ID = 'common';
const COMMON_STYLE_ID = 'common';
const AVATARS_CHAR_ID = 'avatars';
const AVATARS_STYLE_ID = 'avatars';
const COMMON_FOLDER_ITEM = { id: COMMON_CHAR_ID, name: 'Common', color: '#7C3AED', letter: 'C' };
const AVATARS_FOLDER_ITEM = { id: AVATARS_CHAR_ID, name: 'Avatars', color: '#EC4899', letter: 'A' };
const isFlatFolder = (charId?: string | null) =>
  charId === COMMON_CHAR_ID || charId === AVATARS_CHAR_ID;
const getCloudFolder = (charId: string, styleId: string) =>
  charId === COMMON_CHAR_ID
    ? 'my-girls/common'
    : charId === AVATARS_CHAR_ID
      ? 'my-girls/avatars'
      : `my-girls/${charId}/${styleId}`;
const getCloudCacheKey = (charId: string, styleId: string) =>
  charId === COMMON_CHAR_ID
    ? 'cloud_photos_common'
    : charId === AVATARS_CHAR_ID
      ? 'cloud_photos_avatars'
      : `cloud_photos_${charId}_${styleId}`;

export default function AIGirlsCloudScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const ALREADY_PATCHED = true; const { charId } = useLocalSearchParams<{ charId?: string }>();

  const [depth, setDepth] = useState<Depth>(0);
  const [selectedChar, setSelectedChar] = useState<{ id: string; name: string; color: string; letter: string } | null>(null);
  const [selectedStyle, setSelectedStyle] = useState<{ id: string; label: string } | null>(null);

  // Auto-select character when charId param provided (chat shortcut)
  useEffect(() => {
    if (!charId) return;
    const persona = ALL_PERSONAS.find(p => p.id === charId);
    if (!persona) return;
    setSelectedChar({
      id: persona.id,
      name: persona.name,
      color: persona.avatarColor,
      letter: (persona as any).avatarLetter || persona.name.charAt(0),
    });
    setDepth(1);
  }, [charId]);

  // Photos state (depth 2)
  const [photos, setPhotos] = useState<CloudPhoto[]>([]);
  const [failedPhotoIds, setFailedPhotoIds] = useState<Set<string>>(new Set());
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [fullView, setFullView] = useState<CloudPhoto | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);

  // Custom folders
  const [customChars, setCustomChars] = useState<{ id: string; name: string; color: string; letter: string }[]>([]);
  const [masterStyles, setMasterStyles] = useState<PhotoStyleRecord[]>([]);

  // New Folder dialog
  const [folderDialog, setFolderDialog] = useState(false);
  const [folderName, setFolderName] = useState('');

  // Photo multi-select
  const [photoSelMode, setPhotoSelMode] = useState(false);
  const [photoSelIds, setPhotoSelIds] = useState<Set<string>>(new Set());
  const [savingBatch, setSavingBatch] = useState(false);
  const [batchSaveProgress, setBatchSaveProgress] = useState({ done: 0, total: 0 });
  const [batchDeleteConfirm, setBatchDeleteConfirm] = useState(false);

  // Custom delete confirm (Alert.alert blocked on Chrome web)
  const [deleteTarget, setDeleteTarget] = useState<CloudPhoto | null>(null);
  const [cloudUsage, setCloudUsage] = useState<CloudinaryUsage | null>(null);
  const [loadingUsage, setLoadingUsage] = useState(false);

  const refreshCloudUsage = useCallback(async (force: boolean = false) => {
    setLoadingUsage(true);
    try {
      const res = await getCloudinaryUsage(force);
      if (res?.data) setCloudUsage(res.data);
    } finally {
      setLoadingUsage(false);
    }
  }, []);

  useEffect(() => {
    refreshCloudUsage(false);
  }, [refreshCloudUsage]);
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<{ id: string; name: string; type: 'char' | 'style' } | null>(null);
  const [hiddenStyles, setHiddenStyles] = useState<Set<string>>(new Set()); // built-in styles hidden per char
  const [globalHiddenStyles, setGlobalHiddenStyles] = useState<Set<string>>(new Set());

  // Upload progress
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadTotal, setUploadTotal] = useState(0);

  // Load custom folders — AsyncStorage first (instant), then merge from Cloudinary (survives reinstall)
  // useFocusEffect: re-runs when navigating back from Settings (picks up newly added styles)
  useFocusEffect(useCallback(() => {
    const loadFolders = async () => {
      // Step 1: Load from AsyncStorage immediately (fast, works offline)
      const localCharsRaw = await AsyncStorage.getItem(CUSTOM_CHARS_KEY).catch(() => null);
      const localChars = localCharsRaw ? JSON.parse(localCharsRaw) : [];
      if (localChars.length) setCustomChars(localChars);

      // Step 2: Fetch from Cloudinary meta in background and merge (restores after reinstall)
      try {
        const cloudChars = await getCloudinaryMeta('custom_chars');
        if (Array.isArray(cloudChars) && cloudChars.length > 0) {
          // Merge: add cloud-only entries that are missing locally
          const merged = [...localChars];
          for (const cc of cloudChars) {
            if (!merged.some((c: any) => c.id === cc.id)) merged.push(cc);
          }
          setCustomChars(merged);
          await AsyncStorage.setItem(CUSTOM_CHARS_KEY, JSON.stringify(merged)).catch(() => {});
        }
        // Settings → Photo Styles is the only master source. A successful
        // empty master list must clear stale local/legacy style metadata too.
        setMasterStyles(await getPhotoStyles());
      } catch { setMasterStyles(await getPhotoStyles()); }
    };
    loadFolders();
  }, []));

  // Base personas
  const basePersonas = ALL_PERSONAS.filter(p => p.gender === 'female').map(p => ({
    id: p.id,
    name: p.name,
    color: p.avatarColor,
    letter: p.avatarLetter || p.name.charAt(0),
  }));

  const personas = [...basePersonas, ...customChars];
  const personaIdsKey = JSON.stringify(personas.map(persona => persona.id));
  const [profilePhotoUris, setProfilePhotoUris] = useState<Record<string, string>>({});
  const [stylePreviewUris, setStylePreviewUris] = useState<Record<string, string>>({});
  const [refreshToken, setRefreshToken] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true;
    const ids: string[] = JSON.parse(personaIdsKey);
    const refreshProfilePhotos = async () => {
      const entries: Array<[string, string | null]> = await Promise.all(ids.map(async (id): Promise<[string, string | null]> => {
        try {
          const raw = await AsyncStorage.getItem(`persona_edit_${id}`);
          const uri = raw ? JSON.parse(raw)?.avatarPhotoUri : null;
          return [id, typeof uri === 'string' && uri ? uri : null];
        } catch {
          return [id, null];
        }
      }));
      const next: Record<string, string> = {};
      entries.forEach(([id, uri]) => { if (uri) next[id] = uri; });
      if (active) setProfilePhotoUris(next);
    };
    void refreshProfilePhotos();
    return () => { active = false; };
  }, [personaIdsKey, refreshToken]));
  const photoStyles = masterStyles
    .filter(s => !hiddenStyles.has(s.id))
    .map(s => ({ ...s, id: s.folderName, label: s.name }));
  const photoStylesKey = photoStyles.map(style => style.id).join('|');

  useEffect(() => {
    if (depth !== 1 || !selectedChar) return;
    let active = true;

    const loadStylePreviews = async () => {
      const entries = await Promise.all(photoStyles.map(async style => {
        const cacheKey = `cloud_photos_${selectedChar.id}_${style.id}`;
        try {
          const cachedRaw = await AsyncStorage.getItem(cacheKey);
          const cached = normalizeCloudPhotos(cachedRaw ? JSON.parse(cachedRaw) : []);
          if (cached.length > 0) {
            return [style.id, cached[0].thumbnailUrl || cached[0].url] as const;
          }
        } catch {}

        try {
          const remote = normalizeCloudPhotos(
            await listCloudinaryImages(`my-girls/${selectedChar.id}/${style.id}`),
          );
          if (remote.length > 0) {
            AsyncStorage.setItem(cacheKey, JSON.stringify(remote)).catch(() => {});
            return [style.id, remote[0].thumbnailUrl || remote[0].url] as const;
          }
        } catch {}
        return [style.id, null] as const;
      }));

      if (active) {
        setStylePreviewUris(Object.fromEntries(
          entries.filter((entry): entry is readonly [string, string] => Boolean(entry[1])),
        ));
      }
    };

    void loadStylePreviews();
    return () => { active = false; };
  }, [depth, selectedChar?.id, photoStylesKey, refreshToken]);

  const handleNewFolder = () => {
    setFolderName('');
    setFolderDialog(true);
  };

  // ── Upload via System Picker (Cut / Copy) ────────────────────────────────

  const doUpload = async (
    pickedAssets: PickerAssetWithMetadata[],
    charId: string,
    styleId: string,
    styleLabel: string,
    action: 'cut' | 'copy',
  ) => {
    const total = pickedAssets.length;
    setUploading(true);
    setUploadProgress(0);
    setUploadTotal(total);

    const newPhotos: CloudPhoto[] = [];
    const failures: { name: string; reason: string }[] = [];
    const uploadedAssets: PickerAssetForDeletion[] = [];
    let done = 0;

    for (let i = 0; i < pickedAssets.length; i++) {
      const asset = pickedAssets[i];
      const fname = asset.fileName || `file_${i + 1}`;
      const pickerMetadata = asset.cutMetadata ?? getPickerMetadata(asset);
      const uriAudit = await inspectOriginalUri(pickerMetadata.uri, pickerMetadata);
      console.log('[CUT] picker-asset', JSON.stringify(pickerMetadata));
      console.log(`[CUT] originalUri: ${uriAudit.originalUri}`);
      console.log(`[CUT] uriAuthority: ${uriAudit.uriAuthority}`);
      console.log(`[CUT] uriType: ${uriAudit.uriType}`);
      console.log(`[CUT] assetId: ${pickerMetadata.assetId ?? 'none'}`);
      console.log(`[CUT] provider: ${uriAudit.provider}`);
      try {
        const folder = getCloudFolder(charId, styleId);
        const mime = asset.mimeType || (asset.type === 'video' ? 'video/mp4' : 'image/jpeg');
        const uploaded = await uploadUriToCloudinary(asset.uri, mime, folder);
        const normalizedPhoto = normalizeCloudPhoto(uploaded);
        if (!normalizedPhoto) {
          throw new Error('Cloudinary returned an invalid image URL');
        }
        newPhotos.push(normalizedPhoto);
        // Track server-side so photos survive app reinstall
        trackCloudinaryUpload(folder, uploaded.public_id, uploaded.url).catch(() => {});
        uploadedAssets.push({ pickerAsset: asset, folder, uploaded });
        console.log(`[CUT] uploadSuccess: true | originalUri=${pickerMetadata.uri}`);
        console.log(
          `[CUT] Cloudinary upload success | original URI: ${pickerMetadata.uri} | ` +
          `assetId=${pickerMetadata.assetId ?? 'none'} | mediaType=${pickerMetadata.mediaType} | ` +
          `public_id=${uploaded.public_id} | url=${uploaded.url}`,
        );
        done++;
      } catch (e: any) {
        const reason = (e?.message || String(e) || 'unknown').slice(0, 120);
        failures.push({ name: fname, reason });
        console.log(`[CUT] uploadSuccess: false | originalUri=${pickerMetadata.uri} | reason=${reason}`);
        console.warn(`Upload failed (${fname}):`, reason);
      }
      setUploadProgress(i + 1);
    }

    // Save to cache + update UI
    if (newPhotos.length) {
      const key = getCloudCacheKey(charId, styleId);
      const cached = await AsyncStorage.getItem(key);
      const existing = normalizeCloudPhotos(cached ? JSON.parse(cached) : []);
      const merged = normalizeCloudPhotos([...newPhotos, ...existing]);
      await AsyncStorage.setItem(key, JSON.stringify(merged));
      if (selectedChar?.id === charId && selectedStyle?.id === styleId) {
        setPhotos(merged);
      }
    }

    // CUT: delete only originals whose Cloudinary upload succeeded.
    // Delete originals through MediaLibrary asset IDs or Android SAF document URIs; never delete the cache copy.
    let cutDeletedCount = 0;
    const cutDeleteFailures: string[] = [];
    if (action === 'cut' && uploadedAssets.length > 0) {
      for (const { pickerAsset } of uploadedAssets) {
        const metadata = pickerAsset.cutMetadata ?? getPickerMetadata(pickerAsset);
        const logAssetId = metadata.assetId ?? 'none';
        const uriAudit = await inspectOriginalUri(metadata.uri, metadata);
        console.log('[CUT] picker-asset', JSON.stringify(metadata));
        console.log(`[CUT] originalUri: ${uriAudit.originalUri}`);
        console.log(`[CUT] uriAuthority: ${uriAudit.uriAuthority}`);
        console.log(`[CUT] uriType: ${uriAudit.uriType}`);
        console.log(`[CUT] assetId: ${logAssetId}`);
        console.log(`[CUT] provider: ${uriAudit.provider}`);
        console.log('[CUT] uploadSuccess: true');

        let resolvedAssetId: string | null = pickerAsset.assetId ?? null;
        const originalUri = metadata.uri;
        try {
          // PATH B: DocumentsUI returns the original content:// URI without a MediaLibrary assetId.
          // Never scan by filename or guess a MediaLibrary ID for this path.
          if (!resolvedAssetId && originalUri.startsWith('content://')) {
            console.log(
              `[CUT] delete start | provider=${uriAudit.provider} | ` +
              `authority=${uriAudit.uriAuthority} | type=${uriAudit.uriType}`,
            );
            const safResult = await deleteOriginalDocument(originalUri);
            console.log(
              `[CUT] deleteMethod: ${safResult.deleteMethod} | ` +
              `provider=${safResult.provider} | authority=${safResult.uriAuthority}`,
            );
            console.log(
              `[CUT] deleteResult: ${safResult.deleteResult} | rows=${safResult.rows} | ` +
              `deleted=${safResult.deleted} | detail=${safResult.detail}`,
            );
            console.log(
              `[CUT] postDeleteVerification: ${safResult.postDeleteVerification} | ` +
              `deleted=${safResult.deleted} | originalUri=${originalUri}`,
            );
            if (safResult.deleted) {
              cutDeletedCount += 1;
            } else {
              const msg = `${metadata.fileName || originalUri}: original document delete not confirmed (${safResult.detail})`;
              cutDeleteFailures.push(msg);
              console.warn(`[CUT] delete failure reason: ${msg}`);
            }
            continue;
          }

          // PATH A: a genuine MediaLibrary assetId can use the existing MediaLibrary path.
          console.log(
            `[CUT] resolved-asset | assetId=${resolvedAssetId ?? 'none'} | ` +
            `uri=${originalUri} | mediaType=${metadata.mediaType}`,
          );

          if (!resolvedAssetId) {
            const msg = `${metadata.fileName || originalUri}: valid MediaLibrary assetId not available`;
            console.log('[CUT] deleteMethod: none');
            console.log(`[CUT] deleteResult: ${msg}`);
            console.log('[CUT] postDeleteVerification: not attempted');
            cutDeleteFailures.push(msg);
            console.warn(`[CUT] asset-resolution-failed | ${msg}`);
            continue;
          }

          console.log('[CUT] deleteMethod: MediaLibrary.deleteAssetsAsync');
          console.log(
            `[CUT] MediaLibrary delete-start | assetId=${resolvedAssetId} | ` +
            `fileName=${metadata.fileName ?? 'none'} | mediaType=${metadata.mediaType}`,
          );
          const deleteResult = await MediaLibrary.deleteAssetsAsync([resolvedAssetId]);
          console.log(
            `[CUT] deleteResult: MediaLibrary.deleteAssetsAsync | assetId=${resolvedAssetId} | ` +
            `result=${JSON.stringify(deleteResult)}`,
          );

          const verification = await verifyMediaLibraryDeletion(resolvedAssetId);
          console.log(
            `[CUT] postDeleteVerification: MediaLibrary | assetId=${resolvedAssetId} | ` +
            `deleted=${verification.deleted} | detail=${verification.detail}`,
          );

          if (verification.deleted) {
            cutDeletedCount += 1;
          } else {
            const msg = `${metadata.fileName || originalUri}: deletion not confirmed (${verification.detail})`;
            cutDeleteFailures.push(msg);
            console.warn(`[CUT] delete failure reason: ${msg}`);
          }
        } catch (error) {
          const msg = `${metadata.fileName || originalUri}: ${String(error).slice(0, 200)}`;
          cutDeleteFailures.push(msg);
          console.log('[CUT] deleteMethod: exception before verified deletion');
          console.log(`[CUT] deleteResult: ${msg}`);
          console.log('[CUT] postDeleteVerification: not verified');
          console.warn(
            `[CUT] delete failure reason: assetId=${resolvedAssetId ?? 'none'} | ` +
            `originalUri=${originalUri} | provider=${uriAudit.provider} | ` +
            `mediaType=${metadata.mediaType} | error=${String(error)}`,
          );
        }
      }
    }

    setUploading(false);
    setUploadProgress(0);
    setUploadTotal(0);

    const reasonsText = failures.length
      ? '\n\nFail reasons:\n' + failures.slice(0, 3).map(f => `• ${f.name}: ${f.reason}`).join('\n')
      : '';
    if (done === 0) {
      Alert.alert('Upload பிழை', `0/${total} upload ஆச்சு.` + reasonsText);
    } else if (action !== 'cut') {
      Alert.alert(
        failures.length ? 'Partial Upload' : 'Upload ஆச்சு!',
        `${done}/${total} photos "${styleLabel}" cloud folder-ல் save ஆச்சு.` +
          (failures.length ? `\n${failures.length} fail ஆச்சு.` : '') + reasonsText,
      );
    } else if (cutDeletedCount === total && done === total) {
      // CUT success only when every selected file uploaded and its original deletion was verified.
      Alert.alert(
        'Upload ஆச்சு, Delete ஆச்சு!',
        `${done}/${total} photos cloud-ல் save ஆச்சு, phone-ல் delete ஆச்சு.` +
          (failures.length ? `\n${failures.length} fail ஆச்சு.` : '') + reasonsText,
      );
    } else if (cutDeletedCount > 0) {
      // Partial CUT — never present the full success message for an incomplete batch.
      Alert.alert(
        'Partial Cut',
        `${done}/${total} files cloud-ல் save ஆச்சு; ${cutDeletedCount}/${total} original files மட்டும் delete verify ஆச்சு.` +
          `\n\n${cutDeleteFailures.slice(0, 3).join('\n') || 'சில files upload அல்லது delete ஆகவில்லை.'}` +
          (failures.length ? `\n${failures.length} upload fail ஆச்சு.` : '') + reasonsText,
      );
    } else {
      // CUT — upload succeeded but no original deletion was verified.
      Alert.alert(
        'Upload ஆச்சு, Delete ஆகல',
        `${done}/${total} files cloud-ல் save ஆச்சு.\n\nOriginal media retain ஆச்சு; document delete confirm ஆகவில்லை:\n${cutDeleteFailures.slice(0, 3).join('\n') || 'Unknown error'}\n\nDocument provider delete permission அல்லது source file access-ஐ check பண்ணி மீண்டும் முயற்சி செய்யுங்கள்.` +
          (failures.length ? `\n${failures.length} upload fail ஆச்சு.` : '') + reasonsText,
      );
    }
  };

  const openImagePicker = async (charId: string, charName: string, styleId: string, styleLabel: string) => {
    if (Platform.OS === 'web') { Alert.alert('Web', 'Upload mobile-ல் மட்டும் வேலை செய்யும்'); return; }

    let result: DocumentPicker.DocumentPickerResult;
    try {
      // Android DocumentsUI: Recent → Phone → Folder → selected image/video.
      // Preserve the original SAF content:// URI for Cut deletion; uploadAsync reads it directly.
      // Do not use the cache copy as the deletion target.
      result = await DocumentPicker.getDocumentAsync({
        type: ['image/*', 'video/*'],
        multiple: true,
        copyToCacheDirectory: false,
      });
    } catch (e: any) {
      Alert.alert('பிழை', 'File picker திறக்கல: ' + (e?.message ?? 'unknown'));
      return;
    }

    if (result.canceled || result.assets.length === 0) return;

    const count = result.assets.length;
    const picked: PickerAssetWithMetadata[] = await Promise.all(
      result.assets.map(async asset => {
        let fileSize = finiteNumber(asset.size);
        if (fileSize == null) {
          try {
            const fileInfo = await FileSystem.getInfoAsync(asset.uri);
            fileSize = finiteNumber((fileInfo as any)?.size);
          } catch {
            fileSize = null;
          }
        }
        const isVideo = asset.mimeType?.startsWith('video/') === true
          || /\.(mp4|mov|m4v|avi|mkv|webm)$/i.test(asset.name ?? '');
        const enriched: PickerAssetWithMetadata = {
          uri: asset.uri,
          assetId: null,
          fileName: asset.name ?? null,
          fileSize,
          width: 0,
          height: 0,
          type: isVideo ? 'video' : 'image',
          mimeType: asset.mimeType ?? (isVideo ? 'video/mp4' : 'image/jpeg'),
          duration: null,
          creationTime: null,
          modificationTime: null,
        };
        enriched.cutMetadata = getPickerMetadata(enriched);
        console.log('[CUT] picker-asset', JSON.stringify(enriched.cutMetadata));
        return enriched;
      }),
    );

    console.log(
      '[CUT] picker result',
      JSON.stringify({
        canceled: result.canceled,
        assets: picked.map(asset => asset.cutMetadata ?? getPickerMetadata(asset)),
      }),
    );

    Alert.alert(
      `${count} file${count > 1 ? 's' : ''} select ஆச்சு`,
      'Cloud-ல் எப்படி save பண்ணணும்?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Copy  (Phone-ல் இருக்கும்)',
          onPress: () => doUpload(picked, charId, styleId, styleLabel, 'copy'),
        },
        {
          text: 'Cut  (Phone-ல் delete ஆகும்)',
          style: 'destructive' as const,
          onPress: () => doUpload(picked, charId, styleId, styleLabel, 'cut'),
        },
      ],
    );
  };

  const handleUpload = () => {
    if (!selectedChar || !selectedStyle) return;
    openImagePicker(selectedChar.id, selectedChar.name, selectedStyle.id, selectedStyle.label);
  };

  const handleQuickUpload = (char: typeof personas[0], style: typeof photoStyles[0]) => {
    openImagePicker(char.id, char.name, style.id, style.label);
  };

  const togglePhotoSel = (id: string) => {
    setPhotoSelIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const exitPhotoSel = () => { setPhotoSelMode(false); setPhotoSelIds(new Set()); };

  const toggleSelectAllPhotos = () => {
    if (photos.length === 0) return;
    if (photoSelIds.size >= photos.length) {
      setPhotoSelIds(new Set());
    } else {
      setPhotoSelIds(new Set(photos.map(p => p.public_id)));
    }
  };

  const saveSelectedPhotos = async () => {
    if (savingBatch || photoSelIds.size === 0) return;
    const targets = photos.filter(p => photoSelIds.has(p.public_id));
    if (targets.length === 0) return;

    const permission = await requestPhotoVideoPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission இல்லை', 'Settings → My Girls → Permissions → Files & Media → Allow all');
      return;
    }

    setSavingBatch(true);
    setBatchSaveProgress({ done: 0, total: targets.length });
    let saved = 0;
    let failed = 0;
    try {
      for (let i = 0; i < targets.length; i++) {
        const photo = targets[i];
        try {
          const originalUrl = photo.originalUrl || photo.url;
          const urlClean = originalUrl.split('?')[0];
          const ext = urlClean.match(/\.(webp|png|jpg|jpeg|gif)$/i)?.[1] ?? 'jpg';
          const fileUri = FileSystem.cacheDirectory + `save_${Date.now()}_${i}.${ext}`;
          const { uri } = await FileSystem.downloadAsync(originalUrl, fileUri);
          await MediaLibrary.saveToLibraryAsync(uri);
          FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
          saved++;
        } catch {
          failed++;
        }
        setBatchSaveProgress({ done: i + 1, total: targets.length });
      }
      exitPhotoSel();
      if (saved > 0 && failed === 0) {
        Alert.alert('Saved!', `${saved} photos Gallery-ல் save ஆச்சு!`);
      } else if (saved > 0) {
        Alert.alert('Partial Save', `${saved}/${targets.length} photos Gallery-ல் save ஆச்சு. ${failed} fail ஆச்சு.`);
      } else {
        Alert.alert('Error', 'Selected photos save பண்ண முடியல.');
      }
    } finally {
      setSavingBatch(false);
      setBatchSaveProgress({ done: 0, total: 0 });
    }
  };

  const deleteSelectedPhotos = async () => {
    const ids = [...photoSelIds];
    setBatchDeleteConfirm(false);
    exitPhotoSel();
    for (const id of ids) { try { await deleteFromCloudinary(id); } catch {} }
    setPhotos(prev => {
      const idSet = new Set(ids);
      const updated = prev.filter(p => !idSet.has(p.public_id));
      if (selectedChar && selectedStyle) {
        const key = getCloudCacheKey(selectedChar.id, selectedStyle.id);
        AsyncStorage.setItem(key, JSON.stringify(updated)).catch(() => {});
      }
      return updated;
    });
  };

  const confirmNewFolder = async () => {
    const name = folderName.trim();
    if (!name) { Alert.alert('பிழை', 'Folder பெயர் உள்ளிடுங்க'); return; }
    setFolderDialog(false);

    if (depth === 0) {
      // Add custom character folder
      const id = name.toLowerCase().replace(/\s+/g, '_') + '_' + Date.now();
      const color = FOLDER_COLORS[Math.floor(Math.random() * FOLDER_COLORS.length)];
      const newChar = { id, name, color, letter: name.charAt(0).toUpperCase() };
      const updated = [...customChars, newChar];
      setCustomChars(updated);
      await AsyncStorage.setItem(CUSTOM_CHARS_KEY, JSON.stringify(updated));
      setCloudinaryMeta('custom_chars', updated).catch(() => {}); // sync to cloud
    } else if (depth === 1) {
      Alert.alert('Settings-ல் மட்டும் மாற்றலாம்', 'Photo Styles → Settings screen-ல் Add/Delete பண்ணுங்க.');
      return;
    }
    Alert.alert('Folder உருவாக்கப்பட்டது!', `"${name}" folder add ஆச்சு.`);
  };

  const loadPhotos = useCallback(async (charId: string, styleId: string) => {
    setLoadingPhotos(true);
    setPhotos([]);
    setFailedPhotoIds(new Set());
    try {
      // 1. Load from AsyncStorage first (instant, works offline)
      const key = getCloudCacheKey(charId, styleId);
      const cached = await AsyncStorage.getItem(key);
      const local = normalizeCloudPhotos(cached ? JSON.parse(cached) : []);
      if (local.length > 0) setPhotos(local);
      await AsyncStorage.setItem(key, JSON.stringify(local));

      // 2. Fetch live Cloudinary list and sync cache
      try {
        const folder = getCloudFolder(charId, styleId);
        const cloud = normalizeCloudPhotos(await listCloudinaryImages(folder));
        if (cloud.length > 0) {
          setPhotos(cloud);
          await AsyncStorage.setItem(key, JSON.stringify(cloud));
        }
        // If cloud returns empty, keep showing local cache
      } catch {
        // Cloudinary list failed — local cache is still shown
      }
    } catch {
      // ignore
    } finally {
      setLoadingPhotos(false);
    }
  }, []);

  const depthRef = React.useRef(depth);
  useEffect(() => { depthRef.current = depth; }, [depth]);
  const selectedCharRef = React.useRef(selectedChar);
  useEffect(() => { selectedCharRef.current = selectedChar; }, [selectedChar]);

  const goBack = useCallback(() => {
    if (depthRef.current === 2) {
      exitPhotoSel();
      setPhotos([]);
      setSelectedStyle(null);
      if (isFlatFolder(selectedCharRef.current?.id)) {
        setDepth(0);
        setSelectedChar(null);
        setStylePreviewUris({});
      } else {
        setDepth(1);
      }
      return true;
    }
    if (depthRef.current === 1) {
      setDepth(0);
      setSelectedChar(null);
      setSelectedStyle(null);
      setStylePreviewUris({});
      return true;
    }
    router.back(); return false;
  }, [router]);

  // Native: intercept hardware back button
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS === 'web') return;
      const sub = BackHandler.addEventListener('hardwareBackPress', goBack);
      return () => sub.remove();
    }, [goBack])
  );

  // Web: intercept browser back button via History API
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    // Push an initial history state so the first back press triggers popstate
    window.history.pushState({ cloudDepth: 0 }, '');

    const onPopState = () => {
      const d = depthRef.current;
      if (d > 0) {
        // Stay on this screen, go back one depth level
        goBack();
        // Re-push a state so the next back press is also intercepted
        window.history.pushState({ cloudDepth: d - 1 }, '');
      }
      // d === 0 → let browser navigate naturally to previous page
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []); // run once on mount

  const selectChar = (char: typeof personas[0]) => {
    if (char.id === COMMON_CHAR_ID || char.id === AVATARS_CHAR_ID) {
      const isAv = char.id === AVATARS_CHAR_ID;
      setSelectedChar(char);
      setSelectedStyle({ id: isAv ? AVATARS_STYLE_ID : COMMON_STYLE_ID, label: isAv ? 'Avatars' : 'Common' });
      setStylePreviewUris({});
      setDepth(2);
      loadPhotos(char.id, isAv ? AVATARS_STYLE_ID : COMMON_STYLE_ID);
      return;
    }
    setSelectedChar(char);
    setSelectedStyle(null);
    setStylePreviewUris({});
    setDepth(1);
    AsyncStorage.getItem(`hidden_styles_${char.id}`).then(raw => {
      setHiddenStyles(new Set(raw ? JSON.parse(raw) : []));
    }).catch(() => {});
  };

  const selectStyle = (style: typeof photoStyles[0]) => {
    setSelectedStyle(style);
    setDepth(2);
    if (selectedChar) {
      createCloudinaryFolder(`my-girls/${selectedChar.id}/${style.id}`).catch(() => {});
      loadPhotos(selectedChar.id, style.id);
    }
  };

  const doDeletePhoto = async (photo: CloudPhoto) => {
    try { await deleteFromCloudinary(photo.public_id); } catch {}
    setPhotos(prev => {
      const updated = prev.filter(p => p.public_id !== photo.public_id);
      if (selectedChar && selectedStyle) {
        const key = getCloudCacheKey(selectedChar.id, selectedStyle.id);
        AsyncStorage.setItem(key, JSON.stringify(updated)).catch(() => {});
      }
      return updated;
    });
    setFullView(null);
    setDeleteTarget(null);
  };

  const handleDeletePhoto = (photo: CloudPhoto) => {
    setDeleteTarget(photo);
  };

  const handleSaveToGallery = async (photo: CloudPhoto) => {
    if (savingPhoto) return;
    setSavingPhoto(true);
    try {
      const originalUrl = photo.originalUrl || photo.url;
      const permission = await requestPhotoVideoPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission இல்லை', 'Settings → My Girls → Permissions → Files & Media → Allow all');
        setSavingPhoto(false);
        return;
      }
      // Extract extension from URL to avoid mime-type mismatch
      const urlClean = originalUrl.split('?')[0];
      const ext = urlClean.match(/.(webp|png|jpg|jpeg|gif)$/i)?.[1] ?? 'jpg';
      const fileUri = FileSystem.cacheDirectory + 'save_' + Date.now() + '.' + ext;
      const { uri } = await FileSystem.downloadAsync(originalUrl, fileUri);
      await MediaLibrary.saveToLibraryAsync(uri);
      FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
      Alert.alert('Saved!', 'Photo Gallery-ல் save ஆச்சு!');
    } catch (e: any) {
      Alert.alert('Error', 'Save பண்ண முடியல: ' + (e?.message || 'Unknown error'));
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleDeleteFolder = (id: string, name: string, type: 'char' | 'style') => {
    if (type === 'style') {
      Alert.alert('Settings-ல் மட்டும் மாற்றலாம்', 'Photo Styles → Settings screen-ல் Delete/Restore பண்ணுங்க.');
      return;
    }
    const isBuiltIn = type === 'char'
      ? basePersonas.some(p => p.id === id)
      : false;
    if (isBuiltIn && type === 'char') return; // only block built-in character folders
    setDeleteFolderTarget({ id, name, type });
  };

  const doDeleteFolder = async () => {
    if (!deleteFolderTarget) return;
    const { id, name, type } = deleteFolderTarget;
    // Snapshot selectedChar NOW — before any setState calls that trigger re-renders
    // and could produce stale closure values in async code below.
    const charSnapshot = selectedChar;
    setDeleteFolderTarget(null);

    if (type === 'char') {
      const updated = customChars.filter(c => c.id !== id);
      setCustomChars(updated);
      await AsyncStorage.setItem(CUSTOM_CHARS_KEY, JSON.stringify(updated));
      setCloudinaryMeta('custom_chars', updated).catch(() => {});
      try {
        const allStyles = masterStyles.map(style => ({ ...style, id: style.folderName }));
        for (const style of allStyles) {
          const imgs = await listCloudinaryImages(`my-girls/${id}/${style.id}`).catch(() => []);
          for (const img of imgs) { deleteFromCloudinary(img.public_id).catch(() => {}); }
        }
      } catch {}
    }

    // Clear local photo cache for the deleted folder
    const cacheKey = type === 'style' && charSnapshot
      ? `cloud_photos_${charSnapshot.id}_${id}`
      : null;
    if (cacheKey) AsyncStorage.removeItem(cacheKey).catch(() => {});
  };

  // Breadcrumb
  const renderBreadcrumb = () => (
    <View style={s.breadcrumb}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.breadcrumbTrail}>
        <TouchableOpacity
          accessibilityRole="link"
          accessibilityLabel="Home"
          onPress={() => router.replace('/home' as any)}
        >
          <Text style={s.breadcrumbHome}>Home</Text>
        </TouchableOpacity>
        <Text style={s.breadcrumbSep}> › </Text>
        <TouchableOpacity
          accessibilityRole={depth > 0 ? 'link' : undefined}
          accessibilityLabel="My AI Girls"
          disabled={depth === 0}
          onPress={() => {
            setDepth(0);
            setSelectedChar(null);
            setSelectedStyle(null);
            setPhotos([]);
            setStylePreviewUris({});
          }}
        >
          <Text style={[s.breadcrumbCur, depth > 0 && s.breadcrumbLink]}>My AI Girls</Text>
        </TouchableOpacity>
        {selectedChar && (
          <>
            <Text style={s.breadcrumbSep}> › </Text>
            <TouchableOpacity
              accessibilityRole={depth === 2 && !isFlatFolder(selectedChar.id) ? 'link' : undefined}
              accessibilityLabel={selectedChar.name}
              disabled={depth !== 2 || selectedChar.id === COMMON_CHAR_ID}
              onPress={() => {
                setDepth(1);
                setSelectedStyle(null);
                setPhotos([]);
              }}
            >
              <Text style={[s.breadcrumbCur, depth === 2 && !isFlatFolder(selectedChar.id) && s.breadcrumbLink]}>{selectedChar.name}</Text>
            </TouchableOpacity>
          </>
        )}
        {selectedStyle && !isFlatFolder(selectedChar?.id) && (
          <>
            <Text style={s.breadcrumbSep}> › </Text>
            <Text style={s.breadcrumbCur}>{selectedStyle.label}</Text>
          </>
        )}
      </ScrollView>
    </View>
  );

  // Top action buttons (Upload + New Folder)
  const renderActionBar = () => (
    <View style={s.actionBar}>
      {depth === 2 ? (
        <TouchableOpacity style={s.uploadBtn} onPress={handleUpload} disabled={uploading}>
          {uploading
            ? <ActivityIndicator color={ct.text} size="small" />
            : <View style={s.buttonContent}><Ionicons name="cloud-upload-outline" size={18} color="#FFFFFF" /><Text style={s.uploadBtnTxt}>Upload</Text></View>
          }
        </TouchableOpacity>
      ) : (
        <View style={[s.uploadBtn, s.disabledButton]}>
          <View style={s.buttonContent}><Ionicons name="cloud-upload-outline" size={18} color="#64748B" /><Text style={[s.uploadBtnTxt, { color: "#64748B" }]}>Upload</Text></View>
        </View>
      )}
      {depth !== 2 ? (
        <TouchableOpacity style={s.newFolderBtn} onPress={handleNewFolder}>
          <View style={s.buttonContent}><Ionicons name="folder-open-outline" size={18} color="#6D28D9" /><Text style={s.newFolderTxt}>New Folder</Text></View>
        </TouchableOpacity>
      ) : photos.length > 0 ? (
        <TouchableOpacity
          style={s.newFolderBtn}
          onPress={() => photoSelMode ? exitPhotoSel() : setPhotoSelMode(true)}
          disabled={uploading || savingBatch}
        >
          <View style={s.buttonContent}>
            <Ionicons name={photoSelMode ? "close-circle-outline" : "checkmark-done-outline"} size={18} color="#6D28D9" />
            <Text style={s.newFolderTxt}>{photoSelMode ? 'Cancel Select' : 'Select'}</Text>
          </View>
        </TouchableOpacity>
      ) : (
        <View style={[s.newFolderBtn, s.disabledButton]}>
          <View style={s.buttonContent}><Ionicons name="folder-open-outline" size={18} color="#64748B" /><Text style={[s.newFolderTxt, { color: "#64748B" }]}>New Folder</Text></View>
        </View>
      )}
    </View>
  );

  // DEPTH 0: Character list
  const renderCharList = () => (
    <>
      {renderBreadcrumb()}
      {renderActionBar()}
      <TouchableOpacity
        style={s.usagePill}
        activeOpacity={0.8}
        onPress={() => refreshCloudUsage(true)}
        accessibilityLabel="Cloudinary Storage Usage"
      >
        <View style={s.usagePillTop}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
            <Ionicons name="cloud-done-outline" size={15} color="#0284C7" />
            <Text style={s.usagePillTitle} numberOfLines={1}>
              {cloudUsage
                ? `Total ${cloudUsage.credits.limit} GB • Used ${cloudUsage.credits.usage.toFixed(2)} GB • Bal ${Math.max(0, cloudUsage.credits.limit - cloudUsage.credits.usage).toFixed(2)} GB (${cloudUsage.credits.usedPercent.toFixed(0)}%)`
                : loadingUsage
                  ? 'Cloud usage loading...'
                  : 'Tap to load Cloudinary GB usage'}
            </Text>
          </View>
          {loadingUsage ? (
            <ActivityIndicator size="small" color="#0284C7" />
          ) : (
            <Ionicons name="refresh-outline" size={14} color="#64748B" />
          )}
        </View>
        {cloudUsage && (
          <View style={s.usagePillTrack}>
            <View
              style={[
                s.usagePillFill,
                {
                  width: `${Math.max(Math.min(100, cloudUsage.credits.usedPercent), cloudUsage.credits.usedPercent > 0 ? 2 : 0)}%`,
                  backgroundColor:
                    cloudUsage.credits.usedPercent >= 90
                      ? '#EF4444'
                      : cloudUsage.credits.usedPercent >= 70
                        ? '#F59E0B'
                        : '#0EA5E9',
                },
              ]}
            />
          </View>
        )}
      </TouchableOpacity>
      <Text style={s.sectionLabel}>FOLDERS</Text>
      <FlatList
        data={[COMMON_FOLDER_ITEM, AVATARS_FOLDER_ITEM, ...personas]}
        keyExtractor={p => p.id}
        renderItem={({ item }) => (
          <TouchableOpacity style={s.row} onPress={() => selectChar(item)} activeOpacity={0.7}>
            <View style={s.rowIcon}>
              {item.id === COMMON_CHAR_ID
                ? <Ionicons name="images-outline" size={21} color="#6B46C1" />
                : item.id === AVATARS_CHAR_ID
                  ? <Ionicons name="person-circle-outline" size={23} color="#EC4899" />
                : profilePhotoUris[item.id]
                  ? <Image source={{ uri: profilePhotoUris[item.id] }} style={s.profilePhoto} resizeMode="cover" />
                  : <Text style={s.rowIconTxt}>{item.letter}</Text>}
            </View>
            <Text style={s.rowName}>{item.name}</Text>
            <Ionicons name="chevron-forward" size={20} color={ct.gold} style={s.rowArrow} />
            {!isFlatFolder(item.id) && (
              <TouchableOpacity style={s.trashBtn} onPress={() => handleDeleteFolder(item.id, item.name, 'char')}>
                <Ionicons name="trash-outline" size={20} color={ct.cyan} />
              </TouchableOpacity>
            )}
          </TouchableOpacity>
        )}
        ItemSeparatorComponent={() => <View style={s.sep} />}
        contentContainerStyle={{ paddingBottom: 30 }}
      />
    </>
  );

  // DEPTH 1: Photo style list
  const renderStyleList = () => (
    <>
      {renderBreadcrumb()}
      {renderActionBar()}
      <Text style={s.sectionLabel}>FOLDERS</Text>
      <FlatList
        data={photoStyles}
        keyExtractor={p => p.id}
        renderItem={({ item }) => (
          <TouchableOpacity style={s.row} onPress={() => selectStyle(item)} activeOpacity={0.7}>
            <Image
              source={stylePreviewUris[item.id]
                ? { uri: stylePreviewUris[item.id] }
                : require('../assets/images/cloud-photo-placeholder.png')}
              style={s.styleThumb}
              resizeMode="cover"
            />
            <Text style={s.styleRowName}>{item.label}</Text>
            {selectedChar && (
              <TouchableOpacity
                style={s.quickUploadBtn}
                onPress={() => selectedChar && handleQuickUpload(selectedChar, item)}
              >
                <Ionicons name="cloud-upload-outline" size={20} color={ct.cyan} />
              </TouchableOpacity>
            )}
          </TouchableOpacity>
        )}
        ItemSeparatorComponent={() => <View style={s.sep} />}
        contentContainerStyle={{ paddingBottom: 30 }}
      />
    </>
  );

  // DEPTH 2: Photos grid (phone-gallery style)
  const renderPhotos = () => {
    const today = new Date();
    const dateStr = today.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
    const timeStr = today.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

    return (
      <>
        {renderBreadcrumb()}
        {renderActionBar()}
        {loadingPhotos ? (
          <View style={s.centerWrap}>
            <ActivityIndicator size="large" color={ct.cyan} />
            <Text style={s.loadingTxt}>Cloud-ல் இருந்து photos load பண்றேன்...</Text>
          </View>
        ) : photos.length === 0 ? (
          <View style={s.centerWrap}>
            <Image source={require('../assets/images/cloud-photo-placeholder.png')} style={s.emptyArtwork} resizeMode="cover" />
            <Text style={s.emptyTxt}>இந்த folder-ல் photos இல்லை{'\n'}Upload பண்ணுங்க</Text>
          </View>
        ) : (
          <>
            <FlatList
              data={photos}
              numColumns={PHOTO_COL}
              keyExtractor={photo => photo.public_id}
              extraData={{ photoSelIds, failedPhotoIds, photoSelMode }}
              initialNumToRender={24}
              maxToRenderPerBatch={24}
              windowSize={7}
              removeClippedSubviews={Platform.OS === 'android'}
              style={s.photoList}
              contentContainerStyle={s.photoListContent}
              columnWrapperStyle={s.photoRow}
              ListHeaderComponent={
                <>
                  <View style={s.dateHeader}>
                    <Text style={s.dateHeaderTxt}>{dateStr}</Text>
                    <Text style={s.dateHeaderSub}>{timeStr} · {photos.length} photos</Text>
                  </View>
                  {photoSelMode && (
                    <View style={s.photoSelBar}>
                      <TouchableOpacity onPress={exitPhotoSel}>
                        <Ionicons name="close" size={20} color={ct.muted} />
                      </TouchableOpacity>
                      <Text style={s.photoSelCount}>{photoSelIds.size}/{photos.length}</Text>
                      <TouchableOpacity style={s.photoSelAllBtn} onPress={toggleSelectAllPhotos} disabled={savingBatch}>
                        <Text style={s.photoSelAllTxt}>{photoSelIds.size >= photos.length ? 'Clear' : 'All'}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[s.photoSelSaveBtn, (photoSelIds.size === 0 || savingBatch) && { opacity: 0.45 }]}
                        onPress={saveSelectedPhotos}
                        disabled={photoSelIds.size === 0 || savingBatch}
                      >
                        <Text style={s.photoSelSaveTxt}>{savingBatch ? 'Saving...' : 'Save'}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[s.photoSelDeleteBtn, (photoSelIds.size === 0 || savingBatch) && { opacity: 0.45 }]}
                        onPress={() => setBatchDeleteConfirm(true)}
                        disabled={photoSelIds.size === 0 || savingBatch}
                      >
                        <Text style={s.photoSelDeleteTxt}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </>
              }
              renderItem={({ item: photo }) => {
                const isSel = photoSelIds.has(photo.public_id);
                const failed = failedPhotoIds.has(photo.public_id);
                return (
                  <View style={s.photoWrap}>
                    <TouchableOpacity
                      onPress={() => photoSelMode ? togglePhotoSel(photo.public_id) : setFullView(photo)}
                      onLongPress={() => { setPhotoSelMode(true); setPhotoSelIds(new Set([photo.public_id])); }}
                      activeOpacity={0.85}
                    >
                      {failed ? (
                        <View style={s.photoWarningTile}>
                          <Ionicons name="alert-circle-outline" size={24} color={ct.gold} />
                          <Text style={s.photoWarningTxt}>Image load failed</Text>
                        </View>
                      ) : (
                        <Image
                          source={{ uri: photo.thumbnailUrl || photo.url }}
                          style={[s.photoThumb, isSel && { opacity: 0.6 }]}
                          resizeMode="cover"
                          onError={() => setFailedPhotoIds(prev => {
                            if (prev.has(photo.public_id)) return prev;
                            const next = new Set(prev);
                            next.add(photo.public_id);
                            return next;
                          })}
                        />
                      )}
                      {isSel && (
                        <View style={s.photoSelOverlay}>
                          <Ionicons name="checkmark" size={24} color={ct.text} />
                        </View>
                      )}
                    </TouchableOpacity>
                    {!photoSelMode && (
                      <TouchableOpacity style={s.photoDelete} onPress={() => handleDeletePhoto(photo)}>
                          <Ionicons name="trash-outline" size={16} color={ct.gold} />
                      </TouchableOpacity>
                    )}
                  </View>
                );
              }}
            />
          </>
        )}
      </>
    );
  };

  const headerTitle =
    depth === 0 ? 'My AI Girls' :
    depth === 1 ? selectedChar?.name ?? 'My AI Girls' :
    selectedChar?.id === COMMON_CHAR_ID ? 'Common' :
    selectedChar?.id === AVATARS_CHAR_ID ? 'Avatars' :
    selectedStyle?.label ?? 'Photos';

  return (
    <ImageBackground
      source={require('../assets/images/cloud_spring_bg.png')}
      style={{ flex: 1 }}
      resizeMode="cover"
    >
      <SafeAreaView style={s.safe} edges={['bottom']}>
        <StatusBar translucent backgroundColor="transparent" barStyle="dark-content" />
        <Stack.Screen options={{ headerShown: false }} />

        {/* Header */}
        <View style={[s.header, { marginTop: insets.top + 6 }]}>
          <TouchableOpacity onPress={goBack} style={s.backBtn}>
            <Ionicons name="arrow-back" size={22} color="#6B46C1" />
          </TouchableOpacity>
          <Text style={s.headerTitle} numberOfLines={1}>{headerTitle}</Text>
          <TouchableOpacity style={s.refreshBtn} onPress={() => {
            setRefreshToken(value => value + 1);
            if (depth === 2 && selectedChar && selectedStyle) {
              loadPhotos(selectedChar.id, selectedStyle.id);
            }
          }}>
            <Ionicons name="refresh-outline" size={22} color="#6B46C1" />
          </TouchableOpacity>
        </View>

      {/* Content */}
      <View style={s.content}>
        {depth === 0 && renderCharList()}
        {depth === 1 && renderStyleList()}
        {depth === 2 && renderPhotos()}
      </View>

      {/* Full view modal */}
      {fullView && (
        <View style={s.fullViewBg}>
          <TouchableOpacity style={s.fullViewClose} onPress={() => setFullView(null)}>
            <Ionicons name="close" size={24} color={ct.text} />
          </TouchableOpacity>
          <Image source={{ uri: fullView.originalUrl || fullView.url }} style={s.fullViewImg} resizeMode="contain" />
          <View style={s.fullViewActions}>
            <TouchableOpacity style={s.fullViewSave} onPress={() => handleSaveToGallery(fullView)} disabled={savingPhoto}>
              <View style={s.buttonContent}><Ionicons name="download-outline" size={18} color={ct.text} /><Text style={s.fullViewSaveTxt}>{savingPhoto ? 'Saving...' : 'Gallery Save'}</Text></View>
            </TouchableOpacity>
            {Platform.OS === 'android' && (
              <TouchableOpacity
                style={s.fullViewSave}
                onPress={async () => {
                  const targetUrl = fullView.originalUrl || fullView.url;
                  setFullView(null);
                  const studio = (NativeModules as {
                    InpaintStudio?: { openInpaint?: (opts: Record<string, string>) => Promise<boolean> };
                  }).InpaintStudio;
                  if (!studio?.openInpaint) {
                    Alert.alert('Inpaint Studio', 'Inpaint module not available in this build.');
                    return;
                  }
                  const [serverUrl, customChars] = await Promise.all([
                    AsyncStorage.getItem('custom_server_url').catch(() => null),
                    AsyncStorage.getItem(CUSTOM_CHARS_KEY).catch(() => null),
                  ]);
                  studio.openInpaint({
                    sourceUrl: targetUrl,
                    cloudApiBase: serverUrl || 'https://my-dream-women-v-3-0.onrender.com',
                    ...(customChars ? { customCharsJson: customChars } : {}),
                    photoStylesJson: JSON.stringify(photoStyles),
                  }).catch((e: any) => Alert.alert('Inpaint', e?.message || 'Open failed'));
                }}
              >
                <View style={s.buttonContent}><Ionicons name="brush-outline" size={18} color={ct.text} /><Text style={s.fullViewSaveTxt}>Inpaint</Text></View>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={s.fullViewDelete} onPress={() => { setFullView(null); handleDeletePhoto(fullView); }}>
              <Text style={s.fullViewDeleteTxt}>Delete</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Custom delete confirm (Alert.alert blocked in Chrome web) */}
      {deleteTarget && (
        <View style={s.confirmOverlay}>
          <View style={s.confirmBox}>
            <Ionicons name="trash-outline" size={30} color={ct.gold} />
            <Text style={s.confirmTitle}>Delete பண்ணட்டுமா?</Text>
            <Text style={s.confirmSub}>இந்த photo Cloud-ல் இருந்து நிரந்தரமா delete ஆகும்.</Text>
            <View style={s.confirmBtns}>
              <TouchableOpacity style={s.confirmCancel} onPress={() => setDeleteTarget(null)}>
                <Text style={s.confirmCancelTxt}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.confirmDelete} onPress={() => doDeletePhoto(deleteTarget)}>
                <Text style={s.confirmDeleteTxt}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}


      {/* Batch delete confirm */}
      {batchDeleteConfirm && (
        <View style={s.confirmOverlay}>
          <View style={s.confirmBox}>
            <Ionicons name="trash-outline" size={30} color={ct.gold} />
            <Text style={s.confirmTitle}>{photoSelIds.size} Photos Delete பண்ணட்டுமா?</Text>
            <Text style={s.confirmSub}>தேர்ந்தெடுத்த {photoSelIds.size} photos Cloud-ல் இருந்து நிரந்தரமா delete ஆகும்.</Text>
            <View style={s.confirmBtns}>
              <TouchableOpacity style={s.confirmCancel} onPress={() => setBatchDeleteConfirm(false)}>
                <Text style={s.confirmCancelTxt}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.confirmDelete} onPress={deleteSelectedPhotos}>
                <Text style={s.confirmDeleteTxt}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Batch Gallery Save progress overlay */}
      {savingBatch && batchSaveProgress.total > 0 && (
        <View style={s.confirmOverlay}>
          <View style={s.progressBox}>
            <ActivityIndicator size="large" color={ct.cyan} />
            <Text style={s.progressTitle}>Gallery-ல் Save ஆகுது...</Text>
            <Text style={s.progressCount}>{batchSaveProgress.done} / {batchSaveProgress.total} photos</Text>
            <View style={s.progressBarBg}>
              <View style={[s.progressBarFill, { width: `${(batchSaveProgress.done / batchSaveProgress.total) * 100}%` as any }]} />
            </View>
          </View>
        </View>
      )}

      {/* Upload progress overlay */}
      {uploading && uploadTotal > 0 && (
        <View style={s.confirmOverlay}>
          <View style={s.progressBox}>
            <ActivityIndicator size="large" color={ct.cyan} />
            <Text style={s.progressTitle}>Upload பண்றேன்...</Text>
            <Text style={s.progressCount}>{uploadProgress} / {uploadTotal} photos</Text>
            <View style={s.progressBarBg}>
              <View style={[s.progressBarFill, { width: `${uploadTotal > 0 ? (uploadProgress / uploadTotal) * 100 : 0}%` as any }]} />
            </View>
          </View>
        </View>
      )}

      {/* Folder delete confirm — proper Modal so Android FlatList touches don't block it */}
      <Modal
        visible={!!deleteFolderTarget}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteFolderTarget(null)}
      >
        <View style={s.confirmOverlay}>
          <View style={s.confirmBox}>
            <Ionicons name="trash-outline" size={30} color={ct.gold} />
            <Text style={s.confirmTitle}>Folder Delete பண்ணட்டுமா?</Text>
            <Text style={s.confirmSub}>"{deleteFolderTarget?.name}" folder remove ஆகும்.</Text>
            <View style={s.confirmBtns}>
              <TouchableOpacity style={s.confirmCancel} onPress={() => setDeleteFolderTarget(null)}>
                <Text style={s.confirmCancelTxt}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.confirmDelete} onPress={doDeleteFolder}>
                <Text style={s.confirmDeleteTxt}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* New Folder dialog */}
      <Modal visible={folderDialog} transparent animationType="fade" onRequestClose={() => setFolderDialog(false)}>
        <View style={s.dialogOverlay}>
          <View style={s.dialogBox}>
            <Text style={s.dialogTitle}>புதிய Folder</Text>
            <Text style={s.dialogSub}>
              {depth === 0 ? 'புதிய character folder பெயர்:' : 'புதிய style folder பெயர்:'}
            </Text>
            <TextInput
              style={s.dialogInput}
              placeholder="Folder பெயர் உள்ளிடுங்க"
              placeholderTextColor={ct.muted}
              value={folderName}
              onChangeText={setFolderName}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={confirmNewFolder}
            />
            <View style={s.dialogBtns}>
              <TouchableOpacity style={s.dialogCancel} onPress={() => setFolderDialog(false)}>
                <Text style={s.dialogCancelTxt}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.dialogOk} onPress={confirmNewFolder}>
                <Text style={s.dialogOkTxt}>உருவாக்கு</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
        </Modal>
      </SafeAreaView>
    </ImageBackground>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },

  // Header
  header: {
    backgroundColor: 'rgba(255, 255, 255, 0.90)',
    flexDirection: 'row', alignItems: 'center',
    marginHorizontal: 12, marginBottom: 6, borderRadius: 22,
    borderWidth: 1.5, borderColor: 'rgba(255, 255, 255, 0.95)',
    paddingHorizontal: 12, paddingVertical: 12,
    shadowColor: '#E91E8C', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12, shadowRadius: 10, elevation: 4,
  },
  backBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#EDE9FE', borderWidth: 1, borderColor: '#C4B5FD', alignItems: 'center', justifyContent: 'center' },
  backTxt: { color: '#6B46C1', fontSize: 28, fontWeight: 'bold', lineHeight: 30 },
  headerTitle: { flex: 1, color: '#18204E', fontSize: 18, fontWeight: '800', marginLeft: 8 },
  refreshBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#EDE9FE', borderWidth: 1, borderColor: '#C4B5FD', alignItems: 'center', justifyContent: 'center' },
  refreshTxt: { color: '#6B46C1', fontSize: 22, fontWeight: 'bold' },

  // Breadcrumb
  breadcrumb: {
    backgroundColor: 'rgba(255, 255, 255, 0.88)', marginHorizontal: 12, marginVertical: 6,
    paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16,
    borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.95)',
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
  },
  breadcrumbTrail: { flexDirection: 'row', alignItems: 'center', minHeight: 20 },
  breadcrumbHome: { color: '#7C3AED', fontWeight: '700' },
  breadcrumbLink: { color: '#6B46C1', fontWeight: '600' },
  breadcrumbSep: { color: '#94A3B8' },
  breadcrumbCur: { color: '#18204E', fontWeight: '800' },

  // Action bar
  actionBar: {
    flexDirection: 'row', gap: 12,
    paddingHorizontal: 14, paddingVertical: 8, backgroundColor: 'transparent',
  },
  uploadBtn: {
    flex: 1, backgroundColor: '#8B5CF6', borderRadius: 14,
    paddingVertical: 12, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#8B5CF6', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.25, shadowRadius: 6, elevation: 3,
  },
  uploadBtnTxt: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  disabledButton: { backgroundColor: '#F1F5F9', borderWidth: 1, borderColor: '#CBD5E1', opacity: 0.8 },
  newFolderBtn: {
    flex: 1, backgroundColor: 'rgba(255, 255, 255, 0.90)', borderRadius: 14, borderWidth: 1.5, borderColor: '#C4B5FD',
    paddingVertical: 12, alignItems: 'center',
    shadowColor: '#E91E8C', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 4, elevation: 2,
  },
  newFolderTxt: { color: '#6D28D9', fontWeight: '800', fontSize: 14 },
  buttonContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },

  // Section label
  sectionLabel: {
    fontSize: 11, fontWeight: '800', color: '#7C3AED',
    letterSpacing: 1.5, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6,
  },

  // Row (character or style)
  content: { flex: 1 },
  row: {
    flexDirection: 'row', alignItems: 'center',
    marginHorizontal: 14, paddingHorizontal: 12, paddingVertical: 12, backgroundColor: 'rgba(255, 255, 255, 0.90)',
    borderWidth: 1.5, borderColor: 'rgba(255, 255, 255, 0.95)', borderRadius: 18,
    shadowColor: '#E91E8C', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.08, shadowRadius: 6, elevation: 2,
  },
  rowIcon: {
    width: 42, height: 42, borderRadius: 21, overflow: 'hidden', backgroundColor: '#EDE9FE',
    borderWidth: 1, borderColor: '#C4B5FD',
    justifyContent: 'center', alignItems: 'center', marginRight: 14,
  },
  rowIconTxt: { color: '#6B46C1', fontWeight: 'bold', fontSize: 15 },
  profilePhoto: { width: '100%', height: '100%' },
  rowName: { flex: 1, fontSize: 16, color: '#18204E', fontWeight: '700' },
  rowArrow: { marginRight: 8 },
  trashBtn: { padding: 6 },
  trashIcon: { fontSize: 18 },
  quickUploadBtn: { padding: 6, marginRight: 4 },
  quickUploadTxt: { fontSize: 18 },

  // Style row
  styleIcon: { fontSize: 20, marginRight: 14 },
  styleThumb: { width: 60, height: 48, borderRadius: 10, marginRight: 13, borderWidth: 1, borderColor: '#DDD6FE' },
  styleRowName: { flex: 1, fontSize: 15.5, color: '#18204E', fontWeight: '700' },

  sep: { height: 9 },

  // Photo grid
  centerWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14, paddingHorizontal: 24, backgroundColor: 'transparent' },
  loadingTxt: { color: '#6B46C1', fontSize: 14, textAlign: 'center', marginTop: 10, fontWeight: '600' },
  emptyIcon: { fontSize: 60 },
  emptyArtwork: { width: Math.min(width - 56, 300), height: Math.min(width - 56, 300), borderRadius: 20, borderWidth: 1, borderColor: '#DDD6FE' },
  emptyTxt: { color: '#18204E', fontSize: 15, textAlign: 'center', lineHeight: 26, fontWeight: '700' },
  dateHeader: {
    paddingHorizontal: 14, paddingTop: 14, paddingBottom: 8,
     backgroundColor: 'transparent',
  },
   dateHeaderTxt: { color: '#18204E', fontSize: 15, fontWeight: '800' },
   dateHeaderSub: { color: '#7C3AED', fontSize: 12, marginTop: 2, fontWeight: '600' },
   photoList: { flex: 1, backgroundColor: 'transparent' },
   photoListContent: { paddingHorizontal: 2, paddingBottom: 24, backgroundColor: 'transparent' },
  photoRow: { justifyContent: 'space-between', marginBottom: 2 },
  photoSelBar: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: ct.surfaceRaised,
    paddingHorizontal: 14, paddingVertical: 10, gap: 10,
  },
  photoSelCancel: { color: ct.muted, fontSize: 18, fontWeight: 'bold' },
  photoSelCount: { flex: 1, color: ct.text, fontWeight: '700', fontSize: 13 },
  photoSelAllBtn: { backgroundColor: ct.surfaceSoft, borderWidth: 1, borderColor: ct.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
  photoSelAllTxt: { color: ct.cyan, fontWeight: '700', fontSize: 12 },
  photoSelSaveBtn: { backgroundColor: ct.success, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  photoSelSaveTxt: { color: ct.background, fontWeight: 'bold', fontSize: 13 },
  photoSelDeleteBtn: { backgroundColor: ct.danger, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  photoSelDeleteTxt: { color: ct.background, fontWeight: 'bold', fontSize: 13 },
  photoWrap: { position: 'relative', width: PHOTO_SIZE },
  photoThumb: { width: PHOTO_SIZE, height: PHOTO_SIZE, borderRadius: 4 },
  photoWarningTile: {
    width: PHOTO_SIZE, height: PHOTO_SIZE, borderRadius: 4,
    backgroundColor: ct.surfaceRaised, borderWidth: 1, borderColor: ct.gold,
    justifyContent: 'center', alignItems: 'center', paddingHorizontal: 5,
  },
  photoWarningIcon: { fontSize: 22, marginBottom: 4 },
  photoWarningTxt: { color: ct.gold, fontSize: 10, fontWeight: '700', textAlign: 'center' },
  photoSelOverlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: ct.selectionWash, borderRadius: 4,
    justifyContent: 'center', alignItems: 'center',
  },
  photoSelCheck: { color: ct.text, fontSize: 26, fontWeight: 'bold' },
  photoDelete: {
    position: 'absolute', bottom: 4, right: 4,
    backgroundColor: ct.deepScrim, borderRadius: 12,
    paddingHorizontal: 6, paddingVertical: 2,
  },
  photoDeleteTxt: { fontSize: 13 },

  // Full view
  fullViewBg: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: ct.overlay, zIndex: 100,
    justifyContent: 'center', alignItems: 'center',
  },
  fullViewClose: { position: 'absolute', top: 50, right: 20, zIndex: 10, padding: 10 },
  fullViewCloseTxt: { color: ct.text, fontSize: 24, fontWeight: 'bold' },
  fullViewImg: { width, height: width * 1.3 },
  fullViewActions: {
    position: 'absolute', bottom: 50,
    flexDirection: 'row', gap: 12,
    paddingHorizontal: 20,
  },
  fullViewSave: {
    flex: 1, backgroundColor: ct.success, borderRadius: 12,
    paddingVertical: 14, alignItems: 'center',
  },
  fullViewSaveTxt: { color: ct.background, fontWeight: '700', fontSize: 15 },
  fullViewDelete: {
    flex: 1, backgroundColor: ct.danger, borderRadius: 12,
    paddingVertical: 14, alignItems: 'center',
  },
  fullViewDeleteTxt: { color: ct.background, fontWeight: '700', fontSize: 15 },

  // New Folder dialog
  confirmOverlay: {
    ...StyleSheet.absoluteFillObject, zIndex: 200,
    backgroundColor: ct.overlay, justifyContent: 'center', alignItems: 'center', padding: 24,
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
  dialogOverlay: {
    flex: 1, backgroundColor: ct.overlay,
    justifyContent: 'center', alignItems: 'center', padding: 30,
  },
  dialogBox: {
    backgroundColor: ct.surfaceRaised, borderRadius: 16,
    padding: 24, width: '100%', borderWidth: 1, borderColor: ct.goldLine,
  },
  dialogTitle: { color: ct.gold, fontSize: 20, fontWeight: '800', marginBottom: 8 },
  dialogSub: { color: ct.muted, fontSize: 13, marginBottom: 16 },
  dialogInput: {
    backgroundColor: ct.background, borderWidth: 1, borderColor: ct.line, borderRadius: 10,
    paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 16, color: ct.text, marginBottom: 20,
  },
  dialogBtns: { flexDirection: 'row', gap: 12 },
  dialogCancel: {
    flex: 1, backgroundColor: ct.surfaceSoft, borderWidth: 1, borderColor: ct.line, borderRadius: 10,
    paddingVertical: 13, alignItems: 'center',
  },
  dialogCancelTxt: { color: ct.text, fontWeight: '700', fontSize: 15 },
  dialogOk: {
    flex: 2, backgroundColor: ct.cyanDeep, borderRadius: 10,
    paddingVertical: 13, alignItems: 'center',
  },
  dialogOkTxt: { color: ct.text, fontWeight: '800', fontSize: 15 },

  // Upload progress
  progressBox: {
    backgroundColor: ct.surfaceRaised, borderRadius: 18, padding: 30, borderWidth: 1, borderColor: ct.goldLine,
    width: '100%', alignItems: 'center', gap: 12,
  },
  progressTitle: { color: ct.text, fontSize: 18, fontWeight: '700' },
  progressCount: { color: ct.gold, fontSize: 22, fontWeight: '800' },
  progressBarBg: {
    width: '100%', height: 10, backgroundColor: ct.surfaceSoft,
    borderRadius: 5, overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%', backgroundColor: ct.cyan, borderRadius: 5,
  },

  // ── Folder Browser styles ─────────────────────────────────────────────────
  fbSafe: { flex: 1, backgroundColor: ct.background },
  fbHeader: {
    backgroundColor: ct.surface, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 12, paddingVertical: 14, gap: 10,
  },
  fbBackBtn: { paddingHorizontal: 6, paddingVertical: 4 },
  fbBackTxt: { color: ct.gold, fontSize: 15, fontWeight: '700' },
  fbHeaderCenter: { flex: 1 },
  fbHeaderTitle: { color: ct.gold, fontSize: 17, fontWeight: '800' },
  fbHeaderSub: { color: ct.muted, fontSize: 11, marginTop: 1 },
  fbSelCount: {
    backgroundColor: ct.cyanDeep, color: ct.text, fontWeight: '800',
    fontSize: 13, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12,
  },

  // Albums list
  fbCenter: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14 },
  fbLoadTxt: { color: ct.muted, fontSize: 14 },
  fbAlbumRow: {
    flexDirection: 'row', alignItems: 'center',
    marginHorizontal: 12, paddingHorizontal: 12, paddingVertical: 10,
    backgroundColor: ct.surfaceRaised, borderWidth: 1, borderColor: ct.goldLine, borderRadius: 12,
  },
  fbAlbumThumbWrap: { marginRight: 14, position: 'relative' },
  fbAlbumThumb: { width: 60, height: 60, borderRadius: 8 },
  fbFolderIconBadge: { position: 'absolute', bottom: 0, right: 0, backgroundColor: ct.surface, borderRadius: 4, padding: 1 },
  fbAlbumInfo: { flex: 1 },
  fbAlbumName: { color: ct.text, fontSize: 15, fontWeight: '600' },
  fbAlbumCount: { color: ct.muted, fontSize: 12, marginTop: 2 },
  fbAlbumArrow: { color: ct.gold, fontSize: 22 },
  fbSep: { height: 8 },

  // Photos grid
  fbAssetWrap: {
    width: width / 3 - 2, height: width / 3 - 2, margin: 1, position: 'relative',
  },
  fbAssetThumb: { width: '100%', height: '100%' },
  fbAssetOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: ct.selectionWash,
    justifyContent: 'flex-start', alignItems: 'flex-end',
    padding: 5,
  },
  fbAssetCheck: {
    width: 24, height: 24, borderRadius: 12,
    backgroundColor: ct.cyanDeep, borderWidth: 2, borderColor: ct.gold,
    justifyContent: 'center', alignItems: 'center',
  },
  fbAssetCheckTxt: { color: ct.text, fontSize: 13, fontWeight: 'bold' },
  fbAssetCheckEmpty: {
    position: 'absolute', top: 5, right: 5,
    width: 22, height: 22, borderRadius: 11,
    borderWidth: 2, borderColor: ct.goldLine,
  },

  // Bottom Cut/Copy bar
  fbBottomBar: {
    position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 99,
    backgroundColor: ct.surface, borderTopWidth: 2, borderTopColor: ct.gold,
    paddingHorizontal: 14, paddingVertical: 12, gap: 8,
  },
  fbBottomCount: {
    color: ct.text, fontSize: 13, fontWeight: '700', textAlign: 'center', marginBottom: 4,
  },
  // CUT — big orange primary button
  fbCutBtnBig: {
    backgroundColor: ct.cyanDeep, borderRadius: 14,
    paddingVertical: 16, alignItems: 'center',
  },
  fbCutBtnBigTxt: { color: ct.text, fontSize: 15, fontWeight: '800' },
  // COPY — smaller secondary button
  fbCopyBtnSmall: {
    backgroundColor: ct.surfaceRaised, borderRadius: 14, borderWidth: 1, borderColor: ct.line,
    paddingVertical: 10, alignItems: 'center',
  },
  fbCopyBtnSmallTxt: { color: ct.muted, fontSize: 13, fontWeight: '600' },
  usagePill: {
    marginHorizontal: 14, marginTop: 6, marginBottom: 4,
    paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.86)',
    borderWidth: 1, borderColor: 'rgba(14,165,233,0.28)',
  },
  usagePillTop: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8,
  },
  usagePillTitle: { color: '#0F172A', fontSize: 11.5, fontWeight: '700', flex: 1 },
  usagePillTrack: {
    marginTop: 6, height: 6, borderRadius: 4, backgroundColor: 'rgba(15,23,42,0.10)', overflow: 'hidden',
  },
  usagePillFill: { height: '100%', borderRadius: 4 },
});
