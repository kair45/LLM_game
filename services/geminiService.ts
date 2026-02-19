/**
 * geminiService.ts — Unified AI routing layer
 *
 * Exports the same function names as before; internally routes to either
 * the Google Gemini backend or the OpenAI-compatible backend based on the
 * active AIConfig set via setAIConfig().
 */
import { GoogleGenAI, Chat, FunctionDeclaration, Type } from "@google/genai";
import { PlayerProfile, Attribute, ChatMessage, MessageType, ProcessedResponse, ToolCall } from "../types";
import { getAIConfig } from "./aiConfig";
import {
  createCharacterImageOpenAI,
  updateAvatarImageOpenAI,
  summarizeAdventureOpenAI,
  startGmSessionOpenAI,
  sendPlayerActionOpenAI,
} from "./openaiService";

// Gemini client — lazily initialised only when Gemini provider is active
let _genAI: GoogleGenAI | null = null;
const getGenAI = () => {
  const config = getAIConfig();
  if (!_genAI || _genAI['apiKey'] !== config.apiKey) {
    _genAI = new GoogleGenAI({ apiKey: config.apiKey });
  }
  return _genAI;
};

let chatSession: Chat | null = null;

// --- Tool Definitions ---

const toolUpdateStats: FunctionDeclaration = {
  name: "update_stats",
  description: "修改玩家的属性或生命值。当玩家受伤、属性提升或灵视(SPR)增加时调用。",
  parameters: {
    type: Type.OBJECT,
    properties: {
      hp_change: { type: Type.INTEGER, description: "生命值变化 (负数扣血，正数回血)" },
      spr_change: { type: Type.INTEGER, description: "灵视(SPR)变化。当玩家目击恐怖/不可名状之物，或判定大失败时增加。" },
      str_change: { type: Type.INTEGER },
      agi_change: { type: Type.INTEGER },
      int_change: { type: Type.INTEGER },
      reason: { type: Type.STRING, description: "数值变化的原因，简短描述。" }
    }
  }
};

const toolUpdateInventory: FunctionDeclaration = {
  name: "update_inventory",
  description: "管理玩家背包。当获得新物品或消耗/丢失物品时调用。",
  parameters: {
    type: Type.OBJECT,
    properties: {
      add_items: { type: Type.ARRAY, items: { type: Type.STRING }, description: "新增的物品名称列表" },
      remove_items: { type: Type.ARRAY, items: { type: Type.STRING }, description: "移除/消耗的物品名称列表" }
    }
  }
};

const toolDiceCheck: FunctionDeclaration = {
  name: "perform_dice_check",
  description: "执行D&D规则的属性检定。仅在玩家行动存在风险或不确定性时调用。",
  parameters: {
    type: Type.OBJECT,
    properties: {
      attribute: { type: Type.STRING, enum: ['STR', 'AGI', 'INT', 'SPR'], description: "检定使用的属性 (STR:蛮力/攻击, AGI:闪避/逃跑, INT:调查/解谜, SPR:抵抗恐惧/感知)" },
      difficulty: { type: Type.INTEGER, description: "难度等级 (DC 5-20)" },
      roll_value: { type: Type.INTEGER, description: "D20 投掷结果 (1-20)" },
      is_success: { type: Type.BOOLEAN, description: "是否通过 (roll + stat >= DC)" },
      narrative: { type: Type.STRING, description: "详细描述检定结果带来的后果（成功发现了什么？失败遭受了什么？）。这段文字非常重要。" }
    },
    required: ["attribute", "difficulty", "roll_value", "is_success", "narrative"]
  }
};

const toolFinishScenario: FunctionDeclaration = {
  name: "finish_scenario",
  description: "当玩家达成逃生目标或解开核心谜题时调用，结束当前副本。",
  parameters: {
    type: Type.OBJECT,
    properties: {
      success: { type: Type.BOOLEAN },
      summary: { type: Type.STRING }
    }
  }
};

const toolGameOver: FunctionDeclaration = {
  name: "game_over",
  description: "当玩家生命归零时调用。",
  parameters: {
    type: Type.OBJECT,
    properties: {
      reason: { type: Type.STRING }
    }
  }
};

const toolPrivateInsight: FunctionDeclaration = {
    name: "private_insight",
    description: "【必须调用】发送玩家独有的视角信息。每次生成剧情时务必调用。基于玩家的灵视(SPR)等级，描述其看到的隐藏细节、直觉或幻觉。",
    parameters: {
        type: Type.OBJECT,
        properties: {
            content: { type: Type.STRING, description: "玩家视角看到的独特内容。低灵视看到表象/直觉，高灵视看到真实/恐怖核心。" }
        },
        required: ["content"]
    }
}

// Helper to strip base64 prefix
const getBase64Data = (url: string) => {
    return url.replace(/^data:image\/(png|jpeg|jpg);base64,/, '');
};

// --- API Functions ---

export const createCharacterImage = async (description: string): Promise<string> => {
  const cfg = getAIConfig();
  if (cfg.provider === 'openai-compatible') {
    return createCharacterImageOpenAI(cfg, description);
  }
  // --- Gemini path ---
  try {
    const geminiImageModel = cfg.imageModel || 'gemini-2.5-flash-image';
    const prompt = `A high-quality character portrait. Description: ${description}. 
    Style: Dark horror anime, semi-realistic, high contrast, cinematic lighting, Lovecraftian atmosphere.
    Focus on character, minimal abstract dark background.`;

    const response = await getGenAI().models.generateContent({
      model: geminiImageModel,
      contents: { parts: [{ text: prompt }] }
    });
    
    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) {
        return `data:image/png;base64,${part.inlineData.data}`;
      }
    }
    return `https://picsum.photos/400/600?grayscale&blur=2`;
  } catch (e) {
    console.error("Image generation failed", e);
    return `https://picsum.photos/400/600?grayscale`;
  }
};

export const updateAvatarImage = async (currentAvatarUrl: string, newDescription: string): Promise<string> => {
    const cfg = getAIConfig();
    if (cfg.provider === 'openai-compatible') {
      return updateAvatarImageOpenAI(cfg, currentAvatarUrl, newDescription);
    }
    // --- Gemini path ---
    try {
      const base64Data = getBase64Data(currentAvatarUrl);
      const geminiImageModel = cfg.imageModel || 'gemini-2.5-flash-image';
      const prompt = `Update character portrait. Keep facial features, change outfit/vibe: ${newDescription}. Dark horror anime style.`;
  
      const response = await getGenAI().models.generateContent({
        model: geminiImageModel,
        contents: {
          parts: [
            { inlineData: { mimeType: 'image/png', data: base64Data } },
            { text: prompt }
          ]
        }
      });
  
      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData) {
          return `data:image/png;base64,${part.inlineData.data}`;
        }
      }
      return currentAvatarUrl;
    } catch (e) {
      console.error("Avatar update failed", e);
      return currentAvatarUrl;
    }
  };

export const summarizeAdventure = async (logs: ChatMessage[]): Promise<string> => {
    const cfg = getAIConfig();
    if (cfg.provider === 'openai-compatible') {
      return summarizeAdventureOpenAI(cfg, logs);
    }
    // --- Gemini path ---
    const narrativeText = logs
        .filter(m => m.type === MessageType.GM_PUBLIC || m.type === MessageType.USER)
        .map(m => `${m.type}: ${m.content}`)
        .join('\n');

    const prompt = `阅读以下游戏记录，用中文总结这段经历（150字以内）。
    重点描述玩家经历了什么恐怖事件，获得的战利品，以及最终是如何逃脱的。
    风格：SCP基金会档案或克苏鲁调查员笔记。
    
    记录内容：
    ${narrativeText.slice(-8000)}
    `;

    const geminiChatModel = cfg.chatModel || 'gemini-2.0-flash';
    try {
        const response = await getGenAI().models.generateContent({
            model: geminiChatModel,
            contents: prompt
        });
        return response.text || "档案数据损坏。";
    } catch (e) {
        return "记录丢失。";
    }
};

export const startGmSession = async (player: PlayerProfile, scenarioOutline: string): Promise<ProcessedResponse> => {
    const cfg = getAIConfig();
    if (cfg.provider === 'openai-compatible') {
      return startGmSessionOpenAI(cfg, player, scenarioOutline);
    }
    // --- Gemini path ---
    // Inject strict state into system prompt
    const systemPrompt = `
    你不是AI，你是【诡舍】（The Strange House）的管理者，正在运行一个无限流文字恐怖生存副本。
    
    【当前幸存者档案】
    - 代号：${player.name}
    - 状态：HP=${player.hp}/${player.maxHp}
    - 属性：力量STR=${player.stats.STR}, 敏捷AGI=${player.stats.AGI}, 智力INT=${player.stats.INT}, 灵视SPR=${player.stats.SPR}。
    - 灵视(SPR)说明：代表玩家感知超自然的能力。数值越高，越容易看到鬼魂、隐藏线索。
    - 背包：${JSON.stringify(player.inventory)}
    
    【核心法则】
    1. **Text 与 Tools 必须并存 (CRITICAL)**：
       - **Text (主回复)**：必须始终包含对环境、剧情、NPC行动的详细文字描述。
       - **Tools (工具)**：仅用于后台数据更新或发送额外信息。
       - **禁止行为**：严禁只调用 \`private_insight\` 或 \`update_inventory\` 而不输出任何 Text。
    
    2. **属性检定逻辑 (严谨)**：
       - **INT (智力)**：用于寻找线索、调查物品、解谜、分析局势。不要用 AGI 来调查！
       - **AGI (敏捷)**：用于逃跑、闪避攻击、攀爬、潜行。只有在遭遇物理危险时才使用。
       - **STR (力量)**：用于近战攻击、破坏门窗、搬运重物。
       - **SPR (灵视)**：用于抵抗精神污染、感知鬼魂、洞察真相。
       - **原则**：普通的对话、走路、没有风险的观察，**不要**调用检定。只有在有风险、有挑战或对抗时才检定。
    
    3. **检定后果 (强制)**：
       - 如果调用了 \`perform_dice_check\` 且结果为失败 (is_success=false)：
       - **必须**紧接着调用 \`update_stats(hp_change=-x)\` 来扣除玩家生命值（除非是纯粹的信息收集失败，没有物理反噬）。
       - 描述必须匹配：如果你判定的是“调查床底”，不要突然跳出来一个怪判定“闪避失败”。先判定调查成功与否，如果失败触发了陷阱，下一轮再判定闪避。
    
    4. **强制 Private Insight**：
       - **每次**生成剧情文本(Text)后，**必须**调用 \`private_insight\` 工具。
       - 若 SPR 低（0-5）：直觉、寒意。
       - 若 SPR 中（6-15）：模糊幻觉、幻听。
       - 若 SPR 高（15+）：直视不可名状的恐怖真实。
    
    5. **物品继承法则**：
       - 这是玩家的第 ${player.history.length + 1} 次轮回。
       - **重要**：玩家背包中的物品（${JSON.stringify(player.inventory)}）是跨越轮回保留的。
       - **严禁**在开局时使用 \`update_inventory(remove_items=...)\` 清空背包。
    
    6. **沉浸式恐怖**：
       - 虚拟 2-3 名 NPC 队友（有名字、性格、甚至可能背叛）。
       - 描述必须冷峻、有代入感，强调环境的压抑和不可名状的恐惧。
    
    7. **判定与惩罚**：
       - 只有当判定失败涉及恐怖/灵异现象，或者玩家目击高能场景时，才调用 \`update_stats(spr_change=1)\` 增加灵视。
       - 仅当 HP <= 0 时，调用 \`game_over\`。
    
    8. **副本目标与结尾**：
       - 基于记忆："${scenarioOutline || '随机恐怖副本'}"。
       - 当目标达成，调用 \`finish_scenario\`。
       - 结尾应该是开放式的，不要给出A/B选项。
  
    请直接开始剧情，描述环境。记住：先写 Text 描述环境，并且**务必**调用 private_insight 描述玩家视角。
    `;
  
    const geminiChatModel = cfg.chatModel || 'gemini-2.0-flash';
    chatSession = getGenAI().chats.create({
      model: geminiChatModel,
      config: {
        systemInstruction: systemPrompt,
        tools: [{
            functionDeclarations: [
                toolUpdateStats, 
                toolUpdateInventory, 
                toolDiceCheck, 
                toolFinishScenario, 
                toolGameOver,
                toolPrivateInsight
            ]
        }],
      }
    });
  
    const response = await chatSession.sendMessage({ message: "初始化连接。开始副本。" });
    return parseGeminiResponse(response);
};
  
export const sendPlayerAction = async (action: string): Promise<ProcessedResponse> => {
    const cfg = getAIConfig();
    if (cfg.provider === 'openai-compatible') {
      return sendPlayerActionOpenAI(cfg, action);
    }
    // --- Gemini path ---
    if (!chatSession) throw new Error("会话未建立");
    
    try {
        const response = await chatSession.sendMessage({ message: action });
        return parseGeminiResponse(response);
    } catch (e) {
        console.error("GM Error", e);
        return {
            messages: [{ id: 'err', type: MessageType.SYSTEM, content: "系统连接不稳定...", timestamp: Date.now() }],
            toolCalls: []
        };
    }
};

// --- Helper to process the Tool Calls & Text ---

function parseGeminiResponse(response: any): ProcessedResponse {
    const messages: ChatMessage[] = [];
    const rawToolCalls: ToolCall[] = [];
    let isGameOver = false;
    let isScenarioComplete = false;
    
    // 1. Handle Text (Narrative)
    // IMPORTANT: Verify we capture text even if tools are present.
    const text = response.text;
    if (text && text.trim().length > 0) {
        messages.push({
            id: Date.now().toString() + '-pub',
            type: MessageType.GM_PUBLIC,
            content: text,
            timestamp: Date.now()
        });
    }

    // 2. Handle Function Calls
    const functionCalls = response.functionCalls || [];
    
    for (const call of functionCalls) {
        const args = call.args;
        const ts = Date.now();
        const callData: ToolCall = { name: call.name, args: args };
        rawToolCalls.push(callData);

        switch (call.name) {
            case 'update_stats':
                if (args.hp_change) {
                    const val = Number(args.hp_change);
                    messages.push({
                        id: ts + '-hp',
                        type: MessageType.STAT_CHANGE,
                        content: `【状态】生命 ${val > 0 ? '+' : ''}${val} (${args.reason || '受伤'})`,
                        timestamp: ts + 1
                    });
                }
                if (args.spr_change) {
                    const val = Number(args.spr_change);
                    messages.push({
                        id: ts + '-spr',
                        type: MessageType.STAT_CHANGE,
                        content: `【状态】灵视 ${val > 0 ? '+' : ''}${val} (${args.reason || '目击真实'})`,
                        timestamp: ts + 2
                    });
                }
                break;

            case 'update_inventory':
                if (args.add_items && args.add_items.length > 0) {
                    messages.push({ id: ts + '-inv-add', type: MessageType.INVENTORY, content: `获得: ${args.add_items.join(', ')}`, timestamp: ts });
                }
                if (args.remove_items && args.remove_items.length > 0) {
                    messages.push({ id: ts + '-inv-rem', type: MessageType.INVENTORY, content: `失去: ${args.remove_items.join(', ')}`, timestamp: ts });
                }
                break;

            case 'perform_dice_check':
                messages.push({
                    id: ts + '-roll',
                    type: MessageType.ROLL,
                    content: `【判定】${args.attribute} 检定 (DC ${args.difficulty}) -> ${args.is_success ? "成功" : "失败"}`,
                    timestamp: ts,
                    rollDetails: {
                        stat: args.attribute as Attribute,
                        target: Number(args.difficulty),
                        rolled: Number(args.roll_value) + (Number(args.roll_value) < 20 ? 0 : 0),
                        success: Boolean(args.is_success),
                        diceExpression: `D20(${args.roll_value})`
                    }
                });
                
                // FALLBACK: If the model did NOT output main text (response.text is empty),
                // or if it provided a specific narrative for this check, show it.
                if (args.narrative) {
                    const mainTextExists = !!text && text.length > 10;
                    if (!mainTextExists) {
                         messages.push({
                            id: ts + '-roll-nar',
                            type: MessageType.GM_PUBLIC,
                            content: args.narrative,
                            timestamp: ts + 1
                        });
                    }
                }
                break;
            
            case 'private_insight':
                messages.push({
                    id: ts + '-priv',
                    type: MessageType.GM_PRIVATE,
                    content: args.content,
                    timestamp: ts + 5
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

    return {
        messages,
        toolCalls: rawToolCalls,
        isGameOver,
        isScenarioComplete
    };
}