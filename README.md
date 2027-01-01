# AI聊天部署方案 GitHub+Render+谷歌登录
## 现状
商店: Render部署, 仓库 venuesona-source/muse-invite-shop, Node server.js, Supabase存订单。AI聊天照此模式新建仓库 ai-chat, Render免费Web Service。
## 架构
- 前端 public/index.html 单页: 单框key识别(AQ./AIza=Gemini, 其他试Adaption), 模型选择, 7种换风格, 聊天
- 后端 server.js Node零依赖: /api/chat转发Gemini/Adaption(流式抢答), /api/models识别, /auth/google谷歌OAuth, /api/history按账号存取
- 存储: Supabase免费表 ai_chat_users(email,key加密,style), ai_chat_messages(email,role,content,model,ts)。key加密存, 不明文。
- 登录: Google OAuth需boss在Google Cloud建OAuth客户端, 填回调 https://<render域名>/auth/google/callback
## 免费额度
Render免费750h/月会休眠冷启动30s; Supabase免费500MB; 谷歌OAuth免费。不要绑卡, Render绑卡才领$15先不绑。
## boss要做
1. GitHub确认新建仓库 ai-chat (Muse可代建需授权)
2. Google Cloud建OAuth客户端填回调, 把ClientID/Secret填Render环境变量(安全卡)
3. Render新建Web Service连仓库, 填环境变量
4. Supabase建两张表(给SQL)

## 2027-01-01 完整实现
server.js+public/index.html 已完整: 单框识别/模型/7风格/谷歌OAuth/记忆key加密存Supabase/转发抢答。本地测通 /health /api/me /。
名称 agent智能聊天。目标地址 chat.venuesona.com（boss 2027-01-01 23:11 选子域名）。
独立Render服务绑子域名 chat.venuesona.com，不动商店 venuesona.com 首页。DNS 加 CNAME chat -> Render 服务域名（以 Render 面板给值为准），Google OAuth 回调填 https://chat.venuesona.com/auth/google/callback（Render 临时域名回调一并填）。
GitHub新建仓库被集成403拦: Resource not accessible by integration。需boss新建 agent-ai-chat 仓库并在Claude GitHub App勾选, 或浏览器代建。
