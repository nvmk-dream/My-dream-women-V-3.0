declare module 'cui-llama.rn' {
  export interface LlamaInitOptions {
    model: string;
    use_mlock?: boolean;
    use_mmap?: boolean;
    n_ctx?: number;
    n_batch?: number;
    n_ubatch?: number;
    n_threads?: number;
    n_gpu_layers?: number;
    ctx_shift?: boolean;
    flash_attn_type?: string;
  }

  export type ChatContentPart =
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } };

  export interface ChatMessage {
    role: 'system' | 'user' | 'assistant';
    content: string | ChatContentPart[];
  }

  export interface CompletionOptions {
    messages?: ChatMessage[];
    prompt?: string;
    media_paths?: string[];
    n_predict?: number;
    temperature?: number;
    top_p?: number;
    top_k?: number;
    min_p?: number;
    repeat_penalty?: number;
    enable_thinking?: boolean;
    force_pure_content?: boolean;
    stop?: string[];
  }

  export interface CompletionResult {
    text: string;
    timings?: {
      predicted_per_second?: number;
    };
  }

  export interface MultimodalInitOptions {
    path: string;
    use_gpu?: boolean;
    image_min_tokens?: number;
    image_max_tokens?: number;
  }

  export interface LlamaContext {
    completion(
      options: CompletionOptions,
      onToken?: (data: { token: string }) => void,
    ): Promise<CompletionResult>;
    stopCompletion(): Promise<void>;
    initMultimodal(options: MultimodalInitOptions): Promise<boolean>;
    isMultimodalEnabled(): Promise<boolean>;
    releaseMultimodal(): Promise<void>;
    release(): Promise<void>;
  }

  export function initLlama(options: LlamaInitOptions): Promise<LlamaContext>;
}
