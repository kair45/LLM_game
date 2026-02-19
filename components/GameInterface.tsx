import React, { useState, useEffect, useRef, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { PlayerProfile, ChatMessage, MessageType, ProcessedResponse, Attribute, MultiplayerState, RoomPlayer } from '../types';
import { startGmSession, sendPlayerAction as aiSendPlayerAction } from '../services/geminiService';
import {
  on,
  off,
  broadcastGMResponse,
  sendPlayerAction as mpSendPlayerAction,
} from '../services/multiplayerService';
import { BroadcastEvent, GMResponsePayload, GuestActionPayload, PrivateInsightPayload } from '../types';
import { Send, User, Eye, Box, FileText, Skull, Heart, Upload, Dices, LogOut, Briefcase, Users } from 'lucide-react';

interface Props {
  player: PlayerProfile;
  onGameOver: () => void;
  onScenarioComplete: (updatedPlayer: PlayerProfile, logs: ChatMessage[]) => void;
  multiplayerState?: MultiplayerState;
}

const GameInterface: React.FC<Props> = ({ player, onGameOver, onScenarioComplete, multiplayerState }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [localPlayer, setLocalPlayer] = useState<PlayerProfile>(player);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Multiplayer helpers
  const isMultiplayer = !!multiplayerState;
  const isHost = multiplayerState?.role === 'host';
  const isGuest = multiplayerState?.role === 'guest';
  const localPlayerId = multiplayerState?.localPlayerId ?? 'solo';
  const [actingPlayer, setActingPlayer] = useState<string | null>(null); // name of who's acting (multiplayer UI)

  // Keep a stable ref to processResponse so multiplayer callbacks always use the latest version
  const processResponseRef = useRef<(r: ProcessedResponse, targetId?: string) => void>(() => {});

  // Scenario State
  const [hasStarted, setHasStarted] = useState(false);
  const [scenarioInput, setScenarioInput] = useState('');
  const [isScenarioFinished, setIsScenarioFinished] = useState(false); 

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result;
      if (typeof text === 'string') {
        setScenarioInput(text);
      }
    };
    reader.readAsText(file);
  };

  const startGame = async () => {
    setHasStarted(true);
    setIsLoading(true);
    try {
        // Guests don't call AI — they wait for host broadcast
        if (isGuest) {
          setIsLoading(false);
          return;
        }
        const initialResponse = await startGmSession(localPlayer, scenarioInput);
        processResponse(initialResponse, localPlayerId);
        // Host broadcasts initial GM response to all guests
        if (isHost) {
          await broadcastGMResponse(localPlayerId, initialResponse).catch(console.error);
        }
    } catch (e) {
        console.error(e);
        setMessages(prev => [...prev, {
            id: 'err', type: MessageType.SYSTEM, content: "连接副本失败，请重试。", timestamp: Date.now()
        }]);
    } finally {
        setIsLoading(false);
    }
  };

  // --- Core State Logic: Apply Tool Calls ---
  // applyToLocal: only apply stat/inventory changes when this response targets local player (or solo)
  const processResponse = (response: ProcessedResponse, targetPlayerId?: string) => {
    const applyToLocal = !targetPlayerId || targetPlayerId === localPlayerId || !isMultiplayer;
    let currentStats = { ...localPlayer.stats };
    let currentHp = localPlayer.hp;
    let currentInventory = [...localPlayer.inventory];

    // Iterate through tool calls to apply STRICT state changes
    response.toolCalls.forEach(call => {
        if (!applyToLocal) return; // guests don't apply other players' stat changes
        const args = call.args;
        
        if (call.name === 'update_stats') {
            if (args.hp_change) currentHp = Math.max(0, currentHp + Number(args.hp_change));
            if (args.spr_change) currentStats[Attribute.SPR] = Math.max(0, currentStats[Attribute.SPR] + Number(args.spr_change));
            if (args.str_change) currentStats[Attribute.STR] += Number(args.str_change);
            if (args.agi_change) currentStats[Attribute.AGI] += Number(args.agi_change);
            if (args.int_change) currentStats[Attribute.INT] += Number(args.int_change);
        }

        if (call.name === 'update_inventory') {
            if (args.add_items) {
                // Deduplicate
                args.add_items.forEach((item: string) => {
                    if (!currentInventory.includes(item)) currentInventory.push(item);
                });
            }
            if (args.remove_items) {
                args.remove_items.forEach((item: string) => {
                    const idx = currentInventory.indexOf(item);
                    if (idx > -1) currentInventory.splice(idx, 1);
                });
            }
        }
    });

    // Update Local State (only if this response targets us)
    if (applyToLocal) {
      const updatedLocalPlayer = {
          ...localPlayer,
          stats: currentStats,
          hp: currentHp,
          inventory: currentInventory
      };
      setLocalPlayer(updatedLocalPlayer);
    }

    // Update Chat UI
    setMessages(prev => [...prev, ...response.messages]);

    // Check Endings
    const isDead = currentHp <= 0;
    
    if (response.isGameOver || isDead) {
        setTimeout(onGameOver, 2000);
    } else if (response.isScenarioComplete) {
        setIsScenarioFinished(true);
        setMessages(prev => [...prev, {
            id: Date.now().toString() + '-end',
            type: MessageType.SYSTEM,
            content: "检测到主要生存目标已达成。通道已开启，随时可以离开。",
            timestamp: Date.now() + 100
        }]);
    }
  };

  // Keep ref in sync so multiplayer callbacks always see the latest version
  processResponseRef.current = processResponse;

  const handleSettle = () => {
    const rewardPoints = 500; 
    const finishedPlayer = {
        ...localPlayer,
        points: localPlayer.points + rewardPoints
    };
    onScenarioComplete(finishedPlayer, messages);
  };

  const handleSend = async () => {
    if (!input.trim() || isLoading) return;

    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      type: MessageType.USER,
      content: input,
      timestamp: Date.now(),
    };
    
    setMessages(prev => [...prev, userMsg]);
    const currentInput = input;
    setInput('');

    // ── Guest: broadcast action to host, don't call AI ──────────────────────
    if (isGuest && multiplayerState) {
      await mpSendPlayerAction(currentInput, localPlayerId, player.name).catch(console.error);
      return;
    }

    // ── Solo / Host: call AI directly ────────────────────────────────────────
    setIsLoading(true);
    try {
      const response = await aiSendPlayerAction(currentInput);
      processResponse(response, localPlayerId);
      // Host broadcasts to guests
      if (isHost) {
        await broadcastGMResponse(localPlayerId, response).catch(console.error);
      }
    } catch (e) {
      console.error(e);
      setMessages(prev => [...prev, {
          id: Date.now().toString() + '-err', type: MessageType.SYSTEM, content: "系统连接中断...", timestamp: Date.now()
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  // ── Multiplayer: Host listens for guest actions ───────────────────────────
  const handleGuestAction = useCallback(async (event: BroadcastEvent<GuestActionPayload>) => {
    if (!isHost) return;
    const { text, playerId, playerName } = event.payload;
    setActingPlayer(playerName);
    setIsLoading(true);
    try {
      const prefixedText = `[${playerName} 的行动] ${text}`;
      const response = await aiSendPlayerAction(prefixedText);
      processResponseRef.current(response, playerId);
      await broadcastGMResponse(playerId, response).catch(console.error);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
      setActingPlayer(null);
    }
  }, [isHost]);

  // ── Multiplayer: Guest listens for GM responses ───────────────────────────
  const handleGMResponse = useCallback((event: BroadcastEvent<GMResponsePayload>) => {
    if (!isGuest) return;
    const { targetPlayerId, response } = event.payload;
    processResponseRef.current(response, targetPlayerId);
    setHasStarted(true);
  }, [isGuest]);

  // ── Multiplayer: Private insight ─────────────────────────────────────────
  const handlePrivateInsight = useCallback((event: BroadcastEvent<PrivateInsightPayload>) => {
    if (event.payload.targetPlayerId !== localPlayerId) return;
    setMessages(prev => [...prev, {
      id: Date.now().toString() + '-priv',
      type: MessageType.GM_PRIVATE,
      content: event.payload.content,
      timestamp: Date.now(),
    }]);
  }, [localPlayerId]);

  useEffect(() => {
    if (!isMultiplayer) return;
    on<GuestActionPayload>('player_action', handleGuestAction);
    on<GMResponsePayload>('gm_response', handleGMResponse);
    on<PrivateInsightPayload>('private_insight', handlePrivateInsight);
    return () => {
      off('player_action', handleGuestAction);
      off('gm_response', handleGMResponse);
      off('private_insight', handlePrivateInsight);
    };
  }, [isMultiplayer, handleGuestAction, handleGMResponse, handlePrivateInsight]);

  const getStatName = (attr: string) => {
    switch (attr) {
      case 'STR': return '力量';
      case 'AGI': return '敏捷';
      case 'INT': return '智力';
      case 'SPR': return '灵视';
      case 'HP': return '生命';
      default: return attr;
    }
  };

  // 1. Scenario Input Screen
  if (!hasStarted) {
      // Guest: show waiting screen, no input needed
      if (isGuest) {
        return (
          <div className="flex h-screen bg-zinc-950 items-center justify-center p-4">
            <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 p-8 text-center">
              <div className="w-10 h-10 border-2 border-red-700 border-t-transparent rounded-full animate-spin mx-auto mb-6" />
              <h2 className="text-2xl font-serif text-zinc-300 mb-3">等待房主开始...</h2>
              <p className="text-zinc-600 text-sm font-mono">房主正在植入剧本，稍候片刻</p>
              {multiplayerState && (
                <p className="text-zinc-700 text-xs font-mono mt-4">房间: {multiplayerState.roomCode}</p>
              )}
            </div>
          </div>
        );
      }
      return (
        <div className="flex h-screen bg-zinc-950 items-center justify-center p-4">
            <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 p-8 shadow-2xl">
                <h2 className="text-2xl font-serif text-red-600 mb-6 flex items-center gap-2">
                    <FileText /> 植入记忆
                </h2>
                <p className="text-zinc-500 text-sm mb-4 font-mono">
                    上传剧本文件(.txt)或直接输入大纲。诡舍将基于此生成本次轮回的噩梦。
                </p>
                
                <div className="mb-4">
                    <label className="flex items-center justify-center w-full p-2 border border-dashed border-zinc-700 hover:border-red-600 cursor-pointer text-zinc-400 hover:text-red-500 transition-colors gap-2 text-sm font-mono">
                        <Upload size={16} /> 上传剧本文件
                        <input type="file" accept=".txt" onChange={handleFileUpload} className="hidden" />
                    </label>
                </div>

                <textarea 
                    className="w-full h-32 bg-black border border-zinc-700 p-3 text-zinc-200 focus:border-red-600 outline-none mb-6 font-serif"
                    placeholder="例如：在一列永不停歇的深夜地铁上..."
                    value={scenarioInput}
                    onChange={(e) => setScenarioInput(e.target.value)}
                />
                <button 
                    onClick={startGame}
                    disabled={isLoading}
                    className="w-full bg-red-900 hover:bg-red-800 text-white py-3 font-mono tracking-widest flex items-center justify-center gap-2"
                >
                    {isLoading ? "载入中..." : "开始轮回"}
                </button>
            </div>
        </div>
      );
  }

  // 2. Main Game Screen
  return (
    <div className="flex h-screen bg-zinc-950 text-zinc-200 overflow-hidden font-sans">
      
      {/* Sidebar - Character Info */}
      <div className="w-80 bg-zinc-900 border-r border-zinc-800 flex flex-col hidden md:flex shrink-0">
        <div className="p-6 border-b border-zinc-800">
          <div className="relative w-full aspect-[3/4] mb-4 overflow-hidden rounded-md border border-zinc-700 shadow-lg group">
             {localPlayer.avatarUrl ? (
                <img src={localPlayer.avatarUrl} alt="Character" className="object-cover w-full h-full opacity-80 group-hover:scale-105 transition-transform duration-700 grayscale hover:grayscale-0" />
             ) : (
                <div className="w-full h-full bg-black flex items-center justify-center text-zinc-600">No Signal</div>
             )}
             <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-transparent"></div>
             <h2 className="absolute bottom-2 left-2 text-xl font-serif font-bold text-white shadow-black drop-shadow-md tracking-wider">{localPlayer.name}</h2>
          </div>
          <p className="text-xs text-zinc-400 italic mb-4 line-clamp-3">{localPlayer.description}</p>
        </div>

        {/* Stats Panel */}
        <div className="p-6 flex-1 overflow-y-auto">
          {/* HP Bar */}
          <div className="mb-6 p-3 border border-red-900/30 bg-red-950/10 rounded">
             <h3 className="text-xs font-mono uppercase text-red-500 mb-2 flex items-center gap-2">
                <Heart size={14} className="fill-red-900" /> 生命值 (HP)
             </h3>
             <div className="flex items-center gap-2">
                 <div className="flex-1 h-3 bg-zinc-800 rounded-full overflow-hidden">
                    <div 
                        className="h-full bg-red-700 transition-all duration-500" 
                        style={{ width: `${(localPlayer.hp / localPlayer.maxHp) * 100}%` }}
                    ></div>
                 </div>
                 <span className="text-lg font-mono text-red-400">{localPlayer.hp}/{localPlayer.maxHp}</span>
             </div>
          </div>

          <h3 className="text-xs font-mono uppercase text-zinc-500 mb-4 flex items-center gap-2">
            <User size={14} /> 生存面板
          </h3>
          <div className="grid grid-cols-2 gap-3 mb-6">
            {Object.entries(localPlayer.stats).map(([key, rawVal]) => {
              const val = rawVal as number;
              return (
              <div key={key} className={`p-2 border rounded transition-colors duration-500 ${
                  key === Attribute.SPR ? 'bg-purple-900/10 border-purple-900/50' : 'bg-black border-zinc-800'
                }`}>
                <span className={`text-xs font-bold block mb-1 ${key === Attribute.SPR ? 'text-purple-400' : 'text-zinc-400'}`}>{getStatName(key)}</span>
                <span className={`text-lg font-mono ${val <= 0 ? 'text-red-600' : ''}`}>{val}</span>
              </div>
            )})}
          </div>

          <h3 className="text-xs font-mono uppercase text-zinc-500 mb-4 flex items-center gap-2">
            <Box size={14} /> 背包物品
          </h3>
          <ul className="space-y-2">
            {localPlayer.inventory.length > 0 ? localPlayer.inventory.map((item, i) => (
              <li key={i} className="text-sm border-l-2 border-zinc-700 pl-3 py-1 text-zinc-300 bg-zinc-900/50 flex items-center justify-between">
                <span>{item}</span>
              </li>
            )) : (
                <li className="text-xs text-zinc-600 italic">空空如也...</li>
            )}
          </ul>

          {/* Multiplayer: room player list */}
          {isMultiplayer && multiplayerState && (
            <div className="mt-6">
              <h3 className="text-xs font-mono uppercase text-zinc-500 mb-3 flex items-center gap-2">
                <Users size={14} /> 联机队伍
              </h3>
              <ul className="space-y-1">
                {multiplayerState.roomPlayers.map((p: RoomPlayer) => (
                  <li key={p.id} className={`text-xs font-mono px-2 py-1 rounded flex items-center gap-2 ${
                    p.id === localPlayerId ? 'text-red-400 bg-red-900/10' : 'text-zinc-500'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${p.isAI ? 'bg-purple-600' : 'bg-green-600'}`} />
                    {p.name}
                    {p.id === localPlayerId && <span className="text-zinc-600">(你)</span>}
                    {p.isAI && <span className="text-purple-700 text-[10px]">AI</span>}
                    {p.role === 'host' && <span className="text-yellow-700 text-[10px]">主</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* Main Chat Area */}
      <div className="flex-1 flex flex-col relative bg-zinc-950">
        
        {/* Messages Container - Chat Bubble Style */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 pt-10 pb-24">
          {messages.map((msg) => (
            <div key={msg.id} className={`flex w-full ${msg.type === MessageType.USER ? 'justify-end' : 'justify-start'}`}>
              
              <div className={`max-w-[95%] sm:max-w-[85%] relative group`}>
                
                {/* GM Public */}
                {msg.type === MessageType.GM_PUBLIC && (
                  <div className="text-zinc-300 font-serif text-lg leading-relaxed mb-1 pl-4 border-l-2 border-zinc-700">
                    <ReactMarkdown 
                        remarkPlugins={[remarkGfm]}
                        components={{
                            p: ({children}) => <p className="mb-4 last:mb-0 leading-relaxed">{children}</p>,
                            strong: ({children}) => <span className="font-bold text-red-500 mx-1">{children}</span>,
                            ul: ({children}) => <ul className="list-disc pl-5 mb-2 space-y-1 text-zinc-400">{children}</ul>,
                            ol: ({children}) => <ol className="list-decimal pl-5 mb-2 space-y-1 text-zinc-400">{children}</ol>,
                            li: ({children}) => <li>{children}</li>,
                            blockquote: ({children}) => <blockquote className="border-l-4 border-red-900/50 pl-3 italic text-zinc-500 mb-2">{children}</blockquote>
                        }}
                    >
                        {msg.content}
                    </ReactMarkdown>
                  </div>
                )}
                
                {/* System Message */}
                {msg.type === MessageType.SYSTEM && (
                    <div className="text-center my-4 font-mono text-xs text-yellow-500/80 border-y border-yellow-900/30 py-2 bg-yellow-900/5">
                        {msg.content}
                    </div>
                )}

                {/* GM Private / Insight */}
                {msg.type === MessageType.GM_PRIVATE && (
                  <div className="mt-2 text-purple-400 font-serif italic text-base bg-purple-900/10 p-3 rounded border border-purple-900/30 flex gap-3 items-start animate-in fade-in slide-in-from-left-4 duration-500">
                    <Eye className="w-5 h-5 mt-1 shrink-0 opacity-70" />
                    <div>
                        <span className="block text-xs uppercase mb-1 opacity-50 font-mono tracking-widest">灵视洞察</span>
                        <span className="glitch-text">
                             <ReactMarkdown components={{strong: ({children}) => <span className="text-purple-300 font-bold">{children}</span>}}>{msg.content}</ReactMarkdown>
                        </span>
                    </div>
                  </div>
                )}

                {/* Roll Result */}
                {msg.type === MessageType.ROLL && msg.rollDetails && (
                  <div className={`mt-1 font-mono text-xs p-2 border inline-block flex items-center gap-2 ${msg.rollDetails.success ? 'border-green-900 text-green-500 bg-green-900/10' : 'border-red-900 text-red-500 bg-red-900/10'}`}>
                    <Dices size={14} />
                    {msg.content}
                  </div>
                )}

                {/* Stat Change */}
                {msg.type === MessageType.STAT_CHANGE && (
                    <div className="mt-1 font-mono text-xs p-2 border border-yellow-900/50 text-yellow-500 bg-yellow-900/10 inline-block flex items-center gap-2">
                        {msg.content.includes("生命") ? <Heart size={12} className="fill-yellow-500" /> : <Skull size={12} />}
                        {msg.content}
                    </div>
                )}

                {/* Inventory Change */}
                {msg.type === MessageType.INVENTORY && (
                    <div className="mt-1 font-mono text-xs p-2 border border-blue-900/50 text-blue-400 bg-blue-900/10 inline-block flex items-center gap-2">
                        <Briefcase size={12} />
                        {msg.content}
                    </div>
                )}

                {/* User Message */}
                {msg.type === MessageType.USER && (
                  <div className="bg-zinc-800 text-zinc-100 p-3 rounded-lg rounded-tr-none font-sans text-lg shadow-md border border-zinc-700">
                    {msg.content}
                  </div>
                )}
                
                <div className={`text-[10px] text-zinc-700 mt-1 opacity-0 group-hover:opacity-100 transition-opacity font-mono ${msg.type === MessageType.USER ? 'text-right' : 'text-left'}`}>
                  {new Date(msg.timestamp).toLocaleTimeString()}
                </div>
              </div>
            </div>
          ))}
          
          {isLoading && (
            <div className="flex justify-start">
               <div className="pl-4 border-l-2 border-transparent animate-pulse text-zinc-600 font-mono text-sm flex items-center gap-2">
                 <div className="w-2 h-2 bg-red-900 rounded-full animate-bounce"></div>
                 {actingPlayer ? `${actingPlayer} 正在行动...` : '诡舍正在生成现实...'}
               </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Area */}
        <div className="p-4 bg-zinc-900 border-t border-zinc-800 z-10">
          <div className="max-w-4xl mx-auto relative flex items-center gap-2">
            {isScenarioFinished ? (
                 <button 
                    onClick={handleSettle}
                    className="w-full bg-red-900 hover:bg-red-800 text-white p-3 rounded transition-all font-mono tracking-widest flex items-center justify-center gap-2 shadow-[0_0_15px_rgba(153,27,27,0.4)] animate-pulse"
                 >
                    <LogOut size={20} /> 离开副本并结算
                 </button>
            ) : (
                <>
                    <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                    placeholder="描述你的行动..."
                    className="flex-1 bg-zinc-950 border border-zinc-700 text-zinc-200 p-3 rounded focus:outline-none focus:border-red-900 transition-colors font-serif text-lg placeholder:text-zinc-600"
                    disabled={isLoading}
                    />
                    <button 
                    onClick={handleSend}
                    disabled={isLoading || !input}
                    className="bg-red-900 hover:bg-red-800 disabled:bg-zinc-800 disabled:text-zinc-600 text-white p-3 rounded transition-colors"
                    >
                    <Send size={20} />
                    </button>
                </>
            )}
          </div>
          {!isScenarioFinished && (
            <div className="max-w-4xl mx-auto mt-2 text-center text-[10px] text-zinc-600 font-mono">
                常用指令: 观察四周 | 调查 [物品] | 拾取 | 使用 | 攻击
            </div>
          )}
        </div>

      </div>
    </div>
  );
};

export default GameInterface;