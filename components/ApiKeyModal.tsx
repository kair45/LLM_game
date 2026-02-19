import React, { useState } from 'react';
import { Key, ChevronDown, ExternalLink, Image } from 'lucide-react';
import { AIConfig, AIProvider, PROVIDER_PRESETS, ProviderPreset } from '../services/aiConfig';

interface Props {
  onSubmit: (config: AIConfig) => void;
}

const ApiKeyModal: React.FC<Props> = ({ onSubmit }) => {
  const [selectedPresetIdx, setSelectedPresetIdx] = useState(0);
  const [apiKey, setApiKey] = useState('');
  const [baseURL, setBaseURL] = useState('');
  const [chatModel, setChatModel] = useState('');
  const [imageModel, setImageModel] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const preset: ProviderPreset = PROVIDER_PRESETS[selectedPresetIdx];

  const handlePresetChange = (idx: number) => {
    setSelectedPresetIdx(idx);
    const p = PROVIDER_PRESETS[idx];
    setBaseURL(p.baseURL || '');
    setChatModel('');
    setImageModel('');
    setApiKey('');
    setShowAdvanced(false);
  };

  const handleSubmit = () => {
    if (!apiKey.trim()) return;
    const config: AIConfig = {
      provider: preset.provider as AIProvider,
      apiKey: apiKey.trim(),
      baseURL: baseURL || preset.baseURL,
      chatModel: chatModel || preset.chatModelPlaceholder,
      imageModel: imageModel || preset.imageModelPlaceholder,
      summaryModel: chatModel || preset.chatModelPlaceholder,
    };
    onSubmit(config);
  };

  return (
    <div className="fixed inset-0 bg-black flex items-center justify-center p-4 z-50 overflow-y-auto">
      <div className="bg-zinc-900 border border-zinc-800 p-8 max-w-lg w-full shadow-2xl shadow-red-900/20 my-4">
        
        {/* Header */}
        <div className="flex justify-center mb-4 text-red-600">
          <Key size={40} />
        </div>
        <h2 className="text-2xl font-serif text-center text-zinc-100 mb-1">AI 接入配置</h2>
        <p className="text-zinc-500 text-center mb-6 text-sm">选择 AI 服务商并填写密钥以连接主框架</p>

        {/* Provider tabs */}
        <div className="mb-5">
          <label className="block text-xs font-mono text-zinc-400 uppercase mb-2">服务商</label>
          <div className="grid grid-cols-3 gap-2">
            {PROVIDER_PRESETS.map((p, i) => (
              <button
                key={i}
                onClick={() => handlePresetChange(i)}
                className={`py-2 px-2 text-xs font-mono border transition-colors truncate ${
                  selectedPresetIdx === i
                    ? 'border-red-600 text-red-400 bg-red-950/20'
                    : 'border-zinc-700 text-zinc-400 hover:border-zinc-500'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* API Key */}
        <div className="mb-4">
          <div className="flex justify-between items-center mb-1">
            <label className="block text-xs font-mono text-zinc-400 uppercase">API Key</label>
            <a
              href={preset.apiKeyHint}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-zinc-600 hover:text-red-500 flex items-center gap-1 transition-colors"
              title={preset.apiKeyHint}
            >
              获取 Key <ExternalLink size={10} />
            </a>
          </div>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            className="w-full bg-black border border-zinc-700 text-zinc-100 p-3 focus:border-red-600 outline-none font-mono text-sm"
            placeholder={preset.apiKeyPlaceholder}
          />
          {preset.provider === 'openai-compatible' && (
            <p className="mt-1 text-xs text-zinc-600">{preset.apiKeyHint}</p>
          )}
        </div>

        {/* Advanced toggle */}
        <button
          onClick={() => setShowAdvanced(v => !v)}
          className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300 mb-3 transition-colors font-mono"
        >
          <ChevronDown
            size={14}
            className={`transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
          />
          高级设置（模型名称 / 自定义端点）
        </button>

        {showAdvanced && (
          <div className="space-y-3 mb-4 border border-zinc-800 p-4 bg-black/30">
            {preset.provider === 'openai-compatible' && (
              <div>
                <label className="block text-xs font-mono text-zinc-400 uppercase mb-1">
                  Base URL
                </label>
                <input
                  type="text"
                  value={baseURL}
                  onChange={(e) => setBaseURL(e.target.value)}
                  className="w-full bg-black border border-zinc-700 text-zinc-100 p-2 focus:border-red-600 outline-none font-mono text-sm"
                  placeholder={preset.baseURL || 'https://api.example.com/v1'}
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-mono text-zinc-400 uppercase mb-1">
                对话模型
              </label>
              <input
                type="text"
                value={chatModel}
                onChange={(e) => setChatModel(e.target.value)}
                className="w-full bg-black border border-zinc-700 text-zinc-100 p-2 focus:border-red-600 outline-none font-mono text-sm"
                placeholder={preset.chatModelPlaceholder}
              />
            </div>
            <div>
              <label className="block text-xs font-mono text-zinc-400 uppercase mb-1 flex items-center gap-1">
                <Image size={12} /> 图像模型
                <span className="text-zinc-600 ml-1 normal-case">(可选，留空则跳过生图)</span>
              </label>
              <input
                type="text"
                value={imageModel}
                onChange={(e) => setImageModel(e.target.value)}
                className="w-full bg-black border border-zinc-700 text-zinc-100 p-2 focus:border-red-600 outline-none font-mono text-sm"
                placeholder={preset.imageModelPlaceholder || '留空则使用占位图'}
              />
            </div>
          </div>
        )}

        {/* Submit */}
        <button
          onClick={handleSubmit}
          disabled={!apiKey.trim()}
          className="w-full bg-red-900 hover:bg-red-800 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold py-3 uppercase tracking-widest transition-colors font-mono"
        >
          连接主框架
        </button>

        <p className="mt-4 text-xs text-zinc-600 text-center">
          密钥仅保存在内存中，不会上传到任何服务器。
        </p>
      </div>
    </div>
  );
};

export default ApiKeyModal;