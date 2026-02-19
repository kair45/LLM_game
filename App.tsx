import React, { useState } from 'react';
import { GamePhase, PlayerProfile, ChatMessage, Attribute, MultiplayerState } from './types';
import CharacterCreator from './components/CharacterCreator';
import GameInterface from './components/GameInterface';
import HubInterface from './components/HubInterface';
import ApiKeyModal from './components/ApiKeyModal';
import LobbyScreen from './components/LobbyScreen';
import { summarizeAdventure } from './services/geminiService';
import { AIConfig, setAIConfig } from './services/aiConfig';
import { leaveRoom } from './services/multiplayerService';
import { Loader2, Crown } from 'lucide-react';

const App: React.FC = () => {
  const [phase, setPhase] = useState<GamePhase>(GamePhase.API_KEY);
  const [player, setPlayer] = useState<PlayerProfile | null>(null);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [multiplayerState, setMultiplayerState] = useState<MultiplayerState | undefined>(undefined);

  const handleConfigSubmit = (config: AIConfig) => {
    setAIConfig(config);
    setPhase(GamePhase.LOBBY);
  };

  // Single-player path from lobby
  const handleSinglePlayer = () => {
    setMultiplayerState(undefined);
    setPhase(GamePhase.CHAR_CREATION);
  };

  // Multiplayer ready: both host and guest proceed to char creation
  const handleMultiplayerReady = (state: MultiplayerState) => {
    setMultiplayerState(state);
    setPhase(GamePhase.CHAR_CREATION);
  };

  const handleCharacterComplete = (profile: PlayerProfile) => {
    setPlayer(profile);
    setPhase(GamePhase.GAME_LOOP);
  };

  const handleGameOver = () => {
    setPhase(GamePhase.ENDING);
  };

  const handleScenarioComplete = async (updatedPlayer: PlayerProfile, logs: ChatMessage[]) => {
    setIsSummarizing(true);
    let playerWithHistory: PlayerProfile;
    
    try {
        const summary = await summarizeAdventure(logs);
        playerWithHistory = {
            ...updatedPlayer,
            history: [...updatedPlayer.history, summary]
        };
    } catch (e) {
        console.error("Summary failed", e);
        playerWithHistory = updatedPlayer;
    } finally {
        setPlayer(playerWithHistory!);
        setIsSummarizing(false);
        
        // CHECK FOR TRUE ENDING HERE (After Settlement)
        if (playerWithHistory!.stats[Attribute.SPR] >= 50) {
            setPhase(GamePhase.TRUE_ENDING);
        } else {
            setPhase(GamePhase.HUB);
        }
    }
  };

  const handleNextEpisode = () => {
    if (player) {
      // Restore HP for the new run
      setPlayer({ ...player, hp: player.maxHp });
    }
    setPhase(GamePhase.GAME_LOOP);
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      
      {/* Provider / API Key Config */}
      {phase === GamePhase.API_KEY && (
        <ApiKeyModal onSubmit={handleConfigSubmit} />
      )}

      {/* Lobby: single player vs multiplayer selection */}
      {phase === GamePhase.LOBBY && (
        <LobbyScreen
          playerName=""
          onSinglePlayer={handleSinglePlayer}
          onMultiplayerReady={handleMultiplayerReady}
        />
      )}

      {/* Loading Overlay for Summary */}
      {isSummarizing && (
        <div className="fixed inset-0 bg-black/90 z-50 flex flex-col items-center justify-center">
            <Loader2 className="w-12 h-12 text-red-600 animate-spin mb-4" />
            <p className="font-serif text-xl tracking-widest text-zinc-300">正在结算因果...</p>
        </div>
      )}

      {phase === GamePhase.CHAR_CREATION && (
        <CharacterCreator onComplete={handleCharacterComplete} />
      )}

      {phase === GamePhase.GAME_LOOP && player && (
        <GameInterface 
            player={player} 
            onGameOver={handleGameOver} 
            onScenarioComplete={handleScenarioComplete}
            multiplayerState={multiplayerState}
        />
      )}

      {phase === GamePhase.HUB && player && (
        <HubInterface 
            player={player} 
            onUpdatePlayer={setPlayer}
            onNextEpisode={handleNextEpisode}
        />
      )}

      {phase === GamePhase.ENDING && (
        <div className="flex items-center justify-center h-screen flex-col bg-black">
          <h1 className="text-6xl text-red-600 font-serif mb-4 glitch-text font-bold">死 亡</h1>
          <p className="text-zinc-500 font-mono mb-2">诡舍吞噬了你的灵魂。</p>
          <p className="text-zinc-700 text-sm font-mono">ID: {player?.name} | 积分: {player?.points}</p>
          <button 
            onClick={() => { leaveRoom().finally(() => window.location.reload()); }}
            className="mt-12 px-8 py-3 border border-zinc-700 hover:border-red-600 text-zinc-400 hover:text-red-600 transition-colors uppercase tracking-widest"
          >
            重启轮回
          </button>
        </div>
      )}

      {phase === GamePhase.TRUE_ENDING && (
        <div className="flex items-center justify-center h-screen flex-col bg-zinc-950 text-center p-4">
          <div className="mb-6 animate-bounce text-yellow-500">
             <Crown size={64} />
          </div>
          <h1 className="text-5xl md:text-7xl text-yellow-500 font-serif mb-6 font-bold tracking-wider drop-shadow-[0_0_15px_rgba(234,179,8,0.5)]">
            诡舍之主
          </h1>
          <p className="text-zinc-300 font-serif text-xl max-w-2xl leading-relaxed mb-4">
            你的灵视洞穿了所有的虚妄。<br/>
            轮回已经结束，因为你成为了规则本身。
          </p>
          <div className="bg-zinc-900 border border-yellow-900/50 p-6 rounded-lg mt-8">
            <p className="text-yellow-700 text-sm font-mono uppercase tracking-widest mb-2">Eternity Log</p>
            <p className="text-zinc-500 text-sm font-mono">Subject: {player?.name}</p>
            <p className="text-zinc-500 text-sm font-mono">Spirit Level: {player?.stats.SPR}</p>
            <p className="text-zinc-500 text-sm font-mono">Cycles Endured: {player?.history.length}</p>
          </div>
          <button 
            onClick={() => { leaveRoom().finally(() => window.location.reload()); }}
            className="mt-12 px-8 py-3 bg-yellow-900/20 border border-yellow-700 hover:bg-yellow-900/40 text-yellow-500 transition-colors uppercase tracking-widest font-mono"
          >
            重塑世界 (New Game)
          </button>
        </div>
      )}
    </div>
  );
};

export default App;