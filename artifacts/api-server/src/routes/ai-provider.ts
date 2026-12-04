import { GoogleGenAI } from "@google/genai";

const ATTEMPT_TIMEOUT_MS = 18_000;
const DEFAULT_DEADLINE_MS = 85_000;

export type ServerAiMessage = {
  role: string;
  content: string;
};

export type ServerAiLog = {
  info?: (data: unknown, message?: string) => void;
  warn?: (data: unknown, message?: string) => void;
  error?: (data: unknown, message?: string) => void;
};

export type ServerAiRequest = {
  messages: ServerAiMessage[];
  systemPrompt?: string;
  clientApiKey?: string;
  clientApiKeys?: string[];
  mode?: string;
  log?: ServerAiLog;
  deadline?: number;
};

export type ServerAiProviderStats = {
  lastError: unknown;
  quotaErrorCount: number;
  geminiAttempts: number;
  openRouterKeyCount: number;
  openAIKeyCount: number;
  noKeysAtAll: boolean;
  timedOut: boolean;
};

export class ServerAiProviderError extends Error {
  readonly code = "AI_PROVIDER_FAILED";
  readonly status = 502;

  constructor(readonly stats: ServerAiProviderStats) {
    super("All server AI providers were exhausted");
    this.name = "ServerAiProviderError";
  }
}

// Round-robin rotation cursors (kept separate for For-Chat vs Multimedia pools)
let chatRotationCursor = 0;
let multimediaRotationCursor = 0;

function rotatePool(keys: string[], isMultimedia: boolean): string[] {
  if (keys.length <= 1) return keys;
  const start = isMultimedia
    ? (multimediaRotationCursor++ % keys.length)
    : (chatRotationCursor++ % keys.length);
  return [...keys.slice(start), ...keys.slice(0, start)];
}

// (For chat) pool — strictly used for Chat Bot (normal / presana / whatsapp / translate)
function getServerKeys(): string[] {
  const candidates: (string | undefined)[] = [];
  for (let i = 1; i <= 50; i++) {
    candidates.push(process.env[`GEMINI_API_KEY_${i}`]);
  }
  candidates.push(
    process.env["GEMINI_API_KEY"],
    process.env["AI_INTEGRATIONS_GEMINI_API_KEY"],
  );
  const keys = candidates.filter((key): key is string => typeof key === "string" && key.trim().length > 10);
  return Array.from(new Set(keys.map((key) => key.trim())));
}

// (Multimedia) pool — strictly used for Story Mode & Multimedia routes
export function getMultimediaKeys(): string[] {
  const dedicated: (string | undefined)[] = [];
  for (let i = 1; i <= 20; i++) {
    dedicated.push(process.env[`MULTIMEDIA_GEMINI_KEY_${i}`]);
  }
  dedicated.push(process.env["GEMINI_API_KEY_CLOUDNARY"]);
  const dedicatedUnique = Array.from(
    new Set(
      dedicated
        .filter((k): k is string => typeof k === "string" && k.trim().length > 10)
        .map((k) => k.trim()),
    ),
  );
  if (dedicatedUnique.length > 0) return dedicatedUnique;

  // Fallback only if MULTIMEDIA_GEMINI_KEY_* are not configured
  const fallback: (string | undefined)[] = [
    process.env["GEMINI_API_KEY"],
    process.env["AI_INTEGRATIONS_GEMINI_API_KEY"],
  ];
  for (let i = 1; i <= 7; i++) {
    fallback.push(process.env[`GEMINI_API_KEY_${i}`]);
  }
  return Array.from(
    new Set(
      fallback
        .filter((k): k is string => typeof k === "string" && k.trim().length > 10)
        .map((k) => k.trim()),
    ),
  );
}

export function getOpenRouterKeys(): string[] {
  const candidates: (string | undefined)[] = [
    process.env["OPEN_ROTTER_API_KEY"],
    process.env["OPEN_ROUTER_API_KEY"],
    process.env["OPENROUTER_API_KEY"],
    process.env["OPENROUTER_API_KEY_2"],
    process.env["OPENROUTER_API_KEY_3"],
    process.env["AI_INTEGRATIONS_OPENROUTER_API_KEY"],
  ];
  const keys = candidates.filter((key): key is string => typeof key === "string" && key.trim().length > 0);
  return Array.from(new Set(keys.map((key) => key.trim())));
}

export function getOpenAIKeys(): string[] {
  const candidates: (string | undefined)[] = [
    process.env["OPENAI_API_KEY"],
    process.env["OPENAI_API_KEY_2"],
    process.env["OPENAI_API_KEY_3"],
  ];
  const keys = candidates.filter((key): key is string => typeof key === "string" && key.trim().length > 0);
  return Array.from(new Set(keys.map((key) => key.trim())));
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const error: any = new Error(`${label} timeout after ${ms}ms`);
      error.code = "TIMEOUT";
      reject(error);
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export async function tryOpenAICompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  systemPrompt: string | undefined,
  messages: ServerAiMessage[],
  signal: AbortSignal,
): Promise<string> {
  const body = {
    model,
    messages: [
      ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
      ...messages.map((message) => ({
        role: message.role === "assistant" ? "assistant" : "user",
        content: message.content,
      })),
    ],
    max_tokens: 2048,
  };
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "User-Agent": "MyDreamWomen/3.0",
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    const error: any = new Error(`OpenAI-compatible ${response.status}: ${text.slice(0, 200)}`);
    error.status = response.status;
    throw error;
  }
  const json: any = await response.json();
  const content = json?.choices?.[0]?.message?.content?.trim() ?? "";
  if (!content) throw new Error("empty_openai_response");
  return content;
}

export const MODELS = [
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
];

export function isQuotaError(error: any): boolean {
  const message = String(error?.message ?? error ?? "").toLowerCase();
  const status = error?.status ?? error?.statusCode ?? error?.code;
  return (
    status === 429 ||
    message.includes("429") ||
    message.includes("quota") ||
    message.includes("exceeded") ||
    message.includes("resource_exhausted") ||
    message.includes("rate limit")
  );
}

export function isKeyError(error: any): boolean {
  const message = String(error?.message ?? error ?? "").toLowerCase();
  const status = error?.status ?? error?.statusCode ?? error?.code;
  if (status === 401 || status === 403) return true;
  return (
    message.includes("api key not valid") ||
    message.includes("api_key_invalid") ||
    message.includes("permission_denied") ||
    message.includes("permission denied") ||
    message.includes("unauthenticated") ||
    message.includes("invalid api key")
  );
}

function remainingAttemptTime(deadline?: number): number {
  if (!deadline) return ATTEMPT_TIMEOUT_MS;
  const remaining = deadline - Date.now();
  if (remaining <= 0) {
    const error: any = new Error("server AI provider deadline exceeded");
    error.code = "TIMEOUT";
    throw error;
  }
  return Math.min(ATTEMPT_TIMEOUT_MS, remaining);
}

export async function generateServerAiResponse(request: ServerAiRequest): Promise<string> {
  const {
    messages,
    systemPrompt,
    clientApiKey,
    clientApiKeys,
    mode,
    log = {},
  } = request;
  const deadline = request.deadline ?? (Date.now() + DEFAULT_DEADLINE_MS);
  const isStoryMode = mode === "story";
  const rawServerKeys = isStoryMode ? getMultimediaKeys() : getServerKeys();
  const rotatedServerKeys = rotatePool(rawServerKeys, isStoryMode);

  const tryKeys: string[] = [];
  const addUnique = (k?: string) => {
    const trimmed = k?.trim();
    if (trimmed && trimmed.length > 10 && !tryKeys.includes(trimmed)) {
      tryKeys.push(trimmed);
    }
  };
  addUnique(clientApiKey);
  if (Array.isArray(clientApiKeys)) {
    for (const k of clientApiKeys) addUnique(k);
  }
  for (const key of rotatedServerKeys) addUnique(key);

  const proxyBaseUrl = process.env["AI_INTEGRATIONS_GEMINI_BASE_URL"];
  const contents = messages.map((message) => ({
    role: message.role === "assistant" ? "model" : "user",
    parts: [{ text: message.content }],
  }));

  let lastError: any = null;
  let quotaErrorCount = 0;
  let geminiAttempts = 0;
  let timedOut = false;

  for (let keyIndex = 0; keyIndex < tryKeys.length; keyIndex++) {
    const key = tryKeys[keyIndex];
    const isClientProvided =
      key === clientApiKey?.trim() ||
      (Array.isArray(clientApiKeys) && clientApiKeys.some((ck) => ck?.trim() === key));
    const baseUrl = isClientProvided ? undefined : proxyBaseUrl;
    const ai = new GoogleGenAI({
      apiKey: key,
      ...(baseUrl ? { httpOptions: { apiVersion: "", baseUrl } } : {}),
    });

    for (const model of MODELS) {
      geminiAttempts++;
      try {
        const result = await withTimeout(
          ai.models.generateContent({
            model,
            contents,
            config: {
              maxOutputTokens: 8192,
              safetySettings: [
                { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
                { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
                { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
                { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
              ] as any,
              ...(systemPrompt ? { systemInstruction: systemPrompt } : {}),
            },
          }),
          remainingAttemptTime(deadline),
          `gemini ${model}`,
        );
        const blockReason = (result as any)?.candidates?.[0]?.finishReason;
        const text = result.text?.trim() ?? "";
        if (!text) {
          lastError = new Error(`empty_response: ${blockReason ?? "unknown"}`);
          log.warn?.({ keyIdx: keyIndex, model, blockReason, pool: isStoryMode ? "multimedia" : "for_chat" }, "Empty response — trying next model/key");
          continue;
        }
        log.info?.({ keyIdx: keyIndex, model, blockReason, pool: isStoryMode ? "multimedia" : "for_chat" }, "Chat success");
        return text;
      } catch (error: any) {
        lastError = error;
        const quota = isQuotaError(error);
        const keyBad = isKeyError(error);
        if (error?.code === "TIMEOUT" || error?.name === "AbortError") timedOut = true;
        log.warn?.(
          { keyIdx: keyIndex, model, quota, keyBad, pool: isStoryMode ? "multimedia" : "for_chat", msg: error?.message?.slice(0, 200) },
          "Chat attempt failed",
        );
        const msgLower = String(error?.message ?? "").toLowerCase();
        const geoBlocked = msgLower.includes("user location is not supported");
        if (geoBlocked) {
          log.warn?.({ pool: isStoryMode ? "multimedia" : "for_chat" }, "Server region blocked by Google API — jumping to OpenRouter/Groq fallback");
          break;
        }
        if (quota) quotaErrorCount++;
        if (keyBad || quota) break;
        if (error?.code === "TIMEOUT" && Date.now() >= deadline) break;
      }
    }
    if (String(lastError?.message ?? "").toLowerCase().includes("user location is not supported")) {
      break;
    }
    if (Date.now() >= deadline) {
      timedOut = true;
      break;
    }
  }

  const openRouterKeys = getOpenRouterKeys();
  const openRouterModels = [
    "google/gemma-4-31b-it:free",
    "google/gemma-4-26b-a4b-it:free",
    "openrouter/free",
    "nvidia/nemotron-3.5-super-vl:free",
  ];
  for (const key of openRouterKeys) {
    for (const model of openRouterModels) {
      if (Date.now() >= deadline) {
        timedOut = true;
        break;
      }
      const controller = new AbortController();
      const attemptTimeout = remainingAttemptTime(deadline);
      const timer = setTimeout(() => controller.abort(), attemptTimeout);
      try {
        const content = await tryOpenAICompatible(
          "https://openrouter.ai/api/v1",
          key,
          model,
          systemPrompt,
          messages,
          controller.signal,
        );
        clearTimeout(timer);
        log.info?.({ provider: "openrouter", model }, "Chat success via fallback");
        return content;
      } catch (error: any) {
        clearTimeout(timer);
        lastError = error;
        if (isQuotaError(error)) quotaErrorCount++;
        if (error?.name === "AbortError") timedOut = true;
        log.warn?.(
          { provider: "openrouter", model, msg: error?.message?.slice(0, 200) },
          "OpenRouter attempt failed",
        );
      }
    }
  }

  const groqKey = (
    process.env["GROQ_KEY"] ||
    process.env["Groq_key"] ||
    process.env["groq_key"] ||
    process.env["GROQ_API_KEY"] ||
    ""
  ).trim();
  if (groqKey) {
    const groqModels = ["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"];
    for (const model of groqModels) {
      if (Date.now() >= deadline) {
        timedOut = true;
        break;
      }
      const controller = new AbortController();
      const attemptTimeout = remainingAttemptTime(deadline);
      const timer = setTimeout(() => controller.abort(), attemptTimeout);
      try {
        const content = await tryOpenAICompatible(
          "https://api.groq.com/openai/v1",
          groqKey,
          model,
          systemPrompt,
          messages,
          controller.signal,
        );
        clearTimeout(timer);
        log.info?.({ provider: "groq", model }, "Chat success via Groq fallback");
        return content;
      } catch (error: any) {
        clearTimeout(timer);
        lastError = error;
        if (isQuotaError(error)) quotaErrorCount++;
        if (error?.name === "AbortError") timedOut = true;
        log.warn?.({ provider: "groq", model, msg: error?.message?.slice(0, 200) }, "Groq attempt failed");
      }
    }
  }

  const openAIKeys = getOpenAIKeys();
  for (const key of openAIKeys) {
    if (Date.now() >= deadline) {
      timedOut = true;
      break;
    }
    const controller = new AbortController();
    const attemptTimeout = remainingAttemptTime(deadline);
    const timer = setTimeout(() => controller.abort(), attemptTimeout);
    try {
      const content = await tryOpenAICompatible(
        "https://api.openai.com/v1",
        key,
        "gpt-4o-mini",
        systemPrompt,
        messages,
        controller.signal,
      );
      clearTimeout(timer);
      log.info?.({ provider: "openai", model: "gpt-4o-mini" }, "Chat success via final fallback");
      return content;
    } catch (error: any) {
      clearTimeout(timer);
      lastError = error;
      if (isQuotaError(error)) quotaErrorCount++;
      if (error?.name === "AbortError") timedOut = true;
      log.warn?.({ provider: "openai", msg: error?.message?.slice(0, 200) }, "OpenAI attempt failed");
    }
  }

  const stats: ServerAiProviderStats = {
    lastError,
    quotaErrorCount,
    geminiAttempts,
    openRouterKeyCount: openRouterKeys.length,
    openAIKeyCount: openAIKeys.length,
    noKeysAtAll: geminiAttempts === 0 && openRouterKeys.length === 0 && openAIKeys.length === 0,
    timedOut,
  };
  log.error?.(
    {
      lastErrMsg: lastError?.message?.slice(0, 500),
      quotaErrCount: quotaErrorCount,
      geminiAttempts,
      orKeys: openRouterKeys.length,
      oaKeys: openAIKeys.length,
    },
    "All chat providers exhausted",
  );
  throw new ServerAiProviderError(stats);
}
