import React, { useState } from 'react';
import { Attribute, PlayerProfile, PlayerStats } from '../types';
import { Shield, Zap, Brain, Eye, Loader2 } from 'lucide-react';
import { createCharacterImage } from '../services/geminiService';

interface Props {
  onComplete: (profile: PlayerProfile) => void;
}

// Config: Base stats are 3. Total sum of STR/AGI/INT allowed is 12.
// Meaning user has 12 - 9 = 3 free points to distribute among STR, AGI, INT.
// SPR is fixed at 3.
const INITIAL_VAL = 3;
const MAX_CORE_STATS_SUM = 12; 
const MAX_SINGLE_STAT = 10;
const MIN_SINGLE_STAT = 1;
const INITIAL_HP = 5;

const CharacterCreator: React.FC<Props> = ({ onComplete }) => {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [stats, setStats] = useState<PlayerStats>({
    [Attribute.STR]: INITIAL_VAL,
    [Attribute.AGI]: INITIAL_VAL,
    [Attribute.INT]: INITIAL_VAL,
    [Attribute.SPR]: INITIAL_VAL,
  });
  const [isGenerating, setIsGenerating] = useState(false);

  // Calculate sum of STR, AGI, INT only
  const currentCoreSum = stats[Attribute.STR] + stats[Attribute.AGI] + stats[Attribute.INT];
  const remainingPoints = MAX_CORE_STATS_SUM - currentCoreSum;

  const handleStatChange = (attr: Attribute, val: number) => {
    if (attr === Attribute.SPR || attr === Attribute.HP) return; // Locked stats

    const currentVal = stats[attr];
    const diff = val - currentVal;

    if (val < MIN_SINGLE_STAT) return;
    if (val > MAX_SINGLE_STAT) return;
    
    // Allow decrease, but check limit for increase
    if (diff > 0 && remainingPoints - diff < 0) return;

    setStats(prev => ({ ...prev, [attr]: val }));
  };

  const handleSubmit = async () => {
    if (remainingPoints !== 0 || !name || !desc) return;
    
    setIsGenerating(true);
    try {
      // Append context to description to ensure character focus
      const avatarUrl = await createCharacterImage(desc);
      onComplete({
        name,
        description: desc,
        stats,
        hp: INITIAL_HP,
        maxHp: INITIAL_HP,
        avatarUrl,
        inventory: ['手电筒 (微弱)', '诡异的硬币'],
        points: 0,
        history: []
      });
    } catch (error) {
      console.error(error);
      setIsGenerating(false);
    }
  };

  const getStatIcon = (attr: Attribute) => {
    switch (attr) {
      case Attribute.STR: return <Shield className="w-4 h-4" />;
      case Attribute.AGI: return <Zap className="w-4 h-4" />;
      case Attribute.INT: return <Brain className="w-4 h-4" />;
      case Attribute.SPR: return <Eye className="w-4 h-4" />;
      default: return null;
    }
  };

  const getStatName = (attr: Attribute) => {
    switch (attr) {
      case Attribute.STR: return "力量 (STR)";
      case Attribute.AGI: return "敏捷 (AGI)";
      case Attribute.INT: return "智力 (INT)";
      case Attribute.SPR: return "灵视 (SPR)";
      default: return attr;
    }
  };

  const getStatDesc = (attr: Attribute) => {
    switch (attr) {
      case Attribute.STR: return "决定你的物理破坏力与肉体抗性。";
      case Attribute.AGI: return "决定逃跑速度、潜行能力与反应神经。";
      case Attribute.INT: return "决定解谜速度、逻辑分析与机械操作。";
      case Attribute.SPR: return "【关键属性】感知超自然的能力。此属性无法手动分配，只能在接触不可名状之物时被动提升。";
      default: return "";
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen p-4 bg-zinc-950 text-zinc-200">
      <div className="w-full max-w-2xl bg-zinc-900 border border-zinc-800 p-8 shadow-2xl relative overflow-hidden">
        {/* Background ambience */}
        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-red-900 to-transparent opacity-50"></div>

        <h1 className="text-3xl font-serif text-center mb-2 text-red-500 tracking-widest uppercase">诡舍 · 幸存者登记</h1>
        <p className="text-center text-zinc-500 font-mono text-sm mb-8">“欢迎来到无限轮回。初始生命值将被锁定为 5 点。”</p>

        <div className="space-y-6">
          {/* Identity */}
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-mono text-zinc-400 uppercase mb-1">代号 / 姓名</label>
              <input 
                type="text" 
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-700 p-2 text-zinc-100 focus:border-red-500 outline-none font-serif text-lg"
                placeholder="例如：陈某"
              />
            </div>
            <div>
              <label className="block text-xs font-mono text-zinc-400 uppercase mb-1">外貌与特征</label>
              <textarea 
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-700 p-2 text-zinc-100 focus:border-red-500 outline-none h-24 text-sm"
                placeholder="例如：穿着破旧风衣的私家侦探，眼神疲惫，右手食指有烟熏痕迹。"
              />
            </div>
          </div>

          {/* Stats */}
          <div className="border-t border-zinc-800 pt-6">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-sm font-mono uppercase text-zinc-400">属性分配</h2>
              <span className={`text-sm font-mono ${remainingPoints === 0 ? 'text-green-500' : 'text-red-500'}`}>
                剩余点数: {remainingPoints} (仅限力/敏/智)
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {[Attribute.STR, Attribute.AGI, Attribute.INT, Attribute.SPR].map((attr) => (
                <div key={attr} className={`p-3 border transition-colors ${attr === Attribute.SPR ? 'bg-zinc-950/50 border-zinc-800 opacity-75' : 'bg-zinc-950 border-zinc-800 hover:border-zinc-600'}`}>
                  <div className="flex justify-between items-center mb-2">
                    <div className="flex items-center gap-2 text-red-400 font-bold">
                      {getStatIcon(attr)}
                      <span>{getStatName(attr)}</span>
                    </div>
                    <span className="text-xl font-mono">{stats[attr]}</span>
                  </div>
                  <input 
                    type="range" 
                    min={MIN_SINGLE_STAT} 
                    max={MAX_SINGLE_STAT} 
                    value={stats[attr]}
                    onChange={(e) => handleStatChange(attr, parseInt(e.target.value))}
                    disabled={attr === Attribute.SPR}
                    className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${attr === Attribute.SPR ? 'bg-zinc-800 accent-zinc-600' : 'bg-zinc-800 accent-red-600'}`}
                  />
                  <p className="text-xs text-zinc-500 mt-2 h-8 leading-relaxed">{getStatDesc(attr)}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Submit */}
          <button
            onClick={handleSubmit}
            disabled={remainingPoints !== 0 || !name || !desc || isGenerating}
            className={`w-full py-4 mt-6 font-mono font-bold tracking-widest transition-all
              ${remainingPoints === 0 && name && desc && !isGenerating
                ? 'bg-red-900 hover:bg-red-800 text-white shadow-[0_0_15px_rgba(153,27,27,0.5)]' 
                : 'bg-zinc-800 text-zinc-600 cursor-not-allowed'
              }
            `}
          >
            {isGenerating ? (
              <span className="flex items-center justify-center gap-2">
                <Loader2 className="animate-spin" /> 正在构建灵体...
              </span>
            ) : (
              "进入副本"
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CharacterCreator;