export enum Attribute {
  STR = 'STR', // Strength
  AGI = 'AGI', // Agility
  INT = 'INT', // Intelligence
  SPR = 'SPR', // Spirit Vision (灵视)
  HP = 'HP',   // Health Points
}

export interface PlayerStats {
  [Attribute.STR]: number;
  [Attribute.AGI]: number;
  [Attribute.INT]: number;
  [Attribute.SPR]: number;
}

export interface PlayerProfile {
  name: string;
  description: string;
  stats: PlayerStats;
  hp: number;
  maxHp: number;
  avatarUrl?: string;
  inventory: string[];
  points: number; // Currency
  history: string[]; // Past scenario summaries
}

export enum MessageType {
  SYSTEM = 'SYSTEM',
  USER = 'USER',
  GM_PUBLIC = 'GM_PUBLIC', 
  GM_PRIVATE = 'GM_PRIVATE', // High SPR hallucinations
  ROLL = 'ROLL',
  STAT_CHANGE = 'STAT_CHANGE',
  INVENTORY = 'INVENTORY'
}

export interface ChatMessage {
  id: string;
  type: MessageType;
  content: string;
  timestamp: number;
  rollDetails?: {
    stat: Attribute;
    target: number;
    rolled: number;
    success: boolean;
    diceExpression?: string;
  };
}

export enum GamePhase {
  API_KEY = 'API_KEY',
  LOBBY = 'LOBBY',
  CHAR_CREATION = 'CHAR_CREATION',
  GAME_LOOP = 'GAME_LOOP',
  HUB = 'HUB', 
  ENDING = 'ENDING',
  TRUE_ENDING = 'TRUE_ENDING', // New Phase
}

// ─── Multiplayer Types ────────────────────────────────────────────────────────

export type RoomRole = 'host' | 'guest';

export interface RoomPlayer {
  id: string;          // UUID generated client-side
  name: string;
  sprLevel: number;    // Used for GM_PRIVATE filtering
  role: RoomRole;
  avatarUrl?: string;
  isReady: boolean;
  isAI: boolean;       // true = AI-controlled NPC companion
}

export type BroadcastEventType =
  | 'player_joined'
  | 'player_left'
  | 'player_ready'
  | 'game_start'
  | 'gm_response'          // host → all: ProcessedResponse for a specific target player
  | 'player_action'        // guest → host: player typed an action
  | 'private_insight';     // host → specific player: GM_PRIVATE content filtered by SPR

export interface BroadcastEvent<T = unknown> {
  type: BroadcastEventType;
  senderId: string;
  payload: T;
}

// Payload shapes
export interface GuestActionPayload {
  text: string;
  playerId: string;
  playerName: string;
}

export interface GMResponsePayload {
  targetPlayerId: string;       // which player this response is for
  response: ProcessedResponse;
}

export interface PrivateInsightPayload {
  targetPlayerId: string;
  content: string;
}

export interface MultiplayerState {
  role: RoomRole | null;
  roomCode: string | null;
  localPlayerId: string;
  roomPlayers: RoomPlayer[];
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export interface ToolCall {
    name: string;
    args: any;
}

export interface ProcessedResponse {
  messages: ChatMessage[];
  toolCalls: ToolCall[]; // Raw calls for React to execute state updates
  isGameOver?: boolean;
  isScenarioComplete?: boolean;
}