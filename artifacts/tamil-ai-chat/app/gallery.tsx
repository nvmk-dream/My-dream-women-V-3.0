import React, { useState, useCallback, useEffect } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Alert,
  ActivityIndicator, Image, Dimensions, ScrollView, FlatList,
  Platform, TextInput, Modal, BackHandler, StatusBar, Linking,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import * as MediaLibrary from 'expo-media-library';
import * as FileSystem from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { uploadUriToCloudinary, listCloudinaryImages, listCloudinaryBackups, listGoogleDriveBackups, uploadFileToGoogleDrive, uploadBackupToGoogleDrive, trackCloudinaryUpload, deleteFromCloudinary, getCloudinaryMeta, setCloudinaryMeta, createCloudinaryFolder, CLOUDINARY_UPLOAD_CLOUD, CLOUDINARY_UPLOAD_PRESET, GOOGLE_DRIVE_BACKUP_FOLDER_URL, getGoogleDriveStatus, type CloudinaryBackup, type GoogleDriveBackup, type GoogleDriveStatus } from '../services/api';
import { createBackupZip, getInstalledApkInfo, startBackupUpload, getBackupUploadState, cancelBackupUpload, clearBackupUploadState, addBackupUploadListener, addBackupZipProgressListener, type NativeBackupUploadState } from '../services/installed-apk';
import { ParamsStore } from '../context/params-store';
import { requestPhotoVideoPermissionsAsync } from '../services/media-permissions';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { cloudTheme as ct } from '../constants/cloud-theme';

const { width } = Dimensions.get('window');
const COLS = 3;
const THUMB = (width - (COLS + 1) * 2) / COLS;

interface CloudFile { url: string; public_id: string; isVideo?: boolean; isRaw?: boolean; resource_type?: string; format?: string; fileName?: string; bytes?: number }

type PendingBackup = {
  zipPath: string;
  outputName: string;
  sizeBytes: number;
  backupInfo: Record<string, unknown>;
  uploaded?: { url: string; public_id: string };
};

interface SubFolder  { id: string; label: string }

const ALBUM_META: Record<string, { label: string; mediaType: MediaLibrary.MediaTypeValue[] }> = {
  pictures:    { label: 'Pictures',    mediaType: [MediaLibrary.MediaType.photo] },
  camera:      { label: 'Camera',      mediaType: [MediaLibrary.MediaType.photo] },
  movies:      { label: 'Movies',      mediaType: [MediaLibrary.MediaType.video] },
  screenshots: { label: 'Screenshots', mediaType: [MediaLibrary.MediaType.photo] },
  downloads:   { label: 'Downloads',   mediaType: [MediaLibrary.MediaType.photo, MediaLibrary.MediaType.video] },
  documents:   { label: 'Documents',   mediaType: [MediaLibrary.MediaType.photo, MediaLibrary.MediaType.video] },
  music:       { label: 'Music',       mediaType: [MediaLibrary.MediaType.audio] },
  icons:       { label: 'Icons',       mediaType: [MediaLibrary.MediaType.photo] },
  projects:    { label: 'Projects',    mediaType: [MediaLibrary.MediaType.photo, MediaLibrary.MediaType.video] },
};

function foldersKey(album: string)           { return `storage_folders_${album}`; }
function filesKey(album: string, sub?: string) {
  return sub ? `storage_files_${album}_${sub}` : `storage_files_${album}`;
}
const PROJECTS_ROOT = 'my-girls/storage/projects';

function cloudFolderFor(album: string, sub?: string) {
  return sub ? `my-girls/storage/${album}/${sub}` : `my-girls/storage/${album}`;
}

export default function GalleryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { album, mode } = useLocalSearchParams<{ album?: string; mode?: string }>();
  const albumKey = (album ?? 'pictures') as string;
  const meta = ALBUM_META[albumKey] ?? ALBUM_META.pictures;
  const isChatSelectMode = mode === 'chat';

  // ── Cloud view state ─────────────────────────────────────────────
  const [depth, setDepth]               = useState<0 | 1>(0);
  const [currentFolder, setCurrentFolder] = useState<SubFolder | null>(null);
  const [subFolders, setSubFolders]     = useState<SubFolder[]>([]);
  const [files, setFiles]               = useState<CloudFile[]>([]);
  const [loading, setLoading]           = useState(false);
  const [fullView, setFullView]         = useState<CloudFile | null>(null);
  const [cloudSelIds, setCloudSelIds]   = useState<Set<string>>(new Set());
  const [cloudSelMode, setCloudSelMode] = useState(false);
  const [savingCloud, setSavingCloud]   = useState(false);
  const [cloudSaveProgress, setCloudSaveProgress] = useState({ done: 0, total: 0 });
  const [folderDialog, setFolderDialog] = useState(false);
  const [folderName, setFolderName]     = useState('');

  // ── Phone folder browser state ───────────────────────────────────
  const [showAlbums, setShowAlbums]         = useState(false);
  const [phoneAlbums, setPhoneAlbums]       = useState<MediaLibrary.Album[]>([]);
  const [loadingAlbums, setLoadingAlbums]   = useState(false);
  const [showAssets, setShowAssets]         = useState(false);
  const [phoneAssets, setPhoneAssets]       = useState<MediaLibrary.Asset[]>([]);
  const [loadingAssets, setLoadingAssets]   = useState(false);
  const [selectedAlbumLib, setSelectedAlbumLib] = useState<MediaLibrary.Album | null>(null);
  const [pickerSel, setPickerSel]           = useState<Set<string>>(new Set());
  const [uploading, setUploading]           = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadTotal, setUploadTotal]       = useState(0);
  const [backupFileUploadProgress, setBackupFileUploadProgress] = useState<number | null>(null);
  const [backingUp, setBackingUp]           = useState(false);
  const [backupStep, setBackupStep]         = useState('');
  const [backupZipReady, setBackupZipReady] = useState(false);
  const [backupZipProgress, setBackupZipProgress] = useState(0);
  const [backupApkReady, setBackupApkReady] = useState(false);
  const [backupProjectDataReady, setBackupProjectDataReady] = useState(false);
  const [backupUploadProgress, setBackupUploadProgress] = useState(0);
  const [backups, setBackups] = useState<CloudinaryBackup[]>([]);
  const [driveBackups, setDriveBackups] = useState<GoogleDriveBackup[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState('');
  const [driveStatus, setDriveStatus] = useState<GoogleDriveStatus | null>(null);
  const pendingBackupRef = React.useRef<PendingBackup | null>(null);
  const lastBackupNoticeRef = React.useRef('');
  const finalizingBackupRef = React.useRef<string | null>(null);
  const cancelRequestedRef = React.useRef(false);
  const runProjectBackupRef = React.useRef<() => Promise<void>>(async () => {});

  // ── MediaLibrary permission ──────────────────────────────────────
  const [mlPermission, requestMlPermission] = MediaLibrary.usePermissions();

  useEffect(() => {
    const subscription = addBackupZipProgressListener(setBackupZipProgress);
    return () => subscription.remove();
  }, []);

  const depthRef = React.useRef(depth);
  useEffect(() => { depthRef.current = depth; }, [depth]);

  useFocusEffect(useCallback(() => {
    const onBack = () => {
      if (showAssets) { setShowAssets(false); return true; }
      if (showAlbums) {
        setShowAlbums(false);
        if (isChatSelectMode) router.back();
        return true;
      }
      if (depthRef.current === 1) { goUp(); return true; }
      router.back(); return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBack);
    return () => sub.remove();
  }, [router, showAlbums, showAssets, isChatSelectMode]));

  useEffect(() => {
    const loadFolders = async () => {
      // Step 1: AsyncStorage — instant load (works offline)
      const localRaw = await AsyncStorage.getItem(foldersKey(albumKey)).catch(() => null);
      const local: SubFolder[] = localRaw ? JSON.parse(localRaw) : [];
      if (local.length) setSubFolders(local);
      // Step 2: Cloudinary meta — merge & restore after reinstall
      try {
        const cloud = await getCloudinaryMeta(`gallery_folders_${albumKey}`);
        if (Array.isArray(cloud) && cloud.length > 0) {
          const merged = [...local];
          for (const cf of cloud as SubFolder[]) {
            if (!merged.some(f => f.id === cf.id)) merged.push(cf);
          }
          setSubFolders(merged);
          await AsyncStorage.setItem(foldersKey(albumKey), JSON.stringify(merged)).catch(() => {});
        }
      } catch { /* cloud offline — local still shown */ }
    };
    loadFolders();
  }, [albumKey]);

  // Cloudinary does not keep an empty folder visible unless it contains an
  // asset. Create the real Projects folder when this screen is first opened.
  useEffect(() => {
    if (albumKey !== 'projects') return;
    createCloudinaryFolder(PROJECTS_ROOT).catch(() => {});
  }, [albumKey]);

  useEffect(() => {
    if (depth === 0) loadCloudFiles(undefined);
  }, [depth, albumKey]);

  const loadProjectBackups = useCallback(async () => {
    if (albumKey !== 'projects' || depth !== 0) return;
    setDriveLoading(true);
    const [cloudinary, drive, status] = await Promise.all([
      listCloudinaryBackups().catch(() => []),
      listGoogleDriveBackups().then(files => ({ files, error: '' })).catch(error => ({
        files: [] as GoogleDriveBackup[],
        error: error instanceof Error ? error.message : 'Google Drive load failed',
      })),
      getGoogleDriveStatus().catch(error => ({
        connected: false,
        error: error instanceof Error ? error.message : 'Google Drive status check failed',
      })),
    ]);
    setBackups(cloudinary);
    setDriveBackups(drive.files);
    setDriveStatus(status.connected ? status : null);
    setDriveError(drive.error || status.error || '');
    setDriveLoading(false);
  }, [albumKey, depth]);

  useEffect(() => {
    loadProjectBackups();
  }, [loadProjectBackups]);

  useEffect(() => {
    if (!isChatSelectMode) return;
    const timer = setTimeout(() => { openFolderBrowser(); }, 350);
    return () => clearTimeout(timer);
  }, [isChatSelectMode]);

  // ── Load uploaded cloud files ────────────────────────────────────
  const loadCloudFiles = useCallback(async (sub?: SubFolder) => {
    setLoading(true);
    setFiles([]);
    try {
      const key = filesKey(albumKey, sub?.id);
      const cached = await AsyncStorage.getItem(key);
      const local: CloudFile[] = cached ? JSON.parse(cached) : [];
      if (local.length > 0) setFiles(local);
      try {
        const folder = cloudFolderFor(albumKey, sub?.id);
        const cloud = await listCloudinaryImages(folder);
        if (cloud.length > 0) {
          const cloudFiles: CloudFile[] = cloud
            .filter((p: any) => !String(p.public_id || '').endsWith('/placeholder'))
            .map((p: any) => ({
            url: p.url, public_id: p.public_id,
            isRaw: p.resource_type === 'raw', isVideo: p.resource_type === 'video',
            resource_type: p.resource_type, format: p.format, fileName: p.fileName, bytes: p.bytes,
            }));
          const cloudIds = new Set(cloudFiles.map(p => p.public_id));
          const merged = [...cloudFiles, ...local.filter(p => !cloudIds.has(p.public_id))];
          await AsyncStorage.setItem(key, JSON.stringify(merged));
        }
      } catch {}
    } catch {}
    setLoading(false);
  }, [albumKey]);

  const goIntoFolder = (folder: SubFolder) => {
    exitCloudSel();
    setCurrentFolder(folder);
    setDepth(1);
    setFiles([]);
    loadCloudFiles(folder);
  };

  const goUp = () => {
    exitCloudSel();
    setDepth(0);
    setCurrentFolder(null);
    loadCloudFiles(undefined);
  };

  // ── Icons folder: pick with 1:1 crop ─────────────────────────────
  const pickIconWithCrop = async () => {
    const perm = await requestPhotoVideoPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission வேணும்', 'Gallery access allow பண்ணுங்க');
      return;
    }
    await new Promise(r => setTimeout(r, 300));
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.92,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];

    setUploading(true);
    setUploadProgress(0);
    setUploadTotal(1);
    try {
      const folder = currentFolder
        ? `my-girls/storage/${albumKey}/${currentFolder.id}`
        : `my-girls/storage/${albumKey}`;
      const uploaded = await uploadUriToCloudinary(asset.uri, 'image/jpeg', folder);
      const cloudFile: CloudFile = { url: uploaded.url, public_id: uploaded.public_id };
      trackCloudinaryUpload(folder, uploaded.public_id, uploaded.url).catch(() => {});

      const key = filesKey(albumKey, currentFolder?.id);
      const existing = await AsyncStorage.getItem(key).catch(() => null);
      const prev: CloudFile[] = existing ? JSON.parse(existing) : [];
      const updated = [cloudFile, ...prev.filter(f => f.public_id !== cloudFile.public_id)];
      await AsyncStorage.setItem(key, JSON.stringify(updated));
      setFiles(updated);
      setUploadProgress(1);

      Alert.alert(
        'Icon Upload ஆச்சு!',
        '1:1 crop பண்ணி Icons folder-ல் save ஆச்சு.\n\nSettings-ல் இந்த icon-ஐ App Icon-ஆ set பண்ணி Build trigger பண்ணலாம்.',
        [
          { text: 'OK', style: 'cancel' },
          { text: 'Settings-க்கு போ', onPress: () => router.push('/settings') },
        ],
      );
    } catch (e: any) {
      Alert.alert('Upload பிழை', e?.message || 'மீண்டும் try பண்ணுங்க');
    } finally {
      setUploading(false);
      setUploadProgress(0);
      setUploadTotal(0);
    }
  };

  // ── Projects: pick any document/media file for Cloudinary ─────────
  const pickProjectDocuments = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: [
        'image/*',
        'video/*',
        'application/zip',
        'application/x-zip-compressed',
        'application/pdf',
        'text/plain',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      ],
      copyToCacheDirectory: true,
      multiple: true,
    });
    if (result.canceled || !result.assets?.length) return;

    const folder = currentFolder
      ? `my-girls/storage/${albumKey}/${currentFolder.id}`
      : `my-girls/storage/${albumKey}`;
    const selected = result.assets;
    const isBackupZip = selected.length === 1 && (
      selected[0].mimeType === 'application/zip'
      || selected[0].mimeType === 'application/x-zip-compressed'
      || /\.zip$/i.test(selected[0].name || '')
    );
    setBackupFileUploadProgress(isBackupZip ? 0 : null);
    setUploading(true);
    setUploadProgress(0);
    setUploadTotal(selected.length);
    const uploaded: CloudFile[] = [];
    const failures: string[] = [];
    try {
      for (let i = 0; i < selected.length; i++) {
        const asset = selected[i];
        const mimeType = asset.mimeType || 'application/octet-stream';
        try {
          if (albumKey === 'projects') {
            const driveFile = await uploadFileToGoogleDrive(
              asset.uri,
              asset.name || `project-file-${Date.now()}`,
              mimeType,
              isBackupZip ? (progress) => setBackupFileUploadProgress(progress) : undefined,
            );
            setDriveBackups(prev => [driveFile, ...prev.filter(file => file.id !== driveFile.id)]);
            setDriveError('');
          } else {
            const data = await uploadUriToCloudinary(
              asset.uri,
              mimeType,
              folder,
              isBackupZip ? (progress) => setBackupFileUploadProgress(progress) : undefined,
            );
            uploaded.push({ url: data.url, public_id: data.public_id, isVideo: mimeType.startsWith('video/'), isRaw: !mimeType.startsWith('image/') && !mimeType.startsWith('video/'), format: mimeType.split('/').pop(), fileName: asset.name });
            trackCloudinaryUpload(folder, data.public_id, data.url).catch(() => {});
          }
        } catch (error: any) {
          failures.push(`${asset.name || 'file'}: ${error?.message || 'upload failed'}`);
        }
        setUploadProgress(i + 1);
      }

      if (albumKey === 'projects') {
        if (failures.length) {
          Alert.alert('Drive Upload', `${selected.length - failures.length}/${selected.length} file(s) Google Drive-ல் save ஆச்சு.\n\n${failures[0]}`);
        } else {
          Alert.alert('Drive Upload', `${selected.length} file(s) Google Drive backup folder-ல் save ஆச்சு.`);
        }
        return;
      }
      if (uploaded.length) {
        const key = filesKey(albumKey, currentFolder?.id);
        const existingRaw = await AsyncStorage.getItem(key).catch(() => null);
        const existing: CloudFile[] = existingRaw ? JSON.parse(existingRaw) : [];
        const updated = [...uploaded, ...existing.filter(file => !uploaded.some(item => item.public_id === file.public_id))];
        await AsyncStorage.setItem(key, JSON.stringify(updated));
        setFiles(updated);
      }
      if (failures.length) {
        if (isBackupZip) {
          setBackupFileUploadProgress(null);
          Alert.alert(
            'Backup failed',
            failures[0],
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Retry', onPress: () => setTimeout(() => pickProjectDocuments(), 0) },
            ],
          );
        } else {
          Alert.alert('Partial Upload', `${uploaded.length}/${selected.length} files Cloudinary-ல் save ஆச்சு.\n\n${failures[0]}`);
        }
      } else {
        if (isBackupZip) {
          setBackupFileUploadProgress(100);
          await new Promise(resolve => setTimeout(resolve, 350));
        }
        Alert.alert('Upload ஆச்சு', `${uploaded.length} file(s) Projects folder-ல் Cloudinary-ல் save ஆச்சு.`);
      }
    } finally {
      setUploading(false);
      setUploadProgress(0);
      setUploadTotal(0);
      if (isBackupZip) setBackupFileUploadProgress(null);
    }
  };

  // ── Open phone folder browser ────────────────────────────────────
  const openFolderBrowser = async () => {
    // Request full media permission (Android 13+ needs explicit re-request)
    let granted = false;
    try {
      // No argument = read+write; needed for getAlbumsAsync on Android 13+
      const result = await requestPhotoVideoPermissionsAsync();
      granted = result.granted;
    } catch {
      granted = false;
    }

    if (!granted) {
      try {
        const result2 = await requestMlPermission();
        granted = result2?.granted ?? false;
      } catch {}
    }

    if (!granted) {
      Alert.alert(
        'Permission வேணும்',
        'Settings > Apps > My Girls > Permissions > Files & Media > Allow all\n\nAllow பண்ணிட்டு App close செய்து மீண்டும் திறங்க.',
        [{ text: 'OK' }],
      );
      return;
    }

    // Load phone albums — retry once if permission just granted
    setLoadingAlbums(true);
    setShowAlbums(true);
    let retried = false;
    const loadAlbums = async () => {
      try {
        const all = await MediaLibrary.getAlbumsAsync({ includeSmartAlbums: true });
        all.sort((a, b) => (b.assetCount ?? 0) - (a.assetCount ?? 0));
        setPhoneAlbums(all);
      } catch (e: any) {
        const msg: string = e?.message ?? '';
        if (!retried && msg.toLowerCase().includes('permission')) {
          // Permission just granted but Android hasn't propagated yet — retry once
          retried = true;
          await new Promise(r => setTimeout(r, 800));
          await requestPhotoVideoPermissionsAsync();
          return loadAlbums();
        }
        Alert.alert(
          'Permission பிழை',
          'Settings > Apps > My Girls > Permissions > Files & Media > Allow all\nApp close செய்து மீண்டும் திறங்க.',
          [{ text: 'OK' }],
        );
        setShowAlbums(false);
      }
    };
    await loadAlbums();
    setLoadingAlbums(false);
  };

  // ── Open files inside a phone album ─────────────────────────────
  const openAlbumAssets = async (lib: MediaLibrary.Album) => {
    setSelectedAlbumLib(lib);
    setPickerSel(new Set());
    setLoadingAssets(true);
    setShowAssets(true);
    try {
      const allAssets: MediaLibrary.Asset[] = [];
      let after: string | undefined;
      let hasNextPage = true;
      while (hasNextPage) {
        const page = await MediaLibrary.getAssetsAsync({
          album: lib,
          mediaType: isChatSelectMode
            ? [MediaLibrary.MediaType.photo, MediaLibrary.MediaType.video]
            : meta.mediaType,
          first: 300,
          after,
          sortBy: MediaLibrary.SortBy.creationTime,
        });
        allAssets.push(...page.assets);
        hasNextPage = page.hasNextPage;
        after = page.endCursor;
      }
      setPhoneAssets(allAssets);
    } catch (e: any) {
      Alert.alert('பிழை', 'Files load ஆகல: ' + (e?.message ?? ''));
      setShowAssets(false);
    }
    setLoadingAssets(false);
  };

  // ── Toggle file selection in picker ─────────────────────────────
  const togglePickerSel = (id: string) => {
    setPickerSel(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  // ── Confirm selection → Cut / Copy ──────────────────────────────
  const confirmSelection = () => {
    if (pickerSel.size === 0) { Alert.alert('Files தேர்வு பண்ணுங்க'); return; }

    if (isChatSelectMode) {
      const selected = phoneAssets.find(asset => pickerSel.has(asset.id));
      if (!selected) return;
      const isVideo = selected.mediaType === MediaLibrary.MediaType.video;
      const extension = selected.filename?.split('.').pop()?.toLowerCase();
      const mimeType = isVideo
        ? (extension ? `video/${extension === 'mov' ? 'quicktime' : extension}` : 'video/mp4')
        : (extension ? `image/${extension === 'jpg' ? 'jpeg' : extension}` : 'image/jpeg');
      ParamsStore.setPendingGalleryMedia({
        uri: selected.uri,
        isVideo,
        mimeType,
        fileName: selected.filename || (isVideo ? 'phone_video.mp4' : 'phone_photo.jpg'),
        durationSec: isVideo && selected.duration ? selected.duration : undefined,
      });
      setShowAssets(false);
      setShowAlbums(false);
      router.back();
      return;
    }
    const count = pickerSel.size;
    Alert.alert(
      `${count} file${count > 1 ? 's' : ''} select ஆச்சு`,
      'Cloud-ல் எப்படி save பண்ணணும்?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Copy  (Phone-ல் இருக்கும்)',
          onPress: () => { setShowAssets(false); setShowAlbums(false); doMediaUpload('copy'); } },
        { text: 'Cut  (Phone-ல் delete ஆகும்)', style: 'destructive',
          onPress: () => { setShowAssets(false); setShowAlbums(false); doMediaUpload('cut'); } },
      ],
    );
  };

  const backupPathPart = (value: string) =>
    value.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'file';

  const fileNameForBackup = (file: CloudFile, index: number) => {
    const publicName = file.public_id?.split('/').pop() || `file_${index + 1}`;
    const urlPath = file.url?.split('?')[0] || '';
    const urlName = urlPath.split('/').pop() || '';
    const urlExt = urlName.match(/\.[A-Za-z0-9]{2,5}$/)?.[0] || '';
    const fallbackExt = file.isVideo ? '.mp4' : '.jpg';
    return `${backupPathPart(publicName.replace(/\.[A-Za-z0-9]{2,5}$/, ''))}${urlExt || fallbackExt}`;
  };

  const collectProjectBackup = async () => {
    const storageKeys = (await AsyncStorage.getAllKeys()).filter(key =>
      key === foldersKey('projects') || key.startsWith('storage_files_projects'),
    );
    const localStorage: Record<string, unknown> = {};
    for (const key of storageKeys) {
      const raw = await AsyncStorage.getItem(key).catch(() => null);
      if (!raw) continue;
      try { localStorage[key] = JSON.parse(raw); } catch { localStorage[key] = raw; }
    }

    const folderList = Array.isArray(localStorage[foldersKey('projects')])
      ? localStorage[foldersKey('projects')] as SubFolder[]
      : subFolders;
    const folders = [{ id: '', label: 'Root' }, ...folderList];
    const mediaFiles: { url: string; path: string }[] = [];
    const seen = new Set<string>();
    const cloudFolders: Record<string, CloudFile[]> = {};

    for (const folder of folders) {
      const cloudFolder = folder.id
        ? `my-girls/storage/projects/${folder.id}`
        : 'my-girls/storage/projects';
      const cloudFiles = await listCloudinaryImages(cloudFolder).catch(() => []);
      const cachedKey = filesKey('projects', folder.id || undefined);
      const cachedRaw = await AsyncStorage.getItem(cachedKey).catch(() => null);
      let cachedFiles: CloudFile[] = [];
      try { cachedFiles = cachedRaw ? JSON.parse(cachedRaw) : []; } catch {}
      const merged = [
        ...cloudFiles,
        ...cachedFiles.filter(c => !cloudFiles.some(f => f.public_id === c.public_id)),
      ];
      cloudFolders[folder.id || 'root'] = merged;

      merged.forEach((file, index) => {
        const uniqueId = `${folder.id}:${file.public_id}`;
        if (seen.has(uniqueId) || !file.url) return;
        seen.add(uniqueId);
        const folderPart = folder.id ? backupPathPart(folder.id) : 'Root';
        mediaFiles.push({
          url: file.url,
          path: `Projects/${folderPart}/${fileNameForBackup(file, index)}`,
        });
      });
    }

    return {
      projectData: {
        storageKeys: localStorage,
        cloudFolders,
        source: 'existing Projects gallery storage',
        exportedAt: new Date().toISOString(),
      },
      mediaFiles,
    };
  };

  const discardPendingBackup = async () => {
    cancelRequestedRef.current = true;
    await clearBackupUploadState(true).catch(() => {});
    pendingBackupRef.current = null;
    lastBackupNoticeRef.current = '';
    finalizingBackupRef.current = null;
    setBackingUp(false);
    setBackupStep('');
    setBackupZipReady(false);
    setBackupZipProgress(0);
    setBackupApkReady(false);
    setBackupProjectDataReady(false);
    setBackupUploadProgress(0);
  };

  const showBackupFailure = (error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error || 'Unknown backup error');
    const zipIsAvailable = Boolean(pendingBackupRef.current);
    setBackingUp(false);
    setBackupStep('');
    setBackupZipReady(zipIsAvailable);
    setBackupUploadProgress(0);
    Alert.alert(
      'Backup failed',
      `Reason:\n${reason}\n\n${zipIsAvailable
        ? 'ZIP பாதுகாப்பாக வைக்கப்பட்டுள்ளது. Retry செய்யலாம்.'
        : 'ZIP உருவாக்கம் முடியவில்லை; Retry செய்து மீண்டும் முயற்சிக்கவும்.'}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Retry', onPress: () => setTimeout(() => runProjectBackupRef.current(), 0) },
      ],
    );
  };

  const pendingFromNativeState = (state: NativeBackupUploadState): PendingBackup => {
    let backupInfo: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(state.backupInfoJson || '{}');
      if (parsed && typeof parsed === 'object') backupInfo = parsed;
    } catch {}
    return {
      zipPath: state.filePath,
      outputName: state.outputName || 'MyDreamWoman_FullBackup.zip',
      sizeBytes: Number(state.totalBytes || 0),
      backupInfo,
      uploaded: state.url && state.public_id ? { url: state.url, public_id: state.public_id } : undefined,
    };
  };

  const finalizeCompletedBackup = async (pending: PendingBackup, state: NativeBackupUploadState) => {
    const uploaded = pending.uploaded ?? (state.url && state.public_id
      ? { url: state.url, public_id: state.public_id }
      : undefined);
    if (!uploaded) {
      showBackupFailure(new Error('Cloudinary completed the upload without returning the backup URL.'));
      return;
    }
    const finalizationKey = state.uploadId || uploaded.public_id;
    if (finalizingBackupRef.current === finalizationKey) return;
    finalizingBackupRef.current = finalizationKey;
    setBackingUp(true);
    setBackupZipReady(true);
    setBackupUploadProgress(100);
    setBackupStep('Saving backup record...');
    try {
      const oldHistory = await getCloudinaryMeta('project_backups_v1').catch(() => null);
      const history = Array.isArray(oldHistory) ? oldHistory : [];
      const record = {
        ...pending.backupInfo,
        fileName: pending.outputName,
        url: uploaded.url,
        public_id: uploaded.public_id,
        sizeBytes: pending.sizeBytes,
      };
      await setCloudinaryMeta('project_backups_v1', [...history, record].slice(-25));
      setBackups(prev => [
        { ...record, created_at: String(record.backupDate || new Date().toISOString()), bytes: pending.sizeBytes },
        ...prev.filter(item => item.public_id !== uploaded.public_id),
      ]);
      let driveSaved = false;
      try {
        setBackupStep('Uploading backup to Google Drive...');
        const driveFile = await uploadBackupToGoogleDrive(pending.zipPath, pending.outputName, setBackupUploadProgress);
        setDriveBackups(prev => [driveFile, ...prev.filter(file => file.id !== driveFile.id)]);
        setDriveError('');
        driveSaved = true;
      } catch (driveError) {
        setDriveError(driveError instanceof Error ? driveError.message : 'Google Drive upload failed');
      }
      await clearBackupUploadState(true);
      pendingBackupRef.current = null;
      lastBackupNoticeRef.current = '';
      setBackupStep('Backup completed');
      Alert.alert(
        'Backup completed',
        `${pending.outputName}\n\nAPK + Projects data + ${String(pending.backupInfo['mediaCount'] ?? 0)} media file(s) Cloudinary-ல் save ஆச்சு.` +
        (driveSaved ? '\nGoogle Drive-லும் save ஆச்சு.' : '\nGoogle Drive upload ஆகவில்லை; Cloudinary backup பாதுகாப்பாக உள்ளது.'),
      );
    } catch (error) {
      showBackupFailure(error);
    } finally {
      finalizingBackupRef.current = null;
      setBackingUp(false);
      setBackupStep('');
      setBackupZipReady(false);
      setBackupUploadProgress(0);
    }
  };

  const startOrResumePendingBackup = async (pending: PendingBackup, state?: NativeBackupUploadState | null) => {
    lastBackupNoticeRef.current = '';
    cancelRequestedRef.current = false;
    setBackingUp(true);
    setBackupZipReady(true);
    setBackupZipProgress(100);
    setBackupApkReady(true);
    setBackupProjectDataReady(true);
    const currentProgress = state && state.totalBytes > 0
      ? Math.round((state.uploadedBytes / state.totalBytes) * 100)
      : 0;
    setBackupUploadProgress(Math.min(100, Math.max(0, currentProgress)));
    setBackupStep(`Uploading Backup... ${currentProgress}%`);
    await startBackupUpload({
      filePath: pending.zipPath,
      outputName: pending.outputName,
      cloudName: CLOUDINARY_UPLOAD_CLOUD,
      uploadPreset: CLOUDINARY_UPLOAD_PRESET,
      folder: `${PROJECTS_ROOT}/Backup`,
      mimeType: 'application/zip',
      sizeBytes: pending.sizeBytes,
      backupInfoJson: JSON.stringify(pending.backupInfo),
    });
  };

  const syncBackupUploadState = useCallback(async () => {
    if (albumKey !== 'projects') return;
    const state = await getBackupUploadState().catch(() => null);
    if (!state || !state.status) return;

    let pending = pendingBackupRef.current;
    if (!pending && state.filePath) {
      pending = pendingFromNativeState(state);
      pendingBackupRef.current = pending;
    }
    if (!pending) return;

    const total = Number(state.totalBytes || pending.sizeBytes || 0);
    const uploaded = Number(state.uploadedBytes || 0);
    const percent = total > 0 ? Math.min(100, Math.round((uploaded / total) * 100)) : 0;
    setBackupZipReady(true);
    setBackupZipProgress(100);
    setBackupApkReady(true);
    setBackupProjectDataReady(true);
    setBackupUploadProgress(percent);

    if (state.status === 'starting' || state.status === 'uploading') {
      if (cancelRequestedRef.current) {
        setBackingUp(false);
        setBackupStep('Backup paused by user');
        return;
      }
      setBackingUp(true);
      setBackupStep(`Uploading Backup... ${percent}%`);
      return;
    }

    if (state.status === 'completed') {
      pending.uploaded = state.url && state.public_id ? { url: state.url, public_id: state.public_id } : pending.uploaded;
      await finalizeCompletedBackup(pending, state);
      return;
    }

    if (state.status === 'failed' || state.status === 'paused') {
      setBackingUp(false);
      setBackupStep('');
      if (cancelRequestedRef.current && state.status === 'paused') {
        lastBackupNoticeRef.current = `${state.uploadId}:${state.status}:${state.error || ''}:${state.uploadedBytes}`;
        return;
      }
      const noticeKey = `${state.uploadId}:${state.status}:${state.error || ''}:${state.uploadedBytes}`;
      if (lastBackupNoticeRef.current === noticeKey) return;
      lastBackupNoticeRef.current = noticeKey;
      Alert.alert(
        state.status === 'paused' ? 'Backup paused' : 'Backup upload failed',
        `Reason:\n${state.error || 'Upload stopped unexpectedly'}\n\n${percent}% வரை upload ஆனது. ZIP பாதுகாப்பாக உள்ளது.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Retry', onPress: () => setTimeout(() => runProjectBackupRef.current(), 0) },
        ],
      );
    }
  }, [albumKey]);

  const cancelProjectBackup = () => {
    if (!backingUp || !backupZipReady || !backupStep.startsWith('Uploading Backup')) return;
    Alert.alert(
      'Cancel Backup Upload?',
      'இதுவரை upload ஆன ZIP பாதுகாப்பாக இருக்கும். பின்னர் Backup அழுத்தி இதே இடத்திலிருந்து Resume செய்யலாம்.',
      [
        { text: 'Keep Uploading', style: 'cancel' },
        {
          text: 'Cancel Backup',
          style: 'destructive',
          onPress: async () => {
            cancelRequestedRef.current = true;
            try {
              await cancelBackupUpload();
              await discardPendingBackup();
              Alert.alert(
                'Backup Cancelled',
                'இந்த backup முழுமையாக cancel செய்யப்பட்டது. புதிய Backup அழுத்தினால் fresh upload தொடங்கும்.',
                [{ text: 'OK', style: 'cancel' }],
              );
            } catch (error) {
              cancelRequestedRef.current = false;
              const reason = error instanceof Error ? error.message : String(error || 'Unknown cancel error');
              Alert.alert('Cancel failed', reason);
            }
          },
        },
      ],
    );
  };

  const runProjectBackup = async () => {
    if (albumKey !== 'projects' || backingUp) return;
    cancelRequestedRef.current = false;
    const nativeState = await getBackupUploadState().catch(() => null);
    let pending = pendingBackupRef.current;

    if (!pending && nativeState?.filePath && nativeState.status !== 'idle') {
      pending = pendingFromNativeState(nativeState);
      pendingBackupRef.current = pending;
    }
    if (pending) {
      if (nativeState?.status === 'completed') {
        await finalizeCompletedBackup(pending, nativeState);
      } else {
        try {
          await startOrResumePendingBackup(pending, nativeState);
        } catch (error) {
          showBackupFailure(error);
        }
      }
      return;
    }

    setBackingUp(true);
    setBackupStep('Creating Backup...');
    setBackupZipReady(false);
    setBackupZipProgress(0);
    setBackupApkReady(false);
    setBackupProjectDataReady(false);
    setBackupUploadProgress(0);
    try {
      const apkInfo = await getInstalledApkInfo();
      setBackupApkReady(true);
      setBackupStep('Collecting Projects data...');
      const collected = await collectProjectBackup();
      setBackupProjectDataReady(true);
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
      const outputName = `MyDreamWoman_FullBackup_${stamp}.zip`;
      const backupInfo = {
        appName: 'My Dream Women',
        packageName: apkInfo.packageName,
        version: apkInfo.versionName,
        buildNumber: apkInfo.versionCode,
        backupDate: new Date().toISOString(),
        backupType: 'full',
        apkFormat: 'single-apk',
        mediaCount: collected.mediaFiles.length,
      };

      setBackupStep('Creating ZIP...');
      const zip = await createBackupZip({
        outputName,
        backupInfoJson: JSON.stringify(backupInfo, null, 2),
        projectDataJson: JSON.stringify(collected.projectData, null, 2),
        mediaFilesJson: JSON.stringify(collected.mediaFiles),
      });
      setBackupZipProgress(100);
      pending = {
        zipPath: zip.path,
        outputName,
        sizeBytes: zip.sizeBytes,
        backupInfo,
      };
      pendingBackupRef.current = pending;
      await startOrResumePendingBackup(pending, null);
    } catch (error) {
      showBackupFailure(error);
    }
  };

  const confirmProjectBackup = () => {
    if (albumKey !== 'projects' || backingUp) return;
    Alert.alert(
      'Backup Projects?',
      'இதில் சேரும்:\n✓ Current installed App APK\n✓ Projects folder structure\n✓ Project files/data\n✓ BackupInfo.json',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Backup', onPress: runProjectBackup },
      ],
    );
  };

  runProjectBackupRef.current = runProjectBackup;

  useEffect(() => {
    if (albumKey !== 'projects') return;
    let active = true;
    const subscription = addBackupUploadListener(() => {
      if (active) syncBackupUploadState();
    });
    const poll = () => { if (active) syncBackupUploadState(); };
    poll();
    const timer = setInterval(poll, 1000);
    return () => {
      active = false;
      subscription.remove();
      clearInterval(timer);
    };
  }, [albumKey, syncBackupUploadState]);

  // ── Upload selected MediaLibrary assets ─────────────────────────
  const doMediaUpload = async (mode: 'copy' | 'cut') => {
    const selected = phoneAssets.filter(a => pickerSel.has(a.id));
    if (!selected.length) return;

    const total = selected.length;
    setUploading(true);
    setUploadProgress(0);
    setUploadTotal(total);

    const folder = currentFolder
      ? `my-girls/storage/${albumKey}/${currentFolder.id}`
      : `my-girls/storage/${albumKey}`;

    const uploaded: { cloudFile: CloudFile; asset: MediaLibrary.Asset }[] = [];
    const failures: { name: string; reason: string }[] = [];

    // Lazy-import expo-file-system/legacy for content:// → file:// cache copy
    const Legacy = await import('expo-file-system/legacy').catch(() => null as any);
    const cacheDir = Legacy?.cacheDirectory || '';

    for (let i = 0; i < selected.length; i++) {
      const asset = selected[i];
      const fname = asset.filename || `file_${i + 1}`;
      let cachedTmp: string | null = null;
      try {
        // getAssetInfoAsync fails for screenshots/Chrome downloads (ExifInterface restricted)
        // Fall back to basic asset URI to avoid blocking the upload
        let localUri = asset.uri;
        try {
          const info = await MediaLibrary.getAssetInfoAsync(asset);
          localUri = info.localUri ?? info.uri ?? asset.uri;
        } catch {
          localUri = asset.uri;
        }
        const srcUri = localUri;
        if (!srcUri) throw new Error('URI கிடைக்கல');
        const mime   = asset.mediaType === 'video' ? 'video/mp4' : 'image/jpeg';

        // HMOS fix: copy content:// → file:// in app cache so upload works reliably
        let uploadUri = srcUri;
        if (Legacy && cacheDir && (srcUri.startsWith('content://') || srcUri.startsWith('ph://'))) {
          const ext = asset.mediaType === 'video' ? 'mp4' : 'jpg';
          cachedTmp = `${cacheDir}upload_${Date.now()}_${i}.${ext}`;
          try {
            await Legacy.copyAsync({ from: srcUri, to: cachedTmp });
            uploadUri = cachedTmp;
          } catch (copyErr: any) {
            // copy failed — fall back to original URI (upload may still try)
            console.warn('Cache copy failed, using original URI:', copyErr?.message);
            cachedTmp = null;
          }
        }

        const result = await uploadUriToCloudinary(uploadUri, mime, folder);
        uploaded.push({ cloudFile: { url: result.url, public_id: result.public_id, isVideo: asset.mediaType === 'video' }, asset });
        trackCloudinaryUpload(folder, result.public_id, result.url).catch(() => {});
      } catch (e: any) {
        const reason = (e?.message || String(e) || 'unknown').slice(0, 120);
        failures.push({ name: fname, reason });
        console.warn(`Upload failed for asset ${i} (${fname}):`, reason);
      } finally {
        if (cachedTmp && Legacy) {
          try { await Legacy.deleteAsync(cachedTmp, { idempotent: true }); } catch {}
        }
      }
      setUploadProgress(i + 1);
    }

    // Save to local cache + update screen
    if (uploaded.length > 0) {
      const key = filesKey(albumKey, currentFolder?.id);
      const existing = await AsyncStorage.getItem(key).catch(() => null);
      const prev: CloudFile[] = existing ? JSON.parse(existing) : [];
      const existingIds = new Set(prev.map(f => f.public_id));
      const newOnes = uploaded.map(u => u.cloudFile).filter(f => !existingIds.has(f.public_id));
      const updated = [...newOnes, ...prev];
      await AsyncStorage.setItem(key, JSON.stringify(updated));
      setFiles(updated);
    }

    // Cut: delete from phone
    let cutDeleteFailed = false;
    if (mode === 'cut' && uploaded.length > 0) {
      try {
        // deleteAssetsAsync resolves to a boolean — on Android 11+, if the user
        // dismisses the system delete-confirmation dialog, it resolves to
        // `false` instead of throwing. We must check this, not just await it.
        const deleted = await MediaLibrary.deleteAssetsAsync(uploaded.map(u => u.asset));
        if (!deleted) {
          cutDeleteFailed = true;
        }
      } catch {
        // MediaLibrary deletion can fail if the system confirmation is dismissed.
        cutDeleteFailed = true;
      }
      if (cutDeleteFailed) {
        Alert.alert(
          'Delete பண்ண முடியல',
          'Upload ஆச்சு ஆனா phone-ல் delete ஆகல. Delete confirm popup-ல "Allow" press பண்ணி மீண்டும் முயற்சி செய்யுங்கள்.',
        );
      }
    }

    setUploading(false);
    setUploadProgress(0);
    setUploadTotal(0);
    setPickerSel(new Set());

    const reasonsText = failures.length
      ? '\n\nFail reasons:\n' + failures.slice(0, 3).map(f => `• ${f.name}: ${f.reason}`).join('\n')
      : '';
    if (uploaded.length === 0 && total > 0) {
      Alert.alert('Upload பிழை', `0/${total} files saved.` + reasonsText);
    } else if (!(mode === 'cut')) {
      Alert.alert(
        failures.length ? 'Partial Upload' : 'Upload ஆச்சு!',
        `${uploaded.length}/${total} files cloud-ல் save ஆச்சு.` + reasonsText,
      );
    } else if (uploaded.length > 0 && !cutDeleteFailed) {
      Alert.alert(
        failures.length ? 'Partial Cut' : 'Cut & Upload ஆச்சு!',
        `${uploaded.length}/${total} files cloud-ல் save ஆச்சு, phone-ல் delete ஆச்சு.` + reasonsText,
      );
    } else if (uploaded.length > 0 && cutDeleteFailed) {
      Alert.alert(
        'Upload ஆச்சு, ஆனா Delete ஆகல',
        `${uploaded.length}/${total} files cloud-ல் save ஆச்சு. Phone-ல் இன்னும் இருக்கும்.` + reasonsText,
      );
    }
  };

  // ── New cloud sub-folder ─────────────────────────────────────────
  const confirmNewFolder = async () => {
    const name = folderName.trim();
    if (!name) { Alert.alert('பிழை', 'Folder பெயர் உள்ளிடுங்க'); return; }
    const id = name.toLowerCase().replace(/\s+/g, '_') + '_' + Date.now();
    const folderPath = cloudFolderFor(albumKey, id);
    const cloudCreated = await createCloudinaryFolder(folderPath);
    const updated = [...subFolders, { id, label: name }];
    setSubFolders(updated);
    await AsyncStorage.setItem(foldersKey(albumKey), JSON.stringify(updated));
    setCloudinaryMeta(`gallery_folders_${albumKey}`, updated).catch(() => {}); // cloud backup
    setFolderDialog(false);
    setFolderName('');
    Alert.alert(
      cloudCreated ? 'Folder created' : 'Folder saved locally',
      cloudCreated
        ? `"${name}" folder Cloudinary-ல் உருவாக்கப்பட்டது!`
        : `"${name}" folder app-ல் save ஆச்சு, ஆனால் Cloudinary folder உருவாகவில்லை. Server credentials check பண்ணுங்க.`,
    );
  };

  // ── Save & Delete cloud files (single + multi-select) ────────────
  const exitCloudSel = () => {
    setCloudSelMode(false);
    setCloudSelIds(new Set());
  };

  const toggleCloudSelectAll = () => {
    if (files.length === 0) return;
    if (cloudSelIds.size >= files.length) {
      setCloudSelIds(new Set());
    } else {
      setCloudSelIds(new Set(files.map(f => f.public_id)));
    }
  };

  const inferMimeType = (ext: string) => {
    switch (ext.toLowerCase()) {
      case 'pdf': return 'application/pdf';
      case 'zip': return 'application/zip';
      case 'txt': return 'text/plain';
      case 'json': return 'application/json';
      case 'mp3': return 'audio/mpeg';
      case 'm4a': return 'audio/mp4';
      case 'wav': return 'audio/wav';
      case 'mp4': return 'video/mp4';
      case 'png': return 'image/png';
      case 'webp': return 'image/webp';
      default: return 'application/octet-stream';
    }
  };

  const saveOneCloudFile = async (
    file: CloudFile,
    index: number,
    safDirRef: { uri: string | null },
  ): Promise<'gallery' | 'folder' | 'web'> => {
    const urlClean = file.url.split('?')[0];
    const defaultExt = file.isVideo ? 'mp4' : file.isRaw ? 'bin' : 'jpg';
    const rawExt = file.format || urlClean.match(/\.([a-z0-9]{2,6})$/i)?.[1] || defaultExt;
    const ext = rawExt.toLowerCase().replace(/[^a-z0-9]/g, '') || defaultExt;

    if (Platform.OS === 'web') {
      await Linking.openURL(file.url);
      return 'web';
    }

    const Legacy = await import('expo-file-system/legacy');
    const tmpUri = `${Legacy.cacheDirectory}cloud_save_${Date.now()}_${index}.${ext}`;
    const { uri } = await Legacy.downloadAsync(file.url, tmpUri);
    try {
      if (!file.isRaw) {
        await MediaLibrary.saveToLibraryAsync(uri);
        return 'gallery';
      }
      if (!safDirRef.uri) {
        const perm = await Legacy.StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (!perm.granted || !perm.directoryUri) {
          throw new Error('Folder permission cancelled');
        }
        safDirRef.uri = perm.directoryUri;
      }
      const rawName = (file.fileName || file.public_id.split('/').pop() || `file_${Date.now()}`).replace(/[/\\]/g, '_');
      const finalName = rawName.includes('.') ? rawName : `${rawName}.${ext}`;
      const base64 = await Legacy.readAsStringAsync(uri, { encoding: Legacy.EncodingType.Base64 });
      const destUri = await Legacy.StorageAccessFramework.createFileAsync(
        safDirRef.uri,
        finalName,
        inferMimeType(ext),
      );
      await Legacy.writeAsStringAsync(destUri, base64, { encoding: Legacy.EncodingType.Base64 });
      return 'folder';
    } finally {
      Legacy.deleteAsync(uri, { idempotent: true }).catch(() => {});
    }
  };

  const handleSaveSingleCloudFile = async (file: CloudFile) => {
    if (savingCloud) return;
    if (!file.isRaw) {
      const perm = await requestPhotoVideoPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission இல்லை', 'Settings → Apps → My Girls → Permissions → Files & Media → Allow all');
        return;
      }
    }
    setSavingCloud(true);
    try {
      const target = await saveOneCloudFile(file, 0, { uri: null });
      if (target === 'gallery') {
        Alert.alert('Saved!', file.isVideo ? 'Video Gallery-ல் save ஆச்சு!' : 'Photo Gallery-ல் save ஆச்சு!');
      } else if (target === 'folder') {
        Alert.alert('Saved!', 'File உங்கள் phone folder-ல் save ஆச்சு!');
      }
    } catch (e: any) {
      if (e?.message !== 'Folder permission cancelled') {
        Alert.alert('Error', 'Save பண்ண முடியல: ' + (e?.message || 'Unknown error'));
      }
    } finally {
      setSavingCloud(false);
    }
  };

  const saveCloudSelected = async () => {
    if (savingCloud || cloudSelIds.size === 0) return;
    const targets = files.filter(f => cloudSelIds.has(f.public_id));
    if (targets.length === 0) return;

    const needsMediaPerm = targets.some(f => !f.isRaw);
    if (needsMediaPerm) {
      const perm = await requestPhotoVideoPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission இல்லை', 'Settings → Apps → My Girls → Permissions → Files & Media → Allow all');
        return;
      }
    }

    setSavingCloud(true);
    setCloudSaveProgress({ done: 0, total: targets.length });
    const safDirRef: { uri: string | null } = { uri: null };
    let saved = 0;
    let failed = 0;
    try {
      for (let i = 0; i < targets.length; i++) {
        try {
          await saveOneCloudFile(targets[i], i, safDirRef);
          saved++;
        } catch (e: any) {
          if (e?.message === 'Folder permission cancelled') {
            break;
          }
          failed++;
        }
        setCloudSaveProgress({ done: i + 1, total: targets.length });
      }
      exitCloudSel();
      if (saved > 0 && failed === 0) {
        Alert.alert('Saved!', `${saved} files phone-ல் save ஆச்சு!`);
      } else if (saved > 0) {
        Alert.alert('Partial Save', `${saved}/${targets.length} files save ஆச்சு. ${failed} fail ஆச்சு.`);
      } else if (failed > 0) {
        Alert.alert('Error', 'Selected files save பண்ண முடியல.');
      }
    } finally {
      setSavingCloud(false);
      setCloudSaveProgress({ done: 0, total: 0 });
    }
  };

  const removeCloudIds = async (ids: string[]) => {
    for (const id of ids) { try { await deleteFromCloudinary(id); } catch {} }
    const key = filesKey(albumKey, currentFolder?.id);
    const idSet = new Set(ids);
    setFiles(prev => {
      const updated = prev.filter(f => !idSet.has(f.public_id));
      AsyncStorage.setItem(key, JSON.stringify(updated)).catch(() => {});
      return updated;
    });
  };

  const deleteCloudSelected = async () => {
    const ids = [...cloudSelIds];
    exitCloudSel();
    await removeCloudIds(ids);
  };

  const confirmDeleteCloudSelected = () => {
    if (cloudSelIds.size === 0) return;
    Alert.alert(
      'Delete?',
      `${cloudSelIds.size} files Cloud-ல் இருந்து நிரந்தரமாக delete ஆகும். தொடரவா?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => { deleteCloudSelected(); } },
      ],
    );
  };

  const deleteSingleCloudFile = (file: CloudFile) => {
    Alert.alert(
      'Delete?',
      'இந்த file Cloud-ல் இருந்து நிரந்தரமாக delete ஆகும்.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setFullView(null);
            await removeCloudIds([file.public_id]);
          },
        },
      ],
    );
  };

  // ─────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────
  const headerTitle = depth === 1 && currentFolder
    ? currentFolder.label
    : isChatSelectMode ? 'Select Photo / Video' : meta.label;

  return (
    <SafeAreaView style={s.safe} edges={['bottom']}>
      <StatusBar translucent backgroundColor="transparent" barStyle="light-content" />
      <Stack.Screen options={{ headerShown: false }} />

      {/* Header */}
      <View style={[s.header, { backgroundColor: ct.surface, paddingTop: insets.top + 14 }]}>
        <TouchableOpacity onPress={depth === 1 ? goUp : () => router.back()} style={s.backBtn}>
          <MaterialCommunityIcons name="chevron-left" size={24} color={ct.cyan} />
          <Text style={s.backTxt}>Back</Text>
        </TouchableOpacity>
        <Text style={s.headerTitle} numberOfLines={1}>{headerTitle}</Text>
        {cloudSelMode
          ? <TouchableOpacity onPress={() => { setCloudSelMode(false); setCloudSelIds(new Set()); }} style={s.backBtn}>
              <MaterialCommunityIcons name="close" size={22} color={ct.gold} />
            </TouchableOpacity>
          : <View style={{ width: 60 }} />}
      </View>

      {!isChatSelectMode && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.breadcrumbs}>
          <TouchableOpacity onPress={() => router.replace('/')} style={s.breadcrumbItem}>
            <MaterialCommunityIcons name="home-outline" size={16} color={ct.cyan} />
            <Text style={s.breadcrumbText}>Home</Text>
          </TouchableOpacity>
          <MaterialCommunityIcons name="chevron-right" size={17} color={ct.gold} />
          <TouchableOpacity disabled={depth === 0} onPress={goUp} style={s.breadcrumbItem}>
            <Text style={[s.breadcrumbText, depth === 0 && s.breadcrumbCurrent]}>{meta.label}</Text>
          </TouchableOpacity>
          {depth === 1 && currentFolder && (
            <>
              <MaterialCommunityIcons name="chevron-right" size={17} color={ct.gold} />
              <Text style={[s.breadcrumbText, s.breadcrumbCurrent]} numberOfLines={1}>{currentFolder.label}</Text>
            </>
          )}
        </ScrollView>
      )}

      {/* Upload progress */}
      {uploading && (
        <View style={s.uploadBar}>
          {backupFileUploadProgress !== null ? (
            <>
              <Text style={s.uploadBarTxt}>Backup Uploading... {backupFileUploadProgress}%</Text>
              <View style={s.backupFileBarBg}>
                <View style={[s.backupFileBarFill, { width: `${backupFileUploadProgress}%` as any }]} />
              </View>
            </>
          ) : (
            <>
              <ActivityIndicator color={ct.text} size="small" />
              <Text style={s.uploadBarTxt}>Upload பண்றேன்... {uploadProgress}/{uploadTotal}</Text>
            </>
          )}
        </View>
      )}
      {backingUp && (
        <View style={s.backupProgressCard}>
          <Text style={s.backupProgressTitle}>Creating Backup</Text>
          <Text style={s.backupProgressRow}>APK <Text style={backupApkReady ? s.backupDone : s.backupProgressValue}>{backupApkReady ? '✓' : '...'}</Text></Text>
          <Text style={s.backupProgressRow}>Project Data <Text style={backupProjectDataReady ? s.backupDone : s.backupProgressValue}>{backupProjectDataReady ? '✓' : '...'}</Text></Text>
          <Text style={s.backupProgressRow}>Creating ZIP <Text style={s.backupProgressValue}>{backupZipReady ? '100%' : `${backupZipProgress}%`}</Text></Text>
          <Text style={s.backupProgressRow}>Uploading Backup <Text style={s.backupProgressValue}>{backupZipReady ? `${backupUploadProgress}%` : '0%'}</Text></Text>
          <View style={s.backupBarBg}>
            <View style={[s.backupBarFill, { width: `${backupZipReady ? 50 + Math.round(backupUploadProgress * 0.5) : Math.round(backupZipProgress * 0.5)}%` as any }]} />
          </View>
          {!!backupStep && <Text style={s.backupProgressHint}>{backupStep}</Text>}
          {backupZipReady && backupStep.startsWith('Uploading Backup') && (
            <TouchableOpacity style={s.backupCancelBtn} onPress={cancelProjectBackup}>
              <MaterialCommunityIcons name="close" size={16} color={ct.text} />
              <Text style={s.backupCancelTxt}>Cancel Backup</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Cloud selection bar */}
      {cloudSelMode && (
        <View style={s.selBar}>
          <TouchableOpacity onPress={exitCloudSel}>
            <MaterialCommunityIcons name="close" size={20} color={ct.muted} />
          </TouchableOpacity>
          <Text style={s.selCount}>
            {savingCloud && cloudSaveProgress.total > 0
              ? `Saving ${cloudSaveProgress.done}/${cloudSaveProgress.total}...`
              : `${cloudSelIds.size}/${files.length} selected`}
          </Text>
          <TouchableOpacity style={s.selAllBtn} onPress={toggleCloudSelectAll} disabled={savingCloud}>
            <Text style={s.selAllTxt}>{cloudSelIds.size >= files.length ? 'Clear' : 'All'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.selSaveBtn, (cloudSelIds.size === 0 || savingCloud) && { opacity: 0.45 }]}
            onPress={saveCloudSelected}
            disabled={cloudSelIds.size === 0 || savingCloud}
          >
            <MaterialCommunityIcons name="download-outline" size={17} color={ct.background} />
            <Text style={s.selSaveTxt}>{savingCloud ? 'Saving...' : 'Save'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.selDelBtn, (cloudSelIds.size === 0 || savingCloud) && { opacity: 0.45 }]}
            onPress={confirmDeleteCloudSelected}
            disabled={cloudSelIds.size === 0 || savingCloud}
          >
            <MaterialCommunityIcons name="delete-outline" size={17} color={ct.text} />
            <Text style={s.selDelTxt}>Delete</Text>
          </TouchableOpacity>
        </View>
      )}

      <ScrollView style={{ flex: 1, backgroundColor: ct.background }} contentContainerStyle={{ paddingBottom: 24 }}>

        {/* Action buttons */}
        {!isChatSelectMode && (
          <View style={s.actionRow}>
            <TouchableOpacity
              style={s.uploadBtn}
              onPress={albumKey === 'icons'
                ? pickIconWithCrop
                : albumKey === 'projects'
                ? pickProjectDocuments
                : openFolderBrowser}
              disabled={uploading || backingUp}
            >
              <View style={s.actionContent}>
                <MaterialCommunityIcons name={albumKey === 'icons' ? 'crop-square' : 'cloud-upload-outline'} size={20} color={ct.background} />
                <Text style={s.uploadBtnTxt}>{albumKey === 'icons' ? 'Icon Upload (1:1)' : 'Upload'}</Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity style={s.newFolderBtn} disabled={uploading || backingUp} onPress={() => { setFolderName(''); setFolderDialog(true); }}>
              <View style={s.actionContent}>
                <MaterialCommunityIcons name="folder-plus-outline" size={20} color="#38BDF8" />
                <Text style={s.newFolderTxt}>New Folder</Text>
              </View>
            </TouchableOpacity>
            {files.length > 0 && (
              <TouchableOpacity
                style={s.selectBtn}
                disabled={uploading || backingUp || savingCloud}
                onPress={() => cloudSelMode ? exitCloudSel() : setCloudSelMode(true)}
              >
                <View style={s.actionContent}>
                  <MaterialCommunityIcons name={cloudSelMode ? 'close-circle-outline' : 'checkbox-multiple-marked-outline'} size={19} color={ct.cyan} />
                  <Text style={s.selectBtnTxt}>{cloudSelMode ? 'Cancel' : 'Select'}</Text>
                </View>
              </TouchableOpacity>
            )}
            {albumKey === 'projects' && depth === 0 && (
              <TouchableOpacity style={s.backupBtn} disabled={uploading || backingUp} onPress={confirmProjectBackup}>
                <View style={s.actionContent}>
                  <MaterialCommunityIcons name="content-save-outline" size={20} color="#FFFFFF" />
                  <Text style={s.backupBtnTxt}>Backup</Text>
                </View>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Sub-folders */}
        {depth === 0 && subFolders.length > 0 && (
          <View style={s.foldersRow}>
            {subFolders.map(folder => (
              <TouchableOpacity key={folder.id} style={s.folderChip} onPress={() => goIntoFolder(folder)}>
                <MaterialCommunityIcons name="folder-outline" size={18} color={ct.cyan} />
                <Text style={s.folderChipLabel} numberOfLines={1}>{folder.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {albumKey === 'projects' && depth === 0 && (
          <View style={s.backupsSection}>
            <View style={s.backupsHeader}>
              <View style={s.backupTitleRow}>
                <MaterialCommunityIcons name="cloud-outline" size={18} color={ct.cyan} />
                <Text style={s.backupsTitle}>Cloudinary backups</Text>
              </View>
              <Text style={s.backupsCount}>{backups.length}</Text>
            </View>
            {backups.map(backup => {
              const size = backup.sizeBytes ?? backup.bytes;
              const sizeText = typeof size === 'number' && size > 0
                ? `${(size / (1024 * 1024)).toFixed(1)} MB`
                : 'ZIP backup';
              const date = backup.backupDate || backup.created_at;
              return (
                <TouchableOpacity
                  key={backup.public_id}
                  style={s.backupFileRow}
                  onPress={() => Linking.openURL(backup.url).catch(() => Alert.alert('Download error', 'Backup open ஆகவில்லை'))}
                >
                  <Text style={s.backupFileIcon}>ZIP</Text>
                  <View style={s.backupFileInfo}>
                    <Text style={s.backupFileName} numberOfLines={1}>{backup.fileName}</Text>
                    <Text style={s.backupFileMeta}>{date ? new Date(date).toLocaleString('en-IN') : 'Cloudinary backup'} · {sizeText}</Text>
                  </View>
                  <Text style={s.backupDownload}>↓</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {albumKey === 'projects' && depth === 0 && (
          <View style={s.driveSection}>
            <View style={s.backupsHeader}>
              <View style={s.backupTitleRow}>
                <MaterialCommunityIcons name="folder-outline" size={18} color={ct.gold} />
                <Text style={s.backupsTitle}>Google Drive backups</Text>
              </View>
              <TouchableOpacity onPress={() => Linking.openURL(GOOGLE_DRIVE_BACKUP_FOLDER_URL).catch(() => Alert.alert('Open error', 'Google Drive folder திறக்கவில்லை'))}>
                <Text style={s.driveFolderLink}>Open folder ↗</Text>
              </TouchableOpacity>
            </View>
            <Text style={s.driveFolderPath}>APK backups இந்த Drive folder-ல் save ஆகும்</Text>
            {driveStatus?.connected && (
              <Text style={s.driveConnection}>✓ {driveStatus.authMode === 'oauth' ? 'OAuth' : 'Service Account'} · {driveStatus.accountEmail}
                {'\n'}{driveStatus.folderName} · upload access verified</Text>
            )}
            {driveLoading && <ActivityIndicator color={ct.cyan} size="small" />}
            {!driveLoading && driveBackups.length === 0 && (
              <Text style={s.driveHint}>
                {driveError || 'இந்த folder-ல் APK backup files இன்னும் இல்லை.'}
              </Text>
            )}
            {driveBackups.map(file => {
              const sizeText = file.sizeBytes > 0
                ? `${(file.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
                : 'Drive file';
              return (
                <TouchableOpacity
                  key={file.id}
                  style={s.backupFileRow}
                  onPress={() => Linking.openURL(file.webViewLink).catch(() => Alert.alert('Open error', 'Google Drive file திறக்கவில்லை'))}
                >
                  <Text style={s.driveFileIcon}>DRIVE</Text>
                  <View style={s.backupFileInfo}>
                    <Text style={s.backupFileName} numberOfLines={1}>{file.name}</Text>
                    <Text style={s.backupFileMeta}>
                      {file.modifiedTime ? new Date(file.modifiedTime).toLocaleString('en-IN') : 'Google Drive'} · {sizeText}
                    </Text>
                  </View>
                  <Text style={s.backupDownload}>↗</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* Cloud files grid */}
        {loading ? (
          <View style={s.center}>
            <ActivityIndicator color={ct.cyan} size="large" />
            <Text style={s.loadingTxt}>Cloud-ல் இருந்து load பண்றேன்...</Text>
          </View>
        ) : files.length === 0 ? (
          <View style={s.center}>
            <MaterialCommunityIcons name="image-multiple-outline" size={52} color={ct.cyan} />
            <Text style={s.emptyTxt}>
              {depth === 1 ? `${currentFolder?.label} empty` : `${meta.label} empty`}
              {'\n'}Upload பண்ணுங்க
            </Text>
          </View>
        ) : (
          <View style={s.grid}>
            {files.map(file => {
              const isSel = cloudSelIds.has(file.public_id);
              return (
                <TouchableOpacity key={file.public_id}
                  style={[s.thumb, isSel && s.thumbSel]}
                  onPress={() => cloudSelMode ? setCloudSelIds(prev => { const n = new Set(prev); n.has(file.public_id) ? n.delete(file.public_id) : n.add(file.public_id); return n; }) : setFullView(file)}
                  onLongPress={() => { setCloudSelMode(true); setCloudSelIds(new Set([file.public_id])); }}
                  activeOpacity={0.85}>
                  {file.isRaw
                    ? <View style={[s.thumbImg, s.rawThumb]}><MaterialCommunityIcons name="file-outline" size={24} color={ct.gold} /><Text style={s.rawFileType}>{(file.format || file.fileName?.split('.').pop() || 'FILE').toUpperCase().slice(0, 5)}</Text><Text style={s.rawFileLabel}>RAW FILE</Text></View>
                    : file.isVideo
                    ? <View style={[s.thumbImg, s.videoThumb]}><MaterialCommunityIcons name="play-circle-outline" size={38} color={ct.cyan} /></View>
                    : <Image source={{ uri: file.url }} style={s.thumbImg} resizeMode="cover" />}
                  {isSel && <View style={s.checkOverlay}><MaterialCommunityIcons name="check-circle" size={32} color={ct.cyan} /></View>}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* ── MODAL 1: Phone Albums browser ───────────────────────── */}
      <Modal visible={showAlbums} animationType="slide" onRequestClose={() => { setShowAlbums(false); if (isChatSelectMode) router.back(); }}>
        <SafeAreaView style={s.safe} edges={['bottom']}>
          <StatusBar translucent backgroundColor="transparent" barStyle="light-content" />
          <View style={[s.header, { backgroundColor: ct.surface, paddingTop: insets.top + 14 }]}>
            <TouchableOpacity onPress={() => { setShowAlbums(false); if (isChatSelectMode) router.back(); }} style={s.backBtn}>
              <MaterialCommunityIcons name="close" size={22} color={ct.gold} />
            </TouchableOpacity>
            <Text style={s.headerTitle}>{isChatSelectMode ? 'Choose a folder' : 'Phone Folders'}</Text>
            <View style={{ width: 60 }} />
          </View>
          {loadingAlbums ? (
            <View style={s.center}>
              <ActivityIndicator color={ct.cyan} size="large" />
              <Text style={s.loadingTxt}>Folders load பண்றேன்...</Text>
            </View>
          ) : (
            <FlatList
              data={phoneAlbums}
              keyExtractor={a => a.id}
              contentContainerStyle={{ paddingVertical: 8 }}
              renderItem={({ item }) => (
                <TouchableOpacity style={s.albumRow} onPress={() => openAlbumAssets(item)}>
                  <MaterialCommunityIcons name="folder-outline" size={26} color={ct.cyan} style={s.albumIcon} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.albumName}>{item.title}</Text>
                    <Text style={s.albumCount}>{item.assetCount ?? 0} files</Text>
                  </View>
                  <Text style={s.albumArrow}>›</Text>
                </TouchableOpacity>
              )}
              ItemSeparatorComponent={() => <View style={s.sep} />}
            ListEmptyComponent={
              <View style={s.center}>
                <MaterialCommunityIcons name="folder-search-outline" size={48} color={ct.gold} />
                <Text style={[s.emptyTxt, { paddingHorizontal: 24 }]}>
                  {'Folders கிடைக்கல.\n\nSettings → Apps → My Girls →\nPermissions → Files & Media → Allow all\n\nபிறகு App close செய்து மீண்டும் திறங்க.'}
                </Text>
                <TouchableOpacity
                  style={[s.doneBtn, { backgroundColor: ct.cyanDeep, marginTop: 24, minWidth: 140, paddingVertical: 12 }]}
                  onPress={() => { setShowAlbums(false); setTimeout(() => openFolderBrowser(), 400); }}
                >
                  <View style={s.actionContent}>
                    <MaterialCommunityIcons name="refresh" size={18} color={ct.text} />
                    <Text style={s.doneBtnTxt}>Retry</Text>
                  </View>
                </TouchableOpacity>
                {!isChatSelectMode && <TouchableOpacity
                  style={[s.doneBtn, { backgroundColor: ct.surfaceSoft, borderWidth: 1, borderColor: ct.line, marginTop: 12, minWidth: 140, paddingVertical: 12 }]}
                  onPress={async () => {
                    setShowAlbums(false);
                    setTimeout(async () => {
                      try {
                        const perm = await requestPhotoVideoPermissionsAsync();
                        if (!perm.granted) {
                          Alert.alert('Permission வேணும்', 'Gallery access allow பண்ணுங்க');
                          return;
                        }
                        const res = await ImagePicker.launchImageLibraryAsync({
                          mediaTypes: ImagePicker.MediaTypeOptions.All,
                          allowsMultipleSelection: true,
                          quality: 0.9,
                        });
                        if (!res.canceled && res.assets?.length) {
                          setUploading(true);
                          setUploadProgress(0);
                          setUploadTotal(res.assets.length);
                          const folder = currentFolder
                            ? `my-girls/storage/${albumKey}/${currentFolder.id}`
                            : `my-girls/storage/${albumKey}`;
                          const uploaded: CloudFile[] = [];
                          for (let i = 0; i < res.assets.length; i++) {
                            try {
                              const a = res.assets[i];
                              const mime = a.type?.startsWith('video') ? 'video/mp4' : 'image/jpeg';
                              const result = await uploadUriToCloudinary(a.uri, mime, folder);
                              uploaded.push({ url: result.url, public_id: result.public_id });
                            } catch {}
                            setUploadProgress(i + 1);
                          }
                          if (uploaded.length > 0) {
                            const key = filesKey(albumKey, currentFolder?.id);
                            const existing = await AsyncStorage.getItem(key).catch(() => null);
                            const prev: CloudFile[] = existing ? JSON.parse(existing) : [];
                            const updated = [...uploaded, ...prev.filter(f => !uploaded.some(u => u.public_id === f.public_id))];
                            await AsyncStorage.setItem(key, JSON.stringify(updated));
                            setFiles(updated);
                            Alert.alert('Upload ஆச்சு!', `${uploaded.length} file${uploaded.length > 1 ? 's' : ''} Cloud-ல் save ஆனது.`);
                          }
                          setUploading(false);
                        }
                      } catch (e: any) {
                        setUploading(false);
                        Alert.alert('பிழை', (e as any)?.message || 'Gallery திறக்கல');
                      }
                    }, 300);
                  }}
                >
                  <View style={s.actionContent}>
                    <MaterialCommunityIcons name="image-multiple-outline" size={18} color={ct.text} />
                    <Text style={s.doneBtnTxt}>Gallery திற</Text>
                  </View>
                </TouchableOpacity>}
              </View>
            }
          />
          )}
        </SafeAreaView>
      </Modal>

      {/* ── MODAL 2: Files in selected album ────────────────────── */}
      <Modal visible={showAssets} animationType="slide" onRequestClose={() => setShowAssets(false)}>
        <SafeAreaView style={s.safe} edges={['top','bottom']}>
          <View style={[s.header, { backgroundColor: ct.surface }]}>
            <TouchableOpacity onPress={() => setShowAssets(false)} style={s.backBtn}>
              <MaterialCommunityIcons name="chevron-left" size={24} color={ct.cyan} />
              <Text style={s.backTxt}>Back</Text>
            </TouchableOpacity>
            <Text style={s.headerTitle} numberOfLines={1}>
              {selectedAlbumLib?.title ?? 'Files'}
            </Text>
            {pickerSel.size > 0 ? (
              <TouchableOpacity onPress={confirmSelection} style={[s.doneBtn, { backgroundColor: ct.cyanDeep }]}>
                <Text style={s.doneBtnTxt}>{isChatSelectMode ? 'Use this' : `Done (${pickerSel.size})`}</Text>
              </TouchableOpacity>
            ) : <View style={{ width: 80 }} />}
          </View>

          {pickerSel.size > 0 && (
            <View style={s.pickerSelBar}>
              <Text style={s.pickerSelTxt}>{pickerSel.size} file{pickerSel.size > 1 ? 's' : ''} select ஆச்சு</Text>
              <TouchableOpacity style={[s.selDelBtn, { backgroundColor: ct.cyanDeep }]} onPress={confirmSelection}>
                <MaterialCommunityIcons name={isChatSelectMode ? 'check' : 'cloud-upload-outline'} size={18} color={ct.text} />
                <Text style={s.selDelTxt}>{isChatSelectMode ? 'Use this' : 'Upload'}</Text>
              </TouchableOpacity>
            </View>
          )}

          {loadingAssets ? (
            <View style={s.center}>
              <ActivityIndicator color={ct.cyan} size="large" />
              <Text style={s.loadingTxt}>Files load பண்றேன்...</Text>
            </View>
          ) : phoneAssets.length === 0 ? (
            <View style={s.center}>
              <MaterialCommunityIcons name="image-off-outline" size={48} color={ct.gold} />
              <Text style={s.emptyTxt}>இந்த folder-ல் files இல்லை</Text>
            </View>
          ) : (
            <FlatList
              data={phoneAssets}
              keyExtractor={a => a.id}
              numColumns={COLS}
              contentContainerStyle={{ gap: 2, padding: 2 }}
              columnWrapperStyle={{ gap: 2 }}
              renderItem={({ item }) => {
                const isSel = pickerSel.has(item.id);
                return (
                  <TouchableOpacity
                    style={[s.thumb, isSel && s.thumbSel]}
                    onPress={() => {
                      if (isChatSelectMode) {
                        setPickerSel(new Set([item.id]));
                      } else {
                        togglePickerSel(item.id);
                      }
                    }}
                    activeOpacity={0.8}>
                    <Image source={{ uri: item.uri }} style={s.thumbImg} resizeMode="cover" />
                    {item.mediaType === 'video' && (
                      <View style={s.videoTag}><MaterialCommunityIcons name="play" size={13} color={ct.text} /></View>
                    )}
                    {isSel && <View style={s.checkOverlay}><MaterialCommunityIcons name="check-circle" size={32} color={ct.cyan} /></View>}
                  </TouchableOpacity>
                );
              }}
            />
          )}
        </SafeAreaView>
      </Modal>

      {/* Full view modal */}
      <Modal visible={!!fullView} transparent animationType="fade" onRequestClose={() => setFullView(null)}>
        {fullView && (
          <View style={s.previewBg}>
            <TouchableOpacity style={s.previewClose} onPress={() => setFullView(null)}>
              <MaterialCommunityIcons name="close-circle-outline" size={30} color={ct.gold} />
            </TouchableOpacity>
            {fullView.isRaw
              ? <View style={{ alignItems: 'center', padding: 24 }}>
                  <MaterialCommunityIcons name="file-outline" size={56} color={ct.gold} />
                  <Text style={s.previewFileName}>{fullView.fileName || fullView.public_id.split('/').pop()}</Text>
                  <TouchableOpacity style={s.previewAction} onPress={() => Linking.openURL(fullView.url).catch(() => Alert.alert('Download error', 'File open ஆகவில்லை'))}>
                    <MaterialCommunityIcons name="open-in-new" size={18} color={ct.background} />
                    <Text style={s.previewActionTxt}>Open / Browser</Text>
                  </TouchableOpacity>
                </View>
              : fullView.isVideo
              ? <View style={s.videoPreview}>
                  <MaterialCommunityIcons name="play-circle-outline" size={72} color={ct.cyan} />
                  <TouchableOpacity style={s.previewAction} onPress={() => Linking.openURL(fullView.url).catch(() => Alert.alert('Play error', 'Video open ஆகவில்லை'))}>
                    <MaterialCommunityIcons name="play" size={18} color={ct.background} />
                    <Text style={s.previewActionTxt}>Play Video</Text>
                  </TouchableOpacity>
                </View>
              : <Image source={{ uri: fullView.url }} style={s.previewImg} resizeMode="contain" />}
            <View style={s.previewActionsBar}>
              <TouchableOpacity
                style={s.previewSaveBtn}
                onPress={() => handleSaveSingleCloudFile(fullView)}
                disabled={savingCloud}
              >
                <MaterialCommunityIcons name="download-outline" size={18} color={ct.background} />
                <Text style={s.previewSaveTxt}>
                  {savingCloud ? 'Saving...' : fullView.isRaw ? 'Save to Folder' : 'Gallery Save'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={s.previewDeleteBtn}
                onPress={() => deleteSingleCloudFile(fullView)}
                disabled={savingCloud}
              >
                <MaterialCommunityIcons name="delete-outline" size={18} color={ct.text} />
                <Text style={s.previewDeleteTxt}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </Modal>

      {/* New cloud sub-folder dialog */}
      <Modal visible={folderDialog} transparent animationType="fade" onRequestClose={() => setFolderDialog(false)}>
        <View style={s.dialogOverlay}>
          <View style={s.dialog}>
            <Text style={s.dialogTitle}>New Folder</Text>
            <TextInput style={s.dialogInput} placeholder="Folder பெயர்..." placeholderTextColor={ct.muted}
              value={folderName} onChangeText={setFolderName} autoFocus onSubmitEditing={confirmNewFolder} />
            <View style={s.dialogBtns}>
              <TouchableOpacity style={s.dialogCancel} onPress={() => setFolderDialog(false)}>
                <Text style={s.dialogCancelTxt}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.dialogOk, { backgroundColor: ct.cyanDeep }]} onPress={confirmNewFolder}>
                <Text style={s.dialogOkTxt}>உருவாக்கு</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:           { flex: 1, backgroundColor: ct.background },
  header:         { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: ct.goldLine },
  backBtn:        { minWidth: 68, flexDirection: 'row', alignItems: 'center' },
  backTxt:        { color: ct.text, fontSize: 14, fontWeight: '600' },
  headerTitle:    { flex: 1, color: ct.gold, fontSize: 18, fontWeight: 'bold', textAlign: 'center' },
  breadcrumbs:    { maxHeight: 42, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: ct.surface, borderBottomWidth: 1, borderBottomColor: ct.line },
  breadcrumbItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  breadcrumbText: { color: ct.cyan, fontSize: 12, fontWeight: '600' },
  breadcrumbCurrent: { color: ct.gold },
  doneBtn:        { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, minWidth: 80, alignItems: 'center' },
  doneBtnTxt:     { color: ct.text, fontSize: 14, fontWeight: 'bold' },
  uploadBar:      { flexDirection: 'row', backgroundColor: ct.cyanDeep, padding: 10, gap: 10, alignItems: 'center' },
  uploadBarTxt:   { color: ct.text, fontSize: 14 },
  backupFileBarBg: { height: 6, flex: 1, minWidth: 90, marginLeft: 8, borderRadius: 3, backgroundColor: ct.surfaceSoft, overflow: 'hidden' },
  backupFileBarFill: { height: '100%', borderRadius: 3, backgroundColor: ct.cyan },
  backupProgressCard: { marginHorizontal: 14, marginTop: 10, padding: 18, backgroundColor: ct.surfaceRaised, borderRadius: 18, borderWidth: 1, borderColor: ct.goldLine },
  backupProgressTitle: { color: ct.gold, fontSize: 16, fontWeight: '700', marginBottom: 12 },
  backupProgressRow: { color: ct.text, fontSize: 14, marginBottom: 7 },
  backupDone: { color: ct.success, fontSize: 18, fontWeight: '800', marginLeft: 8 },
  backupProgressValue: { color: ct.cyan, marginLeft: 18 },
  backupBarBg: { height: 12, backgroundColor: ct.surfaceSoft, borderRadius: 6, overflow: 'hidden', marginTop: 10 },
  backupBarFill: { height: '100%', backgroundColor: ct.cyan, borderRadius: 6 },
  backupProgressHint: { color: ct.muted, fontSize: 12, marginTop: 9 },
  backupCancelBtn: { marginTop: 12, backgroundColor: ct.surfaceSoft, borderRadius: 10, paddingVertical: 10, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: ct.danger },
  backupCancelTxt: { color: ct.text, fontSize: 13, fontWeight: '800' },
  backupsSection: { marginHorizontal: 14, marginBottom: 12, padding: 12, backgroundColor: ct.surface, borderRadius: 14, borderWidth: 1, borderColor: ct.line },
  driveSection: { marginHorizontal: 14, marginBottom: 12, padding: 12, backgroundColor: ct.surface, borderRadius: 14, borderWidth: 1, borderColor: ct.goldLine },
  backupsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  backupTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  backupsTitle: { color: ct.gold, fontSize: 15, fontWeight: '800' },
  backupsCount: { color: ct.gold, fontWeight: '800' },
  driveFolderLink: { color: ct.cyan, fontSize: 12, fontWeight: '700' },
  driveFolderPath: { color: ct.muted, fontSize: 11, marginBottom: 4 },
  backupFileRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: ct.surfaceRaised, borderRadius: 10, padding: 10, marginTop: 7, borderWidth: 1, borderColor: ct.line },
  backupFileIcon: { color: ct.gold, fontSize: 11, fontWeight: '900', borderWidth: 1, borderColor: ct.goldLine, borderRadius: 5, padding: 5, marginRight: 10 },
  driveFileIcon: { color: ct.cyan, fontSize: 9, fontWeight: '900', borderWidth: 1, borderColor: ct.line, borderRadius: 5, padding: 5, marginRight: 10 },
  backupFileInfo: { flex: 1 },
  backupFileName: { color: ct.text, fontSize: 13, fontWeight: '700' },
  backupFileMeta: { color: ct.muted, fontSize: 10, marginTop: 3 },
  backupDownload: { color: ct.cyan, fontSize: 26, fontWeight: '700', paddingHorizontal: 6 },
  driveHint: { color: ct.muted, fontSize: 12, lineHeight: 18, marginTop: 4 },
  driveConnection: { color: ct.success, fontSize: 11, lineHeight: 16, marginBottom: 4 },
  selBar:         { flexDirection: 'row', backgroundColor: ct.surface, paddingHorizontal: 12, paddingVertical: 10, alignItems: 'center', gap: 8 },
  selCount:       { color: ct.text, fontSize: 13, fontWeight: '700', flex: 1 },
  selAllBtn:      { backgroundColor: ct.surfaceRaised, borderWidth: 1, borderColor: ct.line, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8 },
  selAllTxt:      { color: ct.cyan, fontSize: 12, fontWeight: '700' },
  selSaveBtn:     { backgroundColor: ct.success, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 5 },
  selSaveTxt:     { color: ct.background, fontSize: 13, fontWeight: '700' },
  selDelBtn:      { backgroundColor: ct.danger, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 5 },
  selDelTxt:      { color: ct.text, fontSize: 13, fontWeight: '600' },
  pickerSelBar:   { flexDirection: 'row', backgroundColor: ct.surface, padding: 10, alignItems: 'center', gap: 12 },
  pickerSelTxt:   { color: ct.text, fontSize: 14, flex: 1 },
  actionRow:      { flexDirection: 'row', flexWrap: 'wrap', gap: 12, padding: 14 },
  uploadBtn:      { flex: 1, backgroundColor: ct.cyan, borderRadius: 12, paddingVertical: 14, alignItems: 'center', borderWidth: 1, borderColor: ct.gold },
  uploadBtnTxt:   { color: ct.background, fontSize: 15, fontWeight: 'bold' },
  newFolderBtn:   { flex: 1, backgroundColor: '#0B2032', borderRadius: 12, paddingVertical: 14, alignItems: 'center', borderWidth: 1.5, borderColor: '#38BDF8' },
  selectBtn:      { backgroundColor: ct.surfaceRaised, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 14, alignItems: 'center', borderWidth: 1, borderColor: ct.cyan },
  selectBtnTxt:   { color: ct.cyan, fontSize: 14, fontWeight: '700' },
  backupBtn:      { width: '100%', backgroundColor: '#0284C7', borderRadius: 12, paddingVertical: 13, alignItems: 'center' },
  backupBtnTxt:   { color: '#FFFFFF', fontSize: 16, fontWeight: 'bold' },
  iconCropBtn:    { marginHorizontal: 14, marginBottom: 10, backgroundColor: ct.cyanDeep, borderRadius: 12, paddingVertical: 13, alignItems: 'center' },
  iconCropBtnTxt: { color: ct.text, fontSize: 14, fontWeight: '800' },
  newFolderTxt:   { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  actionContent:  { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  foldersRow:     { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 14, paddingBottom: 10 },
  folderChip:     { backgroundColor: ct.surfaceRaised, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: ct.goldLine },
  folderChipEmoji:{ fontSize: 18 },
  folderChipLabel:{ color: ct.text, fontSize: 13, fontWeight: '500' },
  grid:           { flexDirection: 'row', flexWrap: 'wrap', gap: 2, paddingHorizontal: 2 },
  thumb:          { width: THUMB, height: THUMB, overflow: 'hidden' },
  thumbSel:       { opacity: 0.55 },
  thumbImg:       { width: THUMB, height: THUMB },
  videoThumb:     { backgroundColor: ct.surfaceRaised, justifyContent: 'center', alignItems: 'center' },
  videoPlay:      { fontSize: 32, color: ct.text },
  rawThumb:       { alignItems: 'center', justifyContent: 'center', padding: 6, backgroundColor: ct.surfaceRaised },
  rawFileType:    { color: ct.gold, fontWeight: '800', fontSize: 12, marginTop: 4 },
  rawFileLabel:   { color: ct.muted, fontSize: 9, marginTop: 3 },
  videoTag:       { position: 'absolute', bottom: 4, right: 4, backgroundColor: ct.deepScrim, borderRadius: 4, padding: 3 },
  videoTagTxt:    { color: ct.text, fontSize: 10 },
  checkOverlay:   { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: ct.selectionWash, justifyContent: 'center', alignItems: 'center' },
  checkTxt:       { color: '#fff', fontSize: 28, fontWeight: 'bold' },
  center:         { alignItems: 'center', justifyContent: 'center', paddingTop: 80 },
  loadingTxt:     { color: ct.muted, marginTop: 14, fontSize: 14 },
  emptyEmoji:     { fontSize: 56, marginBottom: 12 },
  emptyTxt:       { color: ct.muted, fontSize: 15, textAlign: 'center', lineHeight: 24 },
  albumRow:       { flexDirection: 'row', alignItems: 'center', padding: 16, backgroundColor: ct.surfaceRaised },
  albumIcon:      { marginRight: 12 },
  albumName:      { color: ct.text, fontSize: 16, fontWeight: '600' },
  albumCount:     { color: ct.muted, fontSize: 12, marginTop: 2 },
  albumArrow:     { color: ct.gold, fontSize: 24 },
  sep:            { height: 1, backgroundColor: ct.line },
  previewBg:      { flex: 1, backgroundColor: ct.background, justifyContent: 'center', alignItems: 'center' },
  previewClose:   { position: 'absolute', top: 50, right: 20, zIndex: 10, padding: 10 },
  previewCloseTxt:{ color: ct.gold, fontSize: 24 },
  previewImg:     { width: '100%', height: '80%' },
  videoPreview:   { alignItems: 'center', justifyContent: 'center' },
  previewFileName: { color: ct.text, fontSize: 18, fontWeight: '700', marginTop: 14, textAlign: 'center' },
  previewAction:  { backgroundColor: ct.cyan, borderRadius: 10, paddingHorizontal: 20, paddingVertical: 12, marginTop: 18, flexDirection: 'row', alignItems: 'center', gap: 8 },
  previewActionTxt: { color: ct.background, fontWeight: '700' },
  previewActionsBar: { position: 'absolute', bottom: 40, left: 20, right: 20, flexDirection: 'row', gap: 12 },
  previewSaveBtn: { flex: 1, backgroundColor: ct.success, borderRadius: 12, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  previewSaveTxt: { color: ct.background, fontWeight: '700', fontSize: 15 },
  previewDeleteBtn: { flex: 1, backgroundColor: ct.danger, borderRadius: 12, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  previewDeleteTxt: { color: ct.text, fontWeight: '700', fontSize: 15 },
  dialogOverlay:  { flex: 1, backgroundColor: ct.deepScrim, justifyContent: 'center', alignItems: 'center', padding: 24 },
  dialog:         { backgroundColor: ct.surface, borderRadius: 16, padding: 24, width: '100%', maxWidth: 440, borderWidth: 1, borderColor: ct.goldLine },
  dialogTitle:    { color: ct.gold, fontSize: 18, fontWeight: 'bold', marginBottom: 16 },
  dialogInput:    { backgroundColor: ct.surfaceRaised, color: ct.text, borderColor: ct.line, borderWidth: 1, borderRadius: 10, padding: 12, fontSize: 15, marginBottom: 20 },
  dialogBtns:     { flexDirection: 'row', gap: 12 },
  dialogCancel:   { flex: 1, backgroundColor: ct.surfaceSoft, borderWidth: 1, borderColor: ct.goldLine, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  dialogCancelTxt:{ color: ct.gold, fontSize: 15 },
  dialogOk:       { flex: 1, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  dialogOkTxt:    { color: ct.text, fontSize: 15, fontWeight: 'bold' },
});
