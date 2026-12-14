import { Image } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import type { LlamaContext } from 'cui-llama.rn';
import { isVisionRefusalText } from './api';

export type OfflineVisionModelId =
  | 'minicpm-v-4.7-1b'
  | 'qwen3-vl-2b-abliterated'
  | 'custom';

export interface OfflineVisionPreset {
  id: Exclude<OfflineVisionModelId, 'custom'>;
  name: string;
  badge: string;
  subtitle: string;
  ramLabel: string;
  sizeLabel: string;
  modelUrl: string;
  modelFileName: string;
  expectedModelBytes: number;
  mmprojUrl: string;
  mmprojFileName: string;
  expectedMmprojBytes: number;
}

export const OFFLINE_VISION_PRESETS: OfflineVisionPreset[] = [
  {
    id: 'minicpm-v-4.7-1b',
    name: 'MiniCPM-V 4.7 – 1B',
    badge: 'Primary',
    subtitle: 'புதிய 4.7 Vision architecture · வேகம் & High Accuracy',
    ramLabel: '4 GB+ RAM (8 GB Best)',
    sizeLabel: '~1.70 GB',
    modelUrl:
      'https://huggingface.co/openbmb/MiniCPM-V-4.7-1B-gguf/resolve/main/MiniCPM-V-4_7-1B-Q4_K_M.gguf',
    modelFileName: 'MiniCPM-V-4_7-1B-Q4_K_M.gguf',
    expectedModelBytes: 672_000_000,
    mmprojUrl:
      'https://huggingface.co/openbmb/MiniCPM-V-4.7-1B-gguf/resolve/main/mmproj-model-f16.gguf',
    mmprojFileName: 'mmproj-model-f16.gguf',
    expectedMmprojBytes: 1_110_000_000,
  },
  {
    id: 'qwen3-vl-2b-abliterated',
    name: 'Qwen3-VL 2B Abliterated',
    badge: 'Uncensored',
    subtitle: 'Zero-Filter Uncensored backup · Detailed prompts',
    ramLabel: '6 GB+ RAM',
    sizeLabel: '~1.84 GB',
    modelUrl:
      'https://huggingface.co/noctrex/Huihui-Qwen3-VL-2B-Instruct-abliterated-GGUF/resolve/main/Huihui-Qwen3-VL-2B-Instruct-abliterated-Q4_K_M.gguf',
    modelFileName: 'Huihui-Qwen3-VL-2B-Instruct-abliterated-Q4_K_M.gguf',
    expectedModelBytes: 1_107_000_000,
    mmprojUrl:
      'https://huggingface.co/noctrex/Huihui-Qwen3-VL-2B-Instruct-abliterated-GGUF/resolve/main/mmproj-F16.gguf',
    mmprojFileName: 'mmproj-F16.gguf',
    expectedMmprojBytes: 819_000_000,
  },
];

const SELECTED_MODEL_KEY = 'offline_vision_selected_model_v1';
const CUSTOM_PATHS_KEY = 'offline_vision_custom_paths_v1';
const VISION_ROOT_DIR = `${FileSystem.documentDirectory}offline_vision/`;

export interface CustomVisionFiles {
  modelPath: string;
  modelName: string;
  mmprojPath: string;
  mmprojName: string;
}

export interface VisionDownloadProgress {
  modelId: OfflineVisionModelId;
  stageLabel: string;
  progress: number;
  bytesWritten: number;
  totalBytes: number;
}

export interface VisionModelStatus {
  id: OfflineVisionModelId;
  downloaded: boolean;
  hasModelFile: boolean;
  hasMmprojFile: boolean;
  totalBytes: number;
  loaded: boolean;
  customInfo?: CustomVisionFiles | null;
}

let visionContext: LlamaContext | null = null;
let loadedModelId: OfflineVisionModelId | null = null;
let activeDownload: FileSystem.DownloadResumable | null = null;
let cancelRequested = false;

function toNativePath(uriOrPath: string): string {
  return uriOrPath.startsWith('file://') ? uriOrPath.slice(7) : uriOrPath;
}

function getPreset(id: Exclude<OfflineVisionModelId, 'custom'>): OfflineVisionPreset {
  return (
    OFFLINE_VISION_PRESETS.find((p) => p.id === id) ?? OFFLINE_VISION_PRESETS[0]
  );
}

async function ensureDir(dir: string): Promise<void> {
  const info = await FileSystem.getInfoAsync(dir).catch(() => ({ exists: false }));
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  }
}

export async function getSelectedVisionModelId(): Promise<OfflineVisionModelId> {
  try {
    const val = await AsyncStorage.getItem(SELECTED_MODEL_KEY);
    if (
      val === 'minicpm-v-4.7-1b' ||
      val === 'qwen3-vl-2b-abliterated' ||
      val === 'custom'
    ) {
      return val;
    }
  } catch {}
  return 'minicpm-v-4.7-1b';
}

export async function setSelectedVisionModelId(
  id: OfflineVisionModelId,
): Promise<void> {
  await AsyncStorage.setItem(SELECTED_MODEL_KEY, id);
}

export async function getCustomVisionFiles(): Promise<CustomVisionFiles | null> {
  try {
    const raw = await AsyncStorage.getItem(CUSTOM_PATHS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomVisionFiles>;
    return {
      modelPath: parsed.modelPath || '',
      modelName: parsed.modelName || '',
      mmprojPath: parsed.mmprojPath || '',
      mmprojName: parsed.mmprojName || '',
    };
  } catch {
    return null;
  }
}

export async function importCustomVisionFile(
  kind: 'model' | 'mmproj',
  sourceUri: string,
  fileName: string,
): Promise<CustomVisionFiles> {
  const customDir = `${VISION_ROOT_DIR}custom/`;
  await ensureDir(customDir);
  const safeName = (fileName || `${kind}.gguf`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const targetPath = `${customDir}${kind}_${safeName}`;

  const existing = (await getCustomVisionFiles()) || {
    modelPath: '',
    modelName: '',
    mmprojPath: '',
    mmprojName: '',
  };

  if (loadedModelId === 'custom') {
    await unloadVisionModel();
  }

  const oldPath = kind === 'model' ? existing.modelPath : existing.mmprojPath;
  if (oldPath && oldPath !== targetPath) {
    await FileSystem.deleteAsync(oldPath, { idempotent: true }).catch(() => {});
  }

  await FileSystem.copyAsync({ from: sourceUri, to: targetPath });

  const updated: CustomVisionFiles =
    kind === 'model'
      ? { ...existing, modelPath: targetPath, modelName: fileName || safeName }
      : { ...existing, mmprojPath: targetPath, mmprojName: fileName || safeName };

  await AsyncStorage.setItem(CUSTOM_PATHS_KEY, JSON.stringify(updated));
  return updated;
}

async function resolveVisionPaths(
  id: OfflineVisionModelId,
): Promise<{ modelPath: string; mmprojPath: string; label: string } | null> {
  if (id === 'custom') {
    const custom = await getCustomVisionFiles();
    if (!custom?.modelPath || !custom?.mmprojPath) return null;
    return {
      modelPath: custom.modelPath,
      mmprojPath: custom.mmprojPath,
      label: custom.modelName || 'Custom GGUF',
    };
  }
  const preset = getPreset(id);
  const dir = `${VISION_ROOT_DIR}${preset.id}/`;
  return {
    modelPath: `${dir}${preset.modelFileName}`,
    mmprojPath: `${dir}${preset.mmprojFileName}`,
    label: preset.name,
  };
}

async function getValidFileSize(path: string, minBytes = 50_000_000): Promise<number> {
  if (!path) return 0;
  try {
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) return 0;
    const size = (info as { size?: number }).size ?? 0;
    return size >= minBytes ? size : 0;
  } catch {
    return 0;
  }
}

export async function getVisionModelStatus(
  id: OfflineVisionModelId,
): Promise<VisionModelStatus> {
  if (id === 'custom') {
    const custom = await getCustomVisionFiles();
    const modelBytes = custom?.modelPath
      ? await getValidFileSize(custom.modelPath, 10_000_000)
      : 0;
    const mmprojBytes = custom?.mmprojPath
      ? await getValidFileSize(custom.mmprojPath, 10_000_000)
      : 0;
    return {
      id: 'custom',
      downloaded: modelBytes > 0 && mmprojBytes > 0,
      hasModelFile: modelBytes > 0,
      hasMmprojFile: mmprojBytes > 0,
      totalBytes: modelBytes + mmprojBytes,
      loaded: visionContext !== null && loadedModelId === 'custom',
      customInfo: custom,
    };
  }

  const paths = await resolveVisionPaths(id);
  const modelBytes = paths ? await getValidFileSize(paths.modelPath) : 0;
  const mmprojBytes = paths ? await getValidFileSize(paths.mmprojPath) : 0;
  return {
    id,
    downloaded: modelBytes > 0 && mmprojBytes > 0,
    hasModelFile: modelBytes > 0,
    hasMmprojFile: mmprojBytes > 0,
    totalBytes: modelBytes + mmprojBytes,
    loaded: visionContext !== null && loadedModelId === id,
  };
}

async function downloadSingleFile(
  url: string,
  destPath: string,
  onChunk: (written: number, expected: number) => void,
): Promise<number> {
  const partPath = `${destPath}.part`;
  await FileSystem.deleteAsync(partPath, { idempotent: true }).catch(() => {});

  activeDownload = FileSystem.createDownloadResumable(
    url,
    partPath,
    {},
    ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
      onChunk(totalBytesWritten, totalBytesExpectedToWrite);
    },
  );

  try {
    const result = await activeDownload.downloadAsync();
    if (cancelRequested) {
      await FileSystem.deleteAsync(partPath, { idempotent: true }).catch(() => {});
      throw new Error('Download cancelled');
    }
    if (!result || result.status !== 200) {
      await FileSystem.deleteAsync(partPath, { idempotent: true }).catch(() => {});
      throw new Error(
        `Download failed (HTTP ${result?.status ?? 'error'}). Wi‑Fi check பண்ணி மீண்டும் try பண்ணுங்க.`,
      );
    }
    const info = await FileSystem.getInfoAsync(partPath);
    const size = (info as { size?: number }).size ?? 0;
    if (!info.exists || size < 50_000_000) {
      await FileSystem.deleteAsync(partPath, { idempotent: true }).catch(() => {});
      throw new Error('Downloaded file incomplete. மீண்டும் try பண்ணுங்க.');
    }
    await FileSystem.deleteAsync(destPath, { idempotent: true }).catch(() => {});
    await FileSystem.moveAsync({ from: partPath, to: destPath });
    return size;
  } finally {
    activeDownload = null;
  }
}

export async function downloadVisionModel(
  id: Exclude<OfflineVisionModelId, 'custom'>,
  onProgress: (p: VisionDownloadProgress) => void,
): Promise<void> {
  const preset = getPreset(id);
  const dir = `${VISION_ROOT_DIR}${preset.id}/`;
  await ensureDir(dir);

  const modelDest = `${dir}${preset.modelFileName}`;
  const mmprojDest = `${dir}${preset.mmprojFileName}`;

  cancelRequested = false;

  let modelBytes = await getValidFileSize(modelDest);
  let mmprojBytes = await getValidFileSize(mmprojDest);
  const fallbackTotal = preset.expectedModelBytes + preset.expectedMmprojBytes;

  if (modelBytes === 0) {
    modelBytes = await downloadSingleFile(
      preset.modelUrl,
      modelDest,
      (written, expected) => {
        const modelExp = expected > 0 ? expected : preset.expectedModelBytes;
        const total = modelExp + preset.expectedMmprojBytes;
        onProgress({
          modelId: id,
          stageLabel: `1/2 · ${preset.name} LLM`,
          progress: Math.min(0.99, written / total),
          bytesWritten: written,
          totalBytes: total,
        });
      },
    );
  }

  if (cancelRequested) throw new Error('Download cancelled');

  if (mmprojBytes === 0) {
    mmprojBytes = await downloadSingleFile(
      preset.mmprojUrl,
      mmprojDest,
      (written, expected) => {
        const projExp = expected > 0 ? expected : preset.expectedMmprojBytes;
        const total = modelBytes + projExp;
        onProgress({
          modelId: id,
          stageLabel: '2/2 · Vision Projector (mmproj)',
          progress: Math.min(0.99, (modelBytes + written) / Math.max(total, fallbackTotal)),
          bytesWritten: modelBytes + written,
          totalBytes: total,
        });
      },
    );
  }

  onProgress({
    modelId: id,
    stageLabel: 'Ready!',
    progress: 1,
    bytesWritten: modelBytes + mmprojBytes,
    totalBytes: modelBytes + mmprojBytes,
  });
}

export function cancelVisionDownload(): void {
  cancelRequested = true;
  if (activeDownload) {
    activeDownload.pauseAsync().catch(() => {});
    activeDownload = null;
  }
}

export async function deleteVisionModel(
  id: OfflineVisionModelId,
): Promise<void> {
  if (loadedModelId === id) {
    await unloadVisionModel();
  }
  const dir = `${VISION_ROOT_DIR}${id}/`;
  await FileSystem.deleteAsync(dir, { idempotent: true }).catch(() => {});
  if (id === 'custom') {
    await AsyncStorage.removeItem(CUSTOM_PATHS_KEY).catch(() => {});
  }
}

export function isVisionModelLoaded(id?: OfflineVisionModelId): boolean {
  if (!visionContext) return false;
  return id ? loadedModelId === id : true;
}

export async function unloadVisionModel(): Promise<void> {
  if (visionContext) {
    try {
      await visionContext.releaseMultimodal();
    } catch {}
    try {
      await visionContext.release();
    } catch {}
    visionContext = null;
    loadedModelId = null;
  }
}

export async function loadVisionModel(
  id: OfflineVisionModelId,
  onStatus?: (msg: string) => void,
): Promise<{ context: LlamaContext; label: string }> {
  if (visionContext && loadedModelId === id) {
    const enabled = await visionContext.isMultimodalEnabled().catch(() => false);
    if (enabled) {
      const resolved = await resolveVisionPaths(id);
      return { context: visionContext, label: resolved?.label || id };
    }
  }

  await unloadVisionModel();

  // Free Offline Chat LLM from RAM first so mobile devices don't OOM
  try {
    const { unloadModel } = await import('./llama-offline');
    await unloadModel();
  } catch {}

  const paths = await resolveVisionPaths(id);
  if (!paths) {
    throw new Error('Model + mmproj files select அல்லது download செய்யவும்.');
  }

  const status = await getVisionModelStatus(id);
  if (!status.downloaded) {
    throw new Error('Offline Vision model இன்னும் download ஆகவில்லை.');
  }

  onStatus?.(`⚙️ ${paths.label} memory-ல் load ஆகுது...`);
  const { initLlama } = await import('cui-llama.rn');
  const ctx = await initLlama({
    model: toNativePath(paths.modelPath),
    use_mlock: false,
    use_mmap: true,
    n_ctx: 4096,
    n_batch: 512,
    n_gpu_layers: 0,
    ctx_shift: false,
  });

  try {
    onStatus?.('👁️ Vision Projector (mmproj) initialize ஆகுது...');
    const mmOk = await ctx.initMultimodal({
      path: toNativePath(paths.mmprojPath),
      use_gpu: false,
      image_min_tokens: 128,
      image_max_tokens: 512,
    });
    if (!mmOk) {
      throw new Error(
        'Vision projector (mmproj) load ஆகவில்லை. Model & mmproj match ஆகுதா என்று பார்க்கவும்.',
      );
    }
    visionContext = ctx;
    loadedModelId = id;
    return { context: ctx, label: paths.label };
  } catch (err) {
    try {
      await ctx.release();
    } catch {}
    visionContext = null;
    loadedModelId = null;
    throw err;
  }
}

async function prepareImageForMtmd(imageUri: string): Promise<{
  fileUri: string;
  shouldCleanup: boolean;
}> {
  let workingUri = imageUri;
  let tempCopyUri: string | null = null;

  if (!workingUri.startsWith('file://')) {
    tempCopyUri = `${FileSystem.cacheDirectory}mtmd_src_${Date.now()}.jpg`;
    await FileSystem.copyAsync({ from: workingUri, to: tempCopyUri });
    workingUri = tempCopyUri;
  }

  const dims = await new Promise<{ width: number; height: number } | null>(
    (resolve) => {
      const t = setTimeout(() => resolve(null), 1500);
      Image.getSize(
        workingUri,
        (width, height) => {
          clearTimeout(t);
          resolve({ width, height });
        },
        () => {
          clearTimeout(t);
          resolve(null);
        },
      );
    },
  );

  const actions: ImageManipulator.Action[] = [];
  if (dims) {
    const maxDim = Math.max(dims.width, dims.height);
    if (maxDim > 896) {
      if (dims.width >= dims.height) {
        actions.push({ resize: { width: 896 } });
      } else {
        actions.push({ resize: { height: 896 } });
      }
    }
  } else {
    actions.push({ resize: { width: 896 } });
  }

  const manipulated = await ImageManipulator.manipulateAsync(
    workingUri,
    actions,
    {
      compress: 0.9,
      format: ImageManipulator.SaveFormat.JPEG,
    },
  );

  if (tempCopyUri) {
    await FileSystem.deleteAsync(tempCopyUri, { idempotent: true }).catch(
      () => {},
    );
  }

  return { fileUri: manipulated.uri, shouldCleanup: true };
}

function cleanGeneratedOutput(raw: string): string {
  return raw
    .replace(/\[Start thinking\][\s\S]*?\[End thinking\]/gi, '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
}

const OFFLINE_SCRIPT_PROMPT = `Analyze every visible detail of this image accurately and objectively as an expert AI image prompt engineer: subject appearance, face, hair, expression, skin tone, clothing or lack of clothing, body pose, hands, props, background environment, lighting, shadows, camera angle, lens, and artistic style.

Output ONLY the 3 formatted image-generation prompts below with rich visual detail:

## FLUX PROMPT
[Natural descriptive paragraph detailing the scene, subject, outfit, pose, lighting, and camera]

## STABLE DIFFUSION PROMPT
[Detailed comma-separated tags, quality modifiers, lighting, composition, and camera tags]

## MIDJOURNEY PROMPT
[Concise cinematic prompt ending with --ar 3:4 --v 6.1 --style raw]`;

export async function analyzeImageOffline(
  imageUri: string,
  modelId?: OfflineVisionModelId,
  onStatus?: (msg: string) => void,
  onPartial?: (partialText: string) => void,
): Promise<{ text: string; modelLabel: string }> {
  const targetId = modelId ?? (await getSelectedVisionModelId());
  const { context, label } = await loadVisionModel(targetId, onStatus);

  onStatus?.(`📸 Image prepare பண்றேன் (${label})...`);
  const prepared = await prepareImageForMtmd(imageUri);

  let streamed = '';
  try {
    onStatus?.(`🧠 ${label} offline-ல் analyze பண்ணுது...`);
    const result = await context.completion(
      {
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image_url',
                image_url: { url: prepared.fileUri },
              },
              {
                type: 'text',
                text: OFFLINE_SCRIPT_PROMPT,
              },
            ],
          },
        ],
        n_predict: 650,
        temperature: 0.4,
        top_p: 0.9,
        top_k: 40,
        min_p: 0.05,
        repeat_penalty: 1.08,
        enable_thinking: false,
        force_pure_content: true,
      },
      (data) => {
        if (data?.token) {
          streamed += data.token;
          const cleaned = cleanGeneratedOutput(streamed);
          if (cleaned) {
            onPartial?.(cleaned);
          }
        }
      },
    );

    const finalText = cleanGeneratedOutput(result?.text || streamed);
    if (!finalText) {
      throw new Error('Offline model-ல் இருந்து output வரவில்லை. மீண்டும் try பண்ணுங்க.');
    }
    if (isVisionRefusalText(finalText)) {
      throw new Error(
        `இந்த model (${label}) இந்த photo-க்கு filter காட்டியது. "Qwen3-VL 2B Abliterated" அல்லது Online Mode try பண்ணுங்க.`,
      );
    }

    return { text: finalText, modelLabel: label };
  } finally {
    if (prepared.shouldCleanup) {
      await FileSystem.deleteAsync(prepared.fileUri, { idempotent: true }).catch(
        () => {},
      );
    }
  }
}
