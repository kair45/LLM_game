<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# 诡舍：AI 互动文字冒险

一个带图像生成与多人联机的 AI 互动叙事游戏。启动后会进入 AI 配置界面，可选择 Gemini 或 OpenAI 兼容服务作为驱动。

## 功能一览

- 单人/多人模式切换
- 角色创建 + 头像生成（可选）
- 回合制剧情推进与结算
- 多人联机基于 Supabase Realtime，无需自建服务器
- 支持 Gemini / OpenAI 兼容（OpenAI、DeepSeek、Ollama 等）

## 本地运行

**环境要求**

- Node.js 18+

**步骤**

1. 安装依赖
   
   `npm install`

2. 启动开发服务器
   
   `npm run dev`

3. 浏览器打开
   
   `http://localhost:3000`

> 如果端口被占用，Vite 会提示新的地址，请以终端输出为准。

## AI 接入配置

启动后会弹出“AI 接入配置”窗口：

- 选择服务商（Gemini / OpenAI / DeepSeek / Ollama / 自定义）
- 填写 API Key
- 可选：在“高级设置”里填写模型名称与自定义 Base URL
- 图像模型可留空（会使用占位图，不影响主线剧情）

> 密钥仅保存在浏览器内存中，不会上传到任何服务器。

## 多人联机（Supabase）

在大厅选择“多人模式”，需要填写：

- Supabase URL
- Supabase Anon Key

获取地址：<https://supabase.com/dashboard/projects>

该项目使用 Supabase Realtime Broadcast，不需要额外后端服务。

## 构建与预览

- 构建产物
  
  `npm run build`

- 本地预览构建结果
  
  `npm run preview`

> 预览地址会在终端输出。

## 常见问题

- 进入后一直停留在 AI 配置：需要填写有效的 API Key。
- 头像生成失败：请确认图像模型可用，或留空关闭生图。
- 多人连接失败：检查 Supabase URL/Anon Key 是否正确，项目是否启用 Realtime。
