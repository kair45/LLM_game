// AI Provider Configuration
// Supports: Google Gemini, OpenAI-compatible (OpenAI, DeepSeek, Ollama, SiliconFlow, etc.)

export type AIProvider = 'gemini' | 'openai-compatible';

export interface AIConfig {
  provider: AIProvider;
  apiKey: string;
  // OpenAI-compatible fields
  baseURL?: string;       // e.g. https://api.openai.com/v1  or  https://api.deepseek.com/v1
  chatModel?: string;     // e.g. gpt-4o, deepseek-chat, qwen-plus
  imageModel?: string;    // e.g. dall-e-3 (optional, falls back to placeholder if not set)
  summaryModel?: string;  // can be same as chatModel or a cheaper/faster model
}

// Provider presets for UI convenience
export interface ProviderPreset {
  label: string;
  provider: AIProvider;
  baseURL?: string;
  chatModelPlaceholder: string;
  imageModelPlaceholder?: string;
  apiKeyPlaceholder: string;
  apiKeyHint: string;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    label: 'Google Gemini',
    provider: 'gemini',
    chatModelPlaceholder: 'gemini-2.0-flash',
    imageModelPlaceholder: 'gemini-2.0-flash-preview-image-generation',
    apiKeyPlaceholder: 'AIzaSy...',
    apiKeyHint: 'https://aistudio.google.com/apikey',
  },
  {
    label: 'OpenAI',
    provider: 'openai-compatible',
    baseURL: 'https://api.openai.com/v1',
    chatModelPlaceholder: 'gpt-4o',
    imageModelPlaceholder: 'dall-e-3',
    apiKeyPlaceholder: 'sk-...',
    apiKeyHint: 'https://platform.openai.com/api-keys',
  },
  {
    label: 'DeepSeek',
    provider: 'openai-compatible',
    baseURL: 'https://api.deepseek.com/v1',
    chatModelPlaceholder: 'deepseek-chat',
    apiKeyPlaceholder: 'sk-...',
    apiKeyHint: 'https://platform.deepseek.com/api_keys',
  },
  {
    label: 'SiliconFlow (硅基流动)',
    provider: 'openai-compatible',
    baseURL: 'https://api.siliconflow.cn/v1',
    chatModelPlaceholder: 'Qwen/Qwen2.5-72B-Instruct',
    imageModelPlaceholder: 'black-forest-labs/FLUX.1-schnell',
    apiKeyPlaceholder: 'sk-...',
    apiKeyHint: 'https://cloud.siliconflow.cn/account/ak',
  },
  {
    label: 'Ollama (本地)',
    provider: 'openai-compatible',
    baseURL: 'http://localhost:11434/v1',
    chatModelPlaceholder: 'llama3.1:8b',
    apiKeyPlaceholder: 'ollama',
    apiKeyHint: '本地运行无需真实 Key，填写 "ollama" 即可',
  },
  {
    label: '自定义 (OpenAI 兼容)',
    provider: 'openai-compatible',
    baseURL: '',
    chatModelPlaceholder: 'your-model-name',
    apiKeyPlaceholder: 'sk-...',
    apiKeyHint: '任何兼容 OpenAI API 格式的服务',
  },
];

// In-memory singleton config
let _config: AIConfig | null = null;

export const setAIConfig = (config: AIConfig) => {
  _config = config;
};

export const getAIConfig = (): AIConfig => {
  if (!_config) throw new Error('AI 配置未初始化');
  return _config;
};

export const isConfigured = (): boolean => !!_config;
