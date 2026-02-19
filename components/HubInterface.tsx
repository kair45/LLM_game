import React, { useState, useMemo } from 'react';
import { PlayerProfile, Attribute } from '../types';
import { updateAvatarImage } from '../services/geminiService';
import { ShoppingBag, Play, RefreshCw, Archive, Sparkles, PlusCircle, Lock } from 'lucide-react';

interface Props {
  player: PlayerProfile;
  onUpdatePlayer: (p: PlayerProfile) => void;
  onNextEpisode: () => void;
}

interface ShopItem {
    name: string;
    cost: number;
    desc: string;
    minSpr: number;
}

const ALL_SHOP_ITEMS: ShopItem[] = [
  // Tier 0: Starter
  { name: "理智针剂 (小)", cost: 200, desc: "恢复少量 SAN 值，减少幻觉。", minSpr: 0 },
  { name: "战术匕首", cost: 500, desc: "一把锋利的冷兵器，增加近战判定优势。", minSpr: 0 },
  { name: "夜视仪 (民用)", cost: 400, desc: "在黑暗环境中看得更清楚。", minSpr: 0 },
  { name: "新式风衣", cost: 300, desc: "仅仅是一件衣服，但也许能改变你的形象？", minSpr: 0 },
  
  // Tier 1: Awakened (SPR >= 10)
  { name: "古旧护身符", cost: 800, desc: "也许能抵挡一次致命的灵异攻击。", minSpr: 10 },
  { name: "肾上腺素强化剂", cost: 1000, desc: "在下次判定失败时，强制重投一次。", minSpr: 10 },
  { name: "灵视药剂", cost: 500, desc: "临时提升灵视，但可能导致理智下降。", minSpr: 10 },

  // Tier 2: Seer (SPR >= 25)
  { name: "被诅咒的左轮手枪", cost: 2000, desc: "对灵体造成巨大伤害，但每开一枪消耗自身生命。", minSpr: 25 },
  { name: "不可名状的肉块", cost: 1500, desc: "食用后大幅回复生命，副作用未知。", minSpr: 25 },
  { name: "黄衣之王的剧本残页", cost: 3000, desc: "阅读后获得禁忌的知识 (大幅提升INT/SPR)。", minSpr: 25 },

  // Tier 3: Master (SPR >= 40)
  { name: "虚空之匙", cost: 5000, desc: "可以直接开启通往副本核心的捷径。", minSpr: 40 },
  { name: "旧日支配者的契约", cost: 9999, desc: "？？？", minSpr: 40 },
];

const HubInterface: React.FC<Props> = ({ player, onUpdatePlayer, onNextEpisode }) => {
  const [activeTab, setActiveTab] = useState<'status' | 'shop' | 'avatar'>('status');
  const [isUpdatingAvatar, setIsUpdatingAvatar] = useState(false);
  const [avatarPrompt, setAvatarPrompt] = useState('');

  const currentSpr = player.stats[Attribute.SPR];

  const visibleShopItems = useMemo(() => {
    return ALL_SHOP_ITEMS.filter(item => {
        // Show item if player meets requirement OR is close to meeting it (teaser)
        return item.minSpr <= currentSpr + 5;
    });
  }, [currentSpr]);

  const handleBuy = (item: ShopItem) => {
    if (currentSpr < item.minSpr) return; // Anti-cheat

    if (player.points >= item.cost) {
      onUpdatePlayer({
        ...player,
        points: player.points - item.cost,
        inventory: [...player.inventory, item.name]
      });
      alert(`购买成功: ${item.name}`);
    } else {
      alert("积分不足！");
    }
  };

  const handleSell = (itemName: string) => {
    const idx = player.inventory.indexOf(itemName);
    if (idx > -1) {
        const updatedInv = [...player.inventory];
        updatedInv.splice(idx, 1);
        onUpdatePlayer({
            ...player,
            inventory: updatedInv,
            points: player.points + 50 // Flat sell price
        });
    }
  };

  const handleAvatarUpdate = async () => {
    if (!player.avatarUrl || !avatarPrompt) return;
    setIsUpdatingAvatar(true);
    try {
        const newUrl = await updateAvatarImage(player.avatarUrl, avatarPrompt);
        onUpdatePlayer({
            ...player,
            avatarUrl: newUrl
        });
        setAvatarPrompt('');
    } catch (e) {
        console.error(e);
        alert("形象重构失败，可能是灵能干扰。");
    } finally {
        setIsUpdatingAvatar(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-200 font-sans flex flex-col items-center p-4 sm:p-8">
      
      <header className="w-full max-w-5xl flex justify-between items-center mb-8 border-b border-zinc-800 pb-4">
        <h1 className="text-2xl font-serif text-zinc-100 tracking-widest">诡舍 · 私人领域</h1>
        <div className="flex gap-4 text-sm font-mono">
           <span className="text-yellow-500">积分: {player.points}</span>
           <span className="text-zinc-500">存活轮次: {player.history.length}</span>
        </div>
      </header>

      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Left Col: Avatar & Status */}
        <div className="bg-zinc-900 border border-zinc-800 p-6 flex flex-col gap-6 h-fit">
            <div className="relative aspect-[3/4] w-full overflow-hidden border border-zinc-700">
                {player.avatarUrl && (
                    <img src={player.avatarUrl} className="w-full h-full object-cover" alt="Avatar" />
                )}
                <div className="absolute bottom-0 left-0 w-full bg-black/60 p-2 text-center font-serif text-lg">
                    {player.name}
                </div>
            </div>
            
            <div className="grid grid-cols-2 gap-2 text-center">
                <div className="bg-black p-2 border border-zinc-800">
                    <div className="text-xs text-zinc-500">力量</div>
                    <div className="font-mono">{player.stats.STR}</div>
                </div>
                <div className="bg-black p-2 border border-zinc-800">
                    <div className="text-xs text-zinc-500">敏捷</div>
                    <div className="font-mono">{player.stats.AGI}</div>
                </div>
                <div className="bg-black p-2 border border-zinc-800">
                    <div className="text-xs text-zinc-500">智力</div>
                    <div className="font-mono">{player.stats.INT}</div>
                </div>
                <div className="bg-purple-900/20 p-2 border border-purple-900/50">
                    <div className="text-xs text-purple-400">灵视</div>
                    <div className="font-mono text-purple-300">{player.stats.SPR}</div>
                </div>
            </div>

            <button 
                onClick={onNextEpisode}
                className="w-full bg-red-900 hover:bg-red-800 text-white py-4 font-bold tracking-widest uppercase flex items-center justify-center gap-2 transition-all shadow-[0_0_15px_rgba(153,27,27,0.3)] hover:shadow-[0_0_25px_rgba(153,27,27,0.6)]"
            >
                <Play size={18} /> 开启下一轮回
            </button>
        </div>

        {/* Right Col: Tabs */}
        <div className="lg:col-span-2 flex flex-col gap-4">
            
            {/* Tab Nav */}
            <div className="flex border-b border-zinc-800">
                <button 
                    onClick={() => setActiveTab('status')}
                    className={`px-6 py-3 font-mono text-sm transition-colors ${activeTab === 'status' ? 'border-b-2 border-red-600 text-white' : 'text-zinc-500 hover:text-zinc-300'}`}
                >
                    <Archive className="inline w-4 h-4 mr-2" /> 
                    背包 & 档案
                </button>
                <button 
                    onClick={() => setActiveTab('shop')}
                    className={`px-6 py-3 font-mono text-sm transition-colors ${activeTab === 'shop' ? 'border-b-2 border-red-600 text-white' : 'text-zinc-500 hover:text-zinc-300'}`}
                >
                    <ShoppingBag className="inline w-4 h-4 mr-2" /> 
                    黑市交易
                </button>
                <button 
                    onClick={() => setActiveTab('avatar')}
                    className={`px-6 py-3 font-mono text-sm transition-colors ${activeTab === 'avatar' ? 'border-b-2 border-red-600 text-white' : 'text-zinc-500 hover:text-zinc-300'}`}
                >
                    <RefreshCw className="inline w-4 h-4 mr-2" /> 
                    形象重构
                </button>
            </div>

            {/* Content Area */}
            <div className="bg-zinc-900 border border-zinc-800 p-6 min-h-[400px]">
                
                {activeTab === 'status' && (
                    <div className="space-y-6">
                        <div>
                            <h3 className="text-sm font-mono uppercase text-zinc-500 mb-2">背包物品</h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {player.inventory.map((item, idx) => (
                                    <div key={idx} className="flex justify-between items-center bg-black p-3 border border-zinc-800">
                                        <span>{item}</span>
                                        <button onClick={() => handleSell(item)} className="text-xs text-red-400 hover:text-red-300 underline">出售</button>
                                    </div>
                                ))}
                                {player.inventory.length === 0 && <span className="text-zinc-600 italic">空空如也...</span>}
                            </div>
                        </div>
                        
                        <div>
                            <h3 className="text-sm font-mono uppercase text-zinc-500 mb-2">轮回档案</h3>
                            <div className="space-y-2 max-h-60 overflow-y-auto pr-2">
                                {player.history.map((log, idx) => (
                                    <div key={idx} className="bg-zinc-950/50 p-3 text-sm text-zinc-400 border-l-2 border-zinc-700">
                                        <span className="text-xs block text-zinc-600 mb-1">记录 #{idx + 1}</span>
                                        {log}
                                    </div>
                                ))}
                                {player.history.length === 0 && <span className="text-zinc-600 italic">暂无记录</span>}
                            </div>
                        </div>
                    </div>
                )}

                {activeTab === 'shop' && (
                    <div className="grid grid-cols-1 gap-3">
                        <div className="text-xs text-zinc-500 mb-2 italic">灵视越高，能看到的“特供商品”越多...</div>
                        {visibleShopItems.map((item, idx) => {
                            const isLocked = currentSpr < item.minSpr;
                            return (
                                <div key={idx} className={`flex justify-between items-center p-4 border transition-colors ${isLocked ? 'bg-zinc-950 border-zinc-800 opacity-50' : 'bg-zinc-950 border-zinc-800 hover:border-zinc-600'}`}>
                                    <div>
                                        <div className="font-bold text-zinc-200 flex items-center gap-2">
                                            {item.name}
                                            {isLocked && <Lock size={12} className="text-zinc-500" />}
                                            {item.minSpr >= 25 && !isLocked && <Sparkles size={12} className="text-purple-500" />}
                                        </div>
                                        <div className="text-xs text-zinc-500">{isLocked ? "???" : item.desc}</div>
                                        {isLocked && <div className="text-xs text-red-900 mt-1">需要灵视: {item.minSpr}</div>}
                                    </div>
                                    <button 
                                        onClick={() => handleBuy(item)}
                                        disabled={isLocked}
                                        className={`flex items-center gap-1 px-3 py-1 text-sm font-mono border ${isLocked ? 'border-zinc-800 text-zinc-700 cursor-not-allowed' : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-600'}`}
                                    >
                                        <span className={isLocked ? "text-zinc-700" : "text-yellow-500"}>{item.cost}</span>
                                        <PlusCircle size={14} />
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                )}

                {activeTab === 'avatar' && (
                    <div className="flex flex-col gap-4">
                        <div className="bg-zinc-950 p-4 border border-zinc-800 text-sm text-zinc-400">
                            <p className="mb-2">“你可以通过消耗精神力，让诡舍重塑你在认知中的形态。”</p>
                            <ul className="list-disc list-inside text-zinc-500 text-xs space-y-1">
                                <li>基于现有头像进行修改</li>
                                <li>描述你需要改变的特征（如：穿上了黑色风衣，戴上了防毒面具）</li>
                                <li>AI将保留你的面部特征，但改变装束或环境</li>
                            </ul>
                        </div>
                        
                        <textarea
                            value={avatarPrompt}
                            onChange={(e) => setAvatarPrompt(e.target.value)}
                            placeholder="描述你的新外观变化..."
                            className="w-full h-32 bg-black border border-zinc-700 p-3 text-zinc-200 focus:border-red-600 outline-none"
                        />
                        
                        <button
                            onClick={handleAvatarUpdate}
                            disabled={isUpdatingAvatar || !avatarPrompt}
                            className="w-full py-3 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-white font-mono flex justify-center items-center gap-2"
                        >
                            {isUpdatingAvatar ? (
                                <><RefreshCw className="animate-spin" /> 重构中...</>
                            ) : (
                                <><Sparkles size={16} /> 确认重构</>
                            )}
                        </button>
                    </div>
                )}

            </div>
        </div>

      </div>
    </div>
  );
};

export default HubInterface;