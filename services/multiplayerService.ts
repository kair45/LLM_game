/**
 * multiplayerService.ts
 * Supabase Realtime Broadcast wrapper for 诡舍 multiplayer.
 * No DB tables required — uses ephemeral broadcast channels only.
 */

import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  BroadcastEvent,
  BroadcastEventType,
  GuestActionPayload,
  GMResponsePayload,
  PrivateInsightPayload,
  RoomPlayer,
  ProcessedResponse,
} from '../types';

// ─── Singleton State ─────────────────────────────────────────────────────────

let supabase: SupabaseClient | null = null;
let mainChannel: RealtimeChannel | null = null;
let privateChannel: RealtimeChannel | null = null; // per-player private channel
let _localPlayerId: string = '';
let _roomCode: string = '';

// ─── Listener Registries ─────────────────────────────────────────────────────

type Listener<T> = (event: BroadcastEvent<T>) => void;

const listeners: Partial<Record<BroadcastEventType, Listener<any>[]>> = {};

function emit<T>(type: BroadcastEventType, event: BroadcastEvent<T>) {
  (listeners[type] ?? []).forEach((fn) => fn(event));
}

export function on<T>(type: BroadcastEventType, fn: Listener<T>) {
  if (!listeners[type]) listeners[type] = [];
  listeners[type]!.push(fn as Listener<any>);
}

export function off<T>(type: BroadcastEventType, fn: Listener<T>) {
  if (!listeners[type]) return;
  listeners[type] = listeners[type]!.filter((f) => f !== fn);
}

// ─── Init & Connect ───────────────────────────────────────────────────────────

export function initMultiplayer(url: string, anonKey: string) {
  supabase = createClient(url, anonKey);
}

/**
 * Create or join the room channel. Returns true when subscription is live.
 */
export async function joinRoom(
  roomCode: string,
  localPlayer: RoomPlayer
): Promise<void> {
  if (!supabase) throw new Error('multiplayerService: call initMultiplayer() first');

  _localPlayerId = localPlayer.id;
  _roomCode = roomCode;

  const channelName = `guishe-room-${roomCode}`;
  mainChannel = supabase.channel(channelName, {
    config: { broadcast: { self: false } },
  });

  // Attach all broadcast listeners
  mainChannel
    .on('broadcast', { event: 'player_joined' }, (msg) =>
      emit('player_joined', msg.payload as BroadcastEvent)
    )
    .on('broadcast', { event: 'player_left' }, (msg) =>
      emit('player_left', msg.payload as BroadcastEvent)
    )
    .on('broadcast', { event: 'player_ready' }, (msg) =>
      emit('player_ready', msg.payload as BroadcastEvent)
    )
    .on('broadcast', { event: 'game_start' }, (msg) =>
      emit('game_start', msg.payload as BroadcastEvent)
    )
    .on('broadcast', { event: 'gm_response' }, (msg) =>
      emit('gm_response', msg.payload as BroadcastEvent)
    )
    .on('broadcast', { event: 'player_action' }, (msg) =>
      emit('player_action', msg.payload as BroadcastEvent)
    );

  await new Promise<void>((resolve, reject) => {
    mainChannel!.subscribe((status, err) => {
      if (status === 'SUBSCRIBED') resolve();
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') reject(err ?? new Error(status));
    });
  });

  // Announce arrival
  await broadcast<RoomPlayer>('player_joined', localPlayer);

  // Private channel for GM_PRIVATE insights
  const privChannelName = `guishe-private-${roomCode}-${localPlayer.id}`;
  privateChannel = supabase.channel(privChannelName, {
    config: { broadcast: { self: false } },
  });
  privateChannel
    .on('broadcast', { event: 'private_insight' }, (msg) =>
      emit('private_insight', msg.payload as BroadcastEvent)
    );
  await new Promise<void>((resolve, reject) => {
    privateChannel!.subscribe((status, err) => {
      if (status === 'SUBSCRIBED') resolve();
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') reject(err ?? new Error(status));
    });
  });
}

// ─── Generic Broadcast Helper ─────────────────────────────────────────────────

async function broadcast<T>(type: BroadcastEventType, payload: T) {
  if (!mainChannel) throw new Error('Not connected to a room');
  const event: BroadcastEvent<T> = { type, senderId: _localPlayerId, payload };
  await mainChannel.send({ type: 'broadcast', event: type, payload: event });
}

// ─── Public Send Functions ────────────────────────────────────────────────────

/** Guest → Host: send player action text */
export async function sendPlayerAction(text: string, playerId: string, playerName: string) {
  const payload: GuestActionPayload = { text, playerId, playerName };
  await broadcast<GuestActionPayload>('player_action', payload);
}

/** Host → All: broadcast GM response for a specific player */
export async function broadcastGMResponse(
  targetPlayerId: string,
  response: ProcessedResponse
) {
  const payload: GMResponsePayload = { targetPlayerId, response };
  await broadcast<GMResponsePayload>('gm_response', payload);
}

/**
 * Host → specific player: send private GM insight.
 * Uses the target player's dedicated private channel.
 */
export async function sendPrivateInsight(
  targetPlayerId: string,
  content: string,
  roomCode: string
) {
  if (!supabase) return;
  const privChannelName = `guishe-private-${roomCode}-${targetPlayerId}`;
  const ch = supabase.channel(privChannelName, { config: { broadcast: { self: false } } });
  await new Promise<void>((res) => ch.subscribe((s) => s === 'SUBSCRIBED' && res()));
  const event: BroadcastEvent<PrivateInsightPayload> = {
    type: 'private_insight',
    senderId: _localPlayerId,
    payload: { targetPlayerId, content },
  };
  await ch.send({ type: 'broadcast', event: 'private_insight', payload: event });
  // Unsubscribe immediately — ephemeral send-only channel
  await supabase.removeChannel(ch);
}

/** Host → All: signal game has started */
export async function broadcastGameStart(scenarioInput: string, allPlayers: RoomPlayer[]) {
  await broadcast('game_start', { scenarioInput, allPlayers });
}

/** Broadcast ready status */
export async function broadcastReady(playerId: string, isReady: boolean) {
  await broadcast('player_ready', { playerId, isReady });
}

// ─── Cleanup ─────────────────────────────────────────────────────────────────

export async function leaveRoom() {
  if (!supabase) return;
  await broadcast('player_left', { playerId: _localPlayerId });
  if (mainChannel) await supabase.removeChannel(mainChannel);
  if (privateChannel) await supabase.removeChannel(privateChannel);
  mainChannel = null;
  privateChannel = null;
  // Clear listeners
  (Object.keys(listeners) as BroadcastEventType[]).forEach((k) => { listeners[k] = []; });
}

export function getRoomCode() { return _roomCode; }
export function getLocalPlayerId() { return _localPlayerId; }
