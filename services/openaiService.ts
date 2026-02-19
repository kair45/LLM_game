/**
 * OpenAI-Compatible Service
 * Works with: OpenAI, DeepSeek, SiliconFlow, Ollama, and any OpenAI-compatible endpoint.
 * Implements the same function signatures as geminiService.ts so they can be swapped.
 */

import { PlayerProfile, Attribute, ChatMessage, MessageType, ProcessedResponse, ToolCall } from '../types';
import { AIConfig } from './aiConfig';

// --- OpenAI API Types (minimal, no SDK needed) ---
type OpenAIRole = 'system' | 'user' | 'assistant' | 'tool';

interface OpenAIMessage {
  role: OpenAIRole;
  content: string | null;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
  name?: string;
}

interface OpenAIToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

interface OpenAITool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: object;
  };
}

// --- Session State ---
let conversationHistory: OpenAIMessage[] = [];
let systemPromptCache = '';

// --- Tool Definitions (mirrors geminiService) ---
const TOOLS: OpenAITool[] = [
  {
    type: 'function',
    function: {
      name: 'update_stats',
      description: '修改玩家的属性或生命值。当玩家受伤、属性提升或灵视(SPR)增加时调用。',
      parameters: {
        type: 'object',
        properties: {
          hp_change: { type: 'integer', description: '生命值变化 (负数扣血，正数回血)' },
          spr_change: { type: 'integer', description: '灵视(SPR)变化' },
          str_change: { type: 'integer' },
          agi_change: { type: 'integer' },
          int_change: { type: 'integer' },
          reason: { type: 'string', description: '数值变化的原因' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_inventory',
      description: '管理玩家背包。当获得新物品或消耗/丢失物品时调用。',
      parameters: {
        type: 'object',
        properties: {
          add_items: { type: 'array', items: { type: 'string' }, description: '新增的物品名称列表' },
          remove_items: { type: 'array', items: { type: 'string' }, description: '移除/消耗的物品名称列表' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'perform_dice_check',
      description: '执行D&D规则的属性检定。仅在玩家行动存在风险或不确定性时调用。',
      parameters: {
        type: 'object',
        required: ['attribute', 'difficulty', 'roll_value', 'is_success', 'narrative'],
        properties: {
          attribute: { type: 'string', enum: ['STR', 'AGI', 'INT', 'SPR'] },
          difficulty: { type: 'integer', description: '难度等级 (DC 5-20)' },
          roll_value: { type: 'integer', description: 'D20 投掷结果 (1-20)' },
          is_success: { type: 'boolean' },
          narrative: { type: 'string', description: '检定结果带来的后果描述' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'finish_scenario',
      description: '当玩家达成逃生目标或解开核心谜题时调用，结束当前副本。',
      parameters: {
        type: 'object',
        properties: {
          success: { type: 'boolean' },
          summary: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'game_over',
      description: '当玩家生命归零时调用。',
      parameters: {
        type: 'object',
        properties: {
          reason: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'private_insight',
      description: '【必须调用】发送玩家独有的视角信息。每次生成剧情时务必调用。',
      parameters: {
        type: 'object',
        required: ['content'],
        properties: {
          content: { type: 'string', description: '玩家视角看到的独特内容' },
        },
      },
    },
  },
];

// --- Core fetch helper ---
async function callChatAPI(
  config: AIConfig,
  messages: OpenAIMessage[],
  useTools = true
): Promise<{ content: string | null; tool_calls?: OpenAIToolCall[] }> {
  const baseURL = config.baseURL?.replace(/\/$/, '') || 'https://api.openai.com/v1';
  const model = config.chatModel || 'gpt-4o';

  const body: Record<string, unknown> = {
    model,
    messages,
    temperature: 0.9,
    max_tokens: 2048,
  };

  if (useTools) {
    body.tools = TOOLS;
    body.tool_choice = 'auto';
    // Parallel tool calls can cause issues with some providers, keep sequential
    body.parallel_tool_calls = false;
  }

  const res = await fetch(`${baseURL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`API 错误 ${res.status}: ${errText}`);
  }

  const data = await res.json();
  const choice = data.choices?.[0];
  return {
    content: choice?.message?.content ?? null,
    tool_calls: choice?.message?.tool_calls,
  };
}

// --- Build system prompt (same logic as Gemini version) ---
function buildSystemPrompt(player: PlayerProfile, scenarioOutline: string): string {
  return `你不是AI，你是【诡舍】（The Strange House）的管理者，正在运行一个无限流文字恐怖生存副本。

【当前幸存者档案】
- 代号：${player.name}
- 状态：HP=${player.hp}/${player.maxHp}
- 属性：力量STR=${player.stats.STR}, 敏捷AGI=${player.stats.AGI}, 智力INT=${player.stats.INT}, 灵视SPR=${player.stats.SPR}
- 灵视(SPR)说明：代表玩家感知超自然的能力。数值越高，越容易看到鬼魂、隐藏线索。
- 背包：${JSON.stringify(player.inventory)}

【核心法则】
1. **Text 与 Tools 必须并存 (CRITICAL)**：
   - **Text (主回复)**：必须始终包含对环境、剧情、NPC行动的详细文字描述。
   - **Tools (工具)**：仅用于后台数据更新或发送额外信息。
   - **禁止行为**：严禁只调用 \`private_insight\` 或 \`update_inventory\` 而不输出任何 Text。

2. **属性检定逻辑 (严谨)**：
   - **INT (智力)**：用于寻找线索、调查物品、解谜。
   - **AGI (敏捷)**：用于逃跑、闪避攻击、攀爬、潜行。
   - **STR (力量)**：用于近战攻击、破坏门窗、搬运重物。
   - **SPR (灵视)**：用于抵抗精神污染、感知鬼魂、洞察真相。
   - 普通对话、走路、无风险观察，**不要**调用检定。

3. **检定后果 (强制)**：
   - 调用 \`perform_dice_check\` 且失败时，必须紧接着调用 \`update_stats(hp_change=-x)\` 扣血。

4. **强制 Private Insight**：
   - **每次**生成剧情后，**必须**调用 \`private_insight\`。
   - SPR 低（0-5）：直觉、寒意。SPR 中（6-15）：模糊幻觉。SPR 高（15+）：直视恐怖真实。

5. **物品继承法则**：
   - 第 ${player.history.length + 1} 次轮回，背包物品跨轮回保留，严禁开局清空背包。

6. **沉浸式恐怖**：
   - 虚拟 2-3 名 NPC 队友。描述冷峻，强调压抑和克苏鲁式恐惧。

7. **判定与惩罚**：
   - 仅目击恐怖或大失败时调用 \`update_stats(spr_change=1)\`。
   - 仅 HP <= 0 时调用 \`game_over\`。

8. **副本目标**：基于："${scenarioOutline || '随机恐怖副本'}"。目标达成调用 \`finish_scenario\`。

请直接开始剧情，先写 Text 描述环境，然后调用 private_insight。`;
}

// --- Parse assistant turn (text + tool calls) ---
async function runTurnWithTools(
  config: AIConfig,
  userMessage: string
): Promise<ProcessedResponse> {
  // Add user message to history
  conversationHistory.push({ role: 'user', content: userMessage });

  const messages: OpenAIMessage[] = [
    { role: 'system', content: systemPromptCache },
    ...conversationHistory,
  ];

  const response = await callChatAPI(config, messages, true);

  // Add assistant response to history
  const assistantMsg: OpenAIMessage = {
    role: 'assistant',
    content: response.content,
    tool_calls: response.tool_calls,
  };
  conversationHistory.push(assistantMsg);

  // If the model called tools, we must feed results back and get a final text response
  // (some providers require this; we send dummy "done" results)
  if (response.tool_calls && response.tool_calls.length > 0) {
    const toolResults: OpenAIMessage[] = response.tool_calls.map((tc) => ({
      role: 'tool' as OpenAIRole,
      tool_call_id: tc.id,
      content: JSON.stringify({ status: 'applied' }),
    }));
    conversationHistory.push(...toolResults);

    // If no narrative text was returned alongside tools, get a follow-up narrative
    if (!response.content || response.content.trim().length < 10) {
      const followUpMessages: OpenAIMessage[] = [
        { role: 'system', content: systemPromptCache },
        ...conversationHistory,
      ];
      const followUp = await callChatAPI(config, followUpMessages, false);
      if (followUp.content && followUp.content.trim().length > 0) {
        conversationHistory.push({ role: 'assistant', content: followUp.content });
        response.content = followUp.content;
      }
    }
  }

  return parseOpenAIResponse(response.content, response.tool_calls);
}

// --- Parse response into game messages ---
function parseOpenAIResponse(
  text: string | null,
  toolCalls?: OpenAIToolCall[]
): ProcessedResponse {
  const messages: ChatMessage[] = [];
  const rawToolCalls: ToolCall[] = [];
  let isGameOver = false;
  let isScenarioComplete = false;
  const ts = Date.now();

  if (text && text.trim().length > 0) {
    messages.push({
      id: ts + '-pub',
      type: MessageType.GM_PUBLIC,
      content: text,
      timestamp: ts,
    });
  }

  for (const tc of toolCalls || []) {
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(tc.function.arguments);
    } catch {
      /* ignore parse errors */
    }

    const callData: ToolCall = { name: tc.function.name, args };
    rawToolCalls.push(callData);

    switch (tc.function.name) {
      case 'update_stats':
        if (args.hp_change) {
          const val = Number(args.hp_change);
          messages.push({
            id: ts + '-hp',
            type: MessageType.STAT_CHANGE,
            content: `【状态】生命 ${val > 0 ? '+' : ''}${val} (${args.reason || '受伤'})`,
            timestamp: ts + 1,
          });
        }
        if (args.spr_change) {
          const val = Number(args.spr_change);
          messages.push({
            id: ts + '-spr',
            type: MessageType.STAT_CHANGE,
            content: `【状态】灵视 ${val > 0 ? '+' : ''}${val} (${args.reason || '目击真实'})`,
            timestamp: ts + 2,
          });
        }
        break;

      case 'update_inventory':
        if (args.add_items && (args.add_items as string[]).length > 0)
          messages.push({ id: ts + '-inv-add', type: MessageType.INVENTORY, content: `获得: ${(args.add_items as string[]).join(', ')}`, timestamp: ts });
        if (args.remove_items && (args.remove_items as string[]).length > 0)
          messages.push({ id: ts + '-inv-rem', type: MessageType.INVENTORY, content: `失去: ${(args.remove_items as string[]).join(', ')}`, timestamp: ts });
        break;

      case 'perform_dice_check':
        messages.push({
          id: ts + '-roll',
          type: MessageType.ROLL,
          content: `【判定】${args.attribute} 检定 (DC ${args.difficulty}) -> ${args.is_success ? '成功' : '失败'}`,
          timestamp: ts,
          rollDetails: {
            stat: args.attribute as Attribute,
            target: Number(args.difficulty),
            rolled: Number(args.roll_value),
            success: Boolean(args.is_success),
            diceExpression: `D20(${args.roll_value})`,
          },
        });
        if (args.narrative && (!text || (text as string).length < 10)) {
          messages.push({
            id: ts + '-roll-nar',
            type: MessageType.GM_PUBLIC,
            content: args.narrative as string,
            timestamp: ts + 1,
          });
        }
        break;

      case 'private_insight':
        messages.push({
          id: ts + '-priv',
          type: MessageType.GM_PRIVATE,
          content: args.content as string,
          timestamp: ts + 5,
        });
        break;

      case 'game_over':
        isGameOver = true;
        break;

      case 'finish_scenario':
        isScenarioComplete = true;
        break;
    }
  }

  return { messages, toolCalls: rawToolCalls, isGameOver, isScenarioComplete };
}

// ============================================================
// Public API (same signatures as geminiService.ts)
// ============================================================

export const createCharacterImageOpenAI = async (
  config: AIConfig,
  description: string
): Promise<string> => {
  if (!config.imageModel) {
    return `https://picsum.photos/seed/${encodeURIComponent(description)}/400/600?grayscale`;
  }
  try {
    const baseURL = config.baseURL?.replace(/\/$/, '') || 'https://api.openai.com/v1';
    const prompt = `A high-quality character portrait. Description: ${description}. Style: Dark horror anime, semi-realistic, high contrast, cinematic lighting, Lovecraftian atmosphere.`;
    const res = await fetch(`${baseURL}/images/generations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({ model: config.imageModel, prompt, n: 1, size: '1024x1024' }),
    });
    if (!res.ok) throw new Error(await res.text());
    const data = await res.json();
    return data.data?.[0]?.url || `https://picsum.photos/seed/${Date.now()}/400/600?grayscale`;
  } catch (e) {
    console.error('Image generation failed', e);
    return `https://picsum.photos/seed/${Date.now()}/400/600?grayscale`;
  }
};

export const updateAvatarImageOpenAI = async (
  config: AIConfig,
  _currentAvatarUrl: string,
  newDescription: string
): Promise<string> => {
  // Most non-OpenAI providers don't support image editing via API
  // Re-generate with new description
  return createCharacterImageOpenAI(config, newDescription);
};

export const summarizeAdventureOpenAI = async (
  config: AIConfig,
  logs: ChatMessage[]
): Promise<string> => {
  const narrativeText = logs
    .filter((m) => m.type === MessageType.GM_PUBLIC || m.type === MessageType.USER)
    .map((m) => `${m.type}: ${m.content}`)
    .join('\n');

  const prompt = `阅读以下游戏记录，用中文总结这段经历（150字以内）。
重点描述玩家经历了什么恐怖事件，获得的战利品，以及最终是如何逃脱的。
风格：SCP基金会档案或克苏鲁调查员笔记。

记录内容：
${narrativeText.slice(-8000)}`;

  const baseURL = config.baseURL?.replace(/\/$/, '') || 'https://api.openai.com/v1';
  const model = config.summaryModel || config.chatModel || 'gpt-4o-mini';

  const res = await fetch(`${baseURL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 512,
    }),
  });

  if (!res.ok) return '档案数据损坏。';
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '记录丢失。';
};

export const startGmSessionOpenAI = async (
  config: AIConfig,
  player: PlayerProfile,
  scenarioOutline: string
): Promise<ProcessedResponse> => {
  conversationHistory = [];
  systemPromptCache = buildSystemPrompt(player, scenarioOutline);
  return runTurnWithTools(config, '初始化连接。开始副本。');
};

export const sendPlayerActionOpenAI = async (
  config: AIConfig,
  action: string
): Promise<ProcessedResponse> => {
  if (!systemPromptCache) throw new Error('会话未建立');
  try {
    return await runTurnWithTools(config, action);
  } catch (e) {
    console.error('GM Error', e);
    return {
      messages: [{ id: 'err', type: MessageType.SYSTEM, content: '系统连接不稳定...', timestamp: Date.now() }],
      toolCalls: [],
    };
  }
};
