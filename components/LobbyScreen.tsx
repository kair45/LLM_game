import React, { useState, useEffect, useCallback } from 'react';
import { Users, User, Wifi, WifiOff, Copy, Check, Play, Loader2, ChevronRight, Bot } from 'lucide-react';
import { RoomPlayer, RoomRole, MultiplayerState } from '../types';
import {
  initMultiplayer,
  joinRoom,
  on,
  off,
  broadcastReady,
  broadcastGameStart,
  leaveRoom,
} from '../services/multiplayerService';
import { BroadcastEvent, GuestActionPayload } from '../types';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function generateRoomCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

function generatePlayerId() {
  return crypto.randomUUID();
}

const MAX_PLAYERS = 4;

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  playerName: string;     // Pre-filled from CharacterCreator flow — but here we ask for name before creation
  onSinglePlayer: () => void;
  onMultiplayerReady: (state: MultiplayerState) => void;
}

// ─── Lobby Screen ─────────────────────────────────────────────────────────────

const LobbyScreen: React.FC<Props> = ({ playerName: initialName, onSinglePlayer, onMultiplayerReady }) => {
  // Step 1: mode select  Step 2: supabase creds  Step 3: room  Step 4: waiting room
  type Step = 'mode' | 'credentials' | 'room' | 'waiting';
  const [step, setStep] = useState<Step>('mode');

  // Credentials
  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [supabaseAnonKey, setSupabaseAnonKey] = useState('');

  // Room
  const [roomAction, setRoomAction] = useState<'create' | 'join'>('create');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [playerName, setPlayerName] = useState(initialName || '');

  // Runtime state
  const [localPlayerId] = useState(generatePlayerId);
  const [roomCode, setRoomCode] = useState('');
  const [roomPlayers, setRoomPlayers] = useState<RoomPlayer[]>([]);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [isLocalReady, setIsLocalReady] = useState(false);
  const [myRole, setMyRole] = useState<RoomRole>('host');

  // ── Multiplayer event listeners ──────────────────────────────────────────
  const handlePlayerJoined = useCallback((event: BroadcastEvent<RoomPlayer>) => {
    const incoming = event.payload;
    setRoomPlayers((prev) => {
      if (prev.find((p) => p.id === incoming.id)) return prev;
      return [...prev, incoming];
    });
  }, []);

  const handlePlayerLeft = useCallback((event: BroadcastEvent<{ playerId: string }>) => {
    setRoomPlayers((prev) => prev.filter((p) => p.id !== event.payload.playerId));
  }, []);

  const handlePlayerReady = useCallback((event: BroadcastEvent<{ playerId: string; isReady: boolean }>) => {
    setRoomPlayers((prev) =>
      prev.map((p) => p.id === event.payload.playerId ? { ...p, isReady: event.payload.isReady } : p)
    );
  }, []);

  const handleGameStart = useCallback((event: BroadcastEvent<{ scenarioInput: string; allPlayers: RoomPlayer[] }>) => {
    // Guest receives this — advance to CharCreation with multiplayer state
    const state: MultiplayerState = {
      role: 'guest',
      roomCode,
      localPlayerId,
      roomPlayers: event.payload.allPlayers,
      supabaseUrl,
      supabaseAnonKey,
    };
    onMultiplayerReady(state);
  }, [roomCode, localPlayerId, supabaseUrl, supabaseAnonKey, onMultiplayerReady]);

  useEffect(() => {
    on<RoomPlayer>('player_joined', handlePlayerJoined);
    on<{ playerId: string }>('player_left', handlePlayerLeft);
    on<{ playerId: string; isReady: boolean }>('player_ready', handlePlayerReady);
    on<{ scenarioInput: string; allPlayers: RoomPlayer[] }>('game_start', handleGameStart);
    return () => {
      off('player_joined', handlePlayerJoined);
      off('player_left', handlePlayerLeft);
      off('player_ready', handlePlayerReady);
      off('game_start', handleGameStart);
    };
  }, [handlePlayerJoined, handlePlayerLeft, handlePlayerReady, handleGameStart]);

  // ── Connect to room ──────────────────────────────────────────────────────
  const handleConnect = async () => {
    if (!supabaseUrl.trim() || !supabaseAnonKey.trim()) {
      setError('请填写 Supabase URL 和 Anon Key');
      return;
    }
    if (!playerName.trim()) {
      setError('请填写你的名字');
      return;
    }
    setError('');
    setIsConnecting(true);

    try {
      initMultiplayer(supabaseUrl.trim(), supabaseAnonKey.trim());

      const code = roomAction === 'create' ? generateRoomCode() : roomCodeInput.trim().toUpperCase();
      if (!code) { setError('请输入房间码'); setIsConnecting(false); return; }

      const role: RoomRole = roomAction === 'create' ? 'host' : 'guest';
      setMyRole(role);
      setRoomCode(code);

      const localPlayer: RoomPlayer = {
        id: localPlayerId,
        name: playerName.trim(),
        role,
        sprLevel: 0,
        isReady: role === 'host', // Host auto-ready
        isAI: false,
      };

      await joinRoom(code, localPlayer);
      setRoomPlayers([{ ...localPlayer }]);
      setIsLocalReady(role === 'host');
      setStep('waiting');
    } catch (e: any) {
      setError(`连接失败: ${e?.message ?? '未知错误'}`);
    } finally {
      setIsConnecting(false);
    }
  };

  // ── Ready toggle ─────────────────────────────────────────────────────────
  const toggleReady = async () => {
    const next = !isLocalReady;
    setIsLocalReady(next);
    setRoomPlayers((prev) =>
      prev.map((p) => p.id === localPlayerId ? { ...p, isReady: next } : p)
    );
    await broadcastReady(localPlayerId, next);
  };

  // ── Host start game ───────────────────────────────────────────────────────
  const handleStartGame = async () => {
    // Fill empty slots with AI companions
    const filled = [...roomPlayers];
    let aiIndex = 1;
    while (filled.length < MAX_PLAYERS) {
      filled.push({
        id: `ai-${aiIndex}`,
        name: `幻影 ${aiIndex}`,
        role: 'guest',
        sprLevel: 0,
        isReady: true,
        isAI: true,
      });
      aiIndex++;
    }

    await broadcastGameStart('', filled);

    const state: MultiplayerState = {
      role: 'host',
      roomCode,
      localPlayerId,
      roomPlayers: filled,
      supabaseUrl,
      supabaseAnonKey,
    };
    onMultiplayerReady(state);
  };

  // ── Copy room code ────────────────────────────────────────────────────────
  const copyCode = () => {
    navigator.clipboard.writeText(roomCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const allHumanReady = roomPlayers.filter((p) => !p.isAI).every((p) => p.isReady);
  const humanCount = roomPlayers.filter((p) => !p.isAI).length;

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────

  // Step: Mode Selection
  if (step === 'mode') {
    return (
      <div className="flex h-screen bg-zinc-950 items-center justify-center p-4">
        <div className="max-w-md w-full">
          <h1 className="text-4xl font-serif text-red-600 mb-2 text-center tracking-widest">诡 舍</h1>
          <p className="text-zinc-600 text-center font-mono text-sm mb-12 tracking-widest uppercase">选择游戏模式</p>

          <div className="grid grid-cols-2 gap-4">
            <button
              onClick={onSinglePlayer}
              className="flex flex-col items-center gap-3 p-6 border border-zinc-700 hover:border-red-700 bg-zinc-900 hover:bg-zinc-800 transition-all group"
            >
              <User size={32} className="text-zinc-500 group-hover:text-red-500 transition-colors" />
              <span className="font-serif text-lg text-zinc-300">单人游戏</span>
              <span className="text-xs text-zinc-600 font-mono text-center">一人踏入诡舍<br/>队友由 AI 扮演</span>
            </button>

            <button
              onClick={() => setStep('credentials')}
              className="flex flex-col items-center gap-3 p-6 border border-zinc-700 hover:border-red-700 bg-zinc-900 hover:bg-zinc-800 transition-all group"
            >
              <Users size={32} className="text-zinc-500 group-hover:text-red-500 transition-colors" />
              <span className="font-serif text-lg text-zinc-300">联机游戏</span>
              <span className="text-xs text-zinc-600 font-mono text-center">最多 4 人同行<br/>实时共享同一噩梦</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Step: Credentials + Room Setup
  if (step === 'credentials' || step === 'room') {
    return (
      <div className="flex h-screen bg-zinc-950 items-center justify-center p-4">
        <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 p-8">
          <h2 className="text-2xl font-serif text-red-600 mb-6 flex items-center gap-2">
            <Wifi size={20} /> 联机配置
          </h2>

          {/* Supabase credentials */}
          <div className="mb-6">
            <p className="text-zinc-500 text-xs font-mono mb-3 uppercase tracking-widest">
              Supabase 配置 <span className="text-zinc-600">（免费，无需自建服务器）</span>
            </p>
            <a
              href="https://supabase.com/dashboard/projects"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-blue-500 hover:underline font-mono block mb-3"
            >
              → 获取 Supabase URL & Anon Key（免费注册）
            </a>
            <input
              className="w-full bg-black border border-zinc-700 p-2 text-zinc-200 focus:border-red-600 outline-none mb-3 font-mono text-sm"
              placeholder="https://xxxx.supabase.co"
              value={supabaseUrl}
              onChange={(e) => setSupabaseUrl(e.target.value)}
            />
            <input
              className="w-full bg-black border border-zinc-700 p-2 text-zinc-200 focus:border-red-600 outline-none font-mono text-sm"
              placeholder="eyJ... (anon public key)"
              value={supabaseAnonKey}
              onChange={(e) => setSupabaseAnonKey(e.target.value)}
            />
          </div>

          {/* Player name */}
          <div className="mb-6">
            <p className="text-zinc-500 text-xs font-mono mb-2 uppercase tracking-widest">你的名字</p>
            <input
              className="w-full bg-black border border-zinc-700 p-2 text-zinc-200 focus:border-red-600 outline-none font-mono text-sm"
              placeholder="玩家名称"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
            />
          </div>

          {/* Create / Join toggle */}
          <div className="mb-6">
            <p className="text-zinc-500 text-xs font-mono mb-2 uppercase tracking-widest">房间操作</p>
            <div className="flex gap-2 mb-3">
              {(['create', 'join'] as const).map((action) => (
                <button
                  key={action}
                  onClick={() => setRoomAction(action)}
                  className={`flex-1 py-2 font-mono text-sm border transition-colors ${
                    roomAction === action
                      ? 'bg-red-900 border-red-700 text-white'
                      : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:border-zinc-600'
                  }`}
                >
                  {action === 'create' ? '创建房间' : '加入房间'}
                </button>
              ))}
            </div>
            {roomAction === 'join' && (
              <input
                className="w-full bg-black border border-zinc-700 p-2 text-zinc-200 focus:border-red-600 outline-none font-mono text-sm uppercase"
                placeholder="输入6位房间码"
                maxLength={6}
                value={roomCodeInput}
                onChange={(e) => setRoomCodeInput(e.target.value)}
              />
            )}
          </div>

          {error && (
            <p className="text-red-500 text-xs font-mono mb-4 flex items-center gap-1">
              <WifiOff size={12} /> {error}
            </p>
          )}

          <button
            onClick={handleConnect}
            disabled={isConnecting}
            className="w-full bg-red-900 hover:bg-red-800 disabled:bg-zinc-800 disabled:text-zinc-600 text-white py-3 font-mono tracking-widest flex items-center justify-center gap-2"
          >
            {isConnecting ? (
              <><Loader2 size={16} className="animate-spin" /> 连接中...</>
            ) : (
              <><ChevronRight size={16} /> {roomAction === 'create' ? '创建并进入' : '加入房间'}</>
            )}
          </button>

          <button
            onClick={() => setStep('mode')}
            className="w-full mt-2 py-2 text-zinc-600 hover:text-zinc-400 font-mono text-xs"
          >
            ← 返回
          </button>
        </div>
      </div>
    );
  }

  // Step: Waiting Room
  return (
    <div className="flex h-screen bg-zinc-950 items-center justify-center p-4">
      <div className="max-w-md w-full">
        {/* Room Code */}
        <div className="bg-zinc-900 border border-zinc-700 p-6 mb-4 text-center">
          <p className="text-zinc-500 text-xs font-mono uppercase tracking-widest mb-2">房间码</p>
          <div className="flex items-center justify-center gap-3">
            <span className="text-4xl font-mono font-bold text-red-500 tracking-[0.3em]">{roomCode}</span>
            <button onClick={copyCode} className="text-zinc-500 hover:text-zinc-300 transition-colors">
              {copied ? <Check size={18} className="text-green-500" /> : <Copy size={18} />}
            </button>
          </div>
          <p className="text-zinc-600 text-xs font-mono mt-2">将此房间码分享给队友</p>
        </div>

        {/* Player List */}
        <div className="bg-zinc-900 border border-zinc-800 p-4 mb-4">
          <p className="text-zinc-500 text-xs font-mono uppercase tracking-widest mb-3 flex items-center gap-2">
            <Users size={12} /> 队伍 ({humanCount}/{MAX_PLAYERS})
          </p>
          <div className="space-y-2">
            {roomPlayers.map((p) => (
              <div key={p.id} className="flex items-center justify-between py-2 border-b border-zinc-800 last:border-0">
                <div className="flex items-center gap-2">
                  {p.isAI ? (
                    <Bot size={16} className="text-purple-500" />
                  ) : (
                    <User size={16} className="text-zinc-500" />
                  )}
                  <span className="font-mono text-sm text-zinc-300">
                    {p.name}
                    {p.id === localPlayerId && <span className="text-zinc-600 text-xs ml-1">(你)</span>}
                    {p.role === 'host' && <span className="text-yellow-600 text-xs ml-1">房主</span>}
                    {p.isAI && <span className="text-purple-600 text-xs ml-1">AI 伴侣</span>}
                  </span>
                </div>
                <span className={`text-xs font-mono ${p.isReady ? 'text-green-500' : 'text-zinc-600'}`}>
                  {p.isReady ? '已准备' : '未准备'}
                </span>
              </div>
            ))}

            {/* Empty slots */}
            {Array.from({ length: MAX_PLAYERS - roomPlayers.length }).map((_, i) => (
              <div key={`empty-${i}`} className="flex items-center gap-2 py-2 border-b border-zinc-800 last:border-0 opacity-30">
                <Bot size={16} className="text-zinc-600" />
                <span className="font-mono text-xs text-zinc-600 italic">空位 — 将由 AI 填充</span>
              </div>
            ))}
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-2">
          {myRole === 'guest' && (
            <button
              onClick={toggleReady}
              className={`flex-1 py-3 font-mono text-sm border transition-colors ${
                isLocalReady
                  ? 'bg-green-900/30 border-green-700 text-green-400'
                  : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:border-zinc-600'
              }`}
            >
              {isLocalReady ? '✓ 已准备' : '准备'}
            </button>
          )}

          {myRole === 'host' && (
            <button
              onClick={handleStartGame}
              disabled={!allHumanReady}
              className="flex-1 py-3 bg-red-900 hover:bg-red-800 disabled:bg-zinc-800 disabled:text-zinc-600 text-white font-mono tracking-widest flex items-center justify-center gap-2 transition-colors"
            >
              <Play size={16} /> 开始游戏
              {!allHumanReady && <span className="text-xs text-zinc-500 ml-1">（等待所有人准备）</span>}
            </button>
          )}
        </div>

        {myRole === 'guest' && (
          <p className="text-center text-zinc-600 text-xs font-mono mt-3">等待房主开始游戏...</p>
        )}
      </div>
    </div>
  );
};

export default LobbyScreen;
