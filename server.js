const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const PORT=process.env.PORT||3000;
const SECRET=process.env.SESSION_SECRET||'dev-secret-change-me';
const KEY_SECRET=process.env.KEY_SECRET||SECRET;
const SUPA_URL=process.env.SUPABASE_URL,SUPA_KEY=process.env.SUPABASE_SERVICE_KEY;
const GID=process.env.GOOGLE_CLIENT_ID,GSECRET=process.env.GOOGLE_CLIENT_SECRET;
const mem={users:{},messages:[]};
function sign(v){return crypto.createHmac('sha256',SECRET).update(v).digest('base64url')}
function session(req){const c=(req.headers.cookie||'').match(/sess=([^;]+)/);if(!c)return null;try{const [d,s]=c[1].split('.');if(sign(d)!==s)return null;return JSON.parse(Buffer.from(d,'base64url'))}catch{return null}}
function setSess(res,user){const d=Buffer.from(JSON.stringify(user)).toString('base64url');res.setHeader('Set-Cookie',`sess=${d}.${sign(d)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000`)}
function enc(text){const key=crypto.createHash('sha256').update(KEY_SECRET).digest();const iv=crypto.randomBytes(12);const c=crypto.createCipheriv('aes-256-gcm',key,iv);const e=Buffer.concat([c.update(text,'utf8'),c.final()]);return [iv,c.getAuthTag(),e].map(b=>b.toString('base64url')).join('.')}
function dec(s){try{const [iv,tag,e]=s.split('.').map(x=>Buffer.from(x,'base64url'));const key=crypto.createHash('sha256').update(KEY_SECRET).digest();const d=crypto.createDecipheriv('aes-256-gcm',key,iv);d.setAuthTag(tag);return Buffer.concat([d.update(e),d.final()]).toString()}catch{return null}}
async function supa(table,method,body,query=''){if(!SUPA_URL||!SUPA_KEY)return null;const r=await fetch(`${SUPA_URL}/rest/v1/${table}${query}`,{method,headers:{apikey:SUPA_KEY,Authorization:`Bearer ${SUPA_KEY}`,'Content-Type':'application/json',Prefer:'return=representation,resolution=merge-duplicates'},body:body?JSON.stringify(body):undefined});if(!r.ok)throw new Error(await r.text());return r.json().catch(()=>[])}
async function saveUser(email,data){if(SUPA_URL){await supa('ai_chat_users','POST',{email,...data,updated_at:new Date().toISOString()},'?on_conflict=email')}else mem.users[email]={email,...mem.users[email],...data}}
async function getUser(email){if(SUPA_URL){const r=await supa('ai_chat_users','GET',null,`?email=eq.${encodeURIComponent(email)}`);return r&&r[0]}return mem.users[email]}
async function saveMsg(email,role,content,model){if(SUPA_URL)await supa('ai_chat_messages','POST',{email,role,content,model});else mem.messages.push({email,role,content,model,created_at:new Date().toISOString()})}
async function getMsgs(email){if(SUPA_URL)return await supa('ai_chat_messages','GET',null,`?email=eq.${encodeURIComponent(email)}&order=created_at.asc&limit=200`);return mem.messages.filter(m=>m.email===email)}
function json(res,code,obj){res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(obj))}
function body(req){return new Promise(r=>{let d='';req.on('data',c=>d+=c);req.on('end',()=>{try{r(JSON.parse(d||'{}'))}catch{r({})}})})}
const GEMINI_MODELS=['gemini-4-hydrogen','gemini-helium','gemini-3.8-flash','gemini-3.5-flash-lite'];
async function identify(key){
 if(/^(AQ\.|AIza)/.test(key)){const r=await fetch('https://generativelanguage.googleapis.com/v1beta/models',{headers:{'x-goog-api-key':key}});if(!r.ok)throw new Error('Gemini key无效 '+r.status);const j=await r.json();const models=(j.models||[]).map(m=>m.name.replace('models/','')).filter(m=>m.includes('gemini'));return{provider:'gemini',models:models.length?models:GEMINI_MODELS}}
 const r=await fetch('https://api.prod.adaptionlabs.ai/api/v1/models',{headers:{Authorization:`Bearer ${key}`}});if(!r.ok)throw new Error('Adaption key无效 '+r.status);const j=await r.json();const models=(j.data||j.models||[]).map(m=>m.id||m.name).filter(Boolean);return{provider:'adaption',models};
}
async function chatGemini(key,model,messages){
 const contents=messages.map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.content}]}));
 const tryModel=async(m)=>{const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),25000);try{const r=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`,{method:'POST',headers:{'x-goog-api-key':key,'Content-Type':'application/json'},body:JSON.stringify({contents,generationConfig:{maxOutputTokens:2048}}),signal:ctl.signal});const j=await r.json();if(!r.ok)throw new Error(j.error?.message||r.status);return j.candidates?.[0]?.content?.parts?.map(p=>p.text).join('')||''}finally{clearTimeout(t)}};
 try{return{text:await tryModel(model),model}}catch(e){for(const m of ['gemini-3.5-flash-lite','gemini-helium']){if(m!==model){try{return{text:await tryModel(m),model:m}}catch{}}}throw e}
}
async function chatAdaption(key,model,messages){
 const r=await fetch('https://api.prod.adaptionlabs.ai/api/v1/chat/completions',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({model,messages,max_tokens:2048})});
 const j=await r.json();if(!r.ok)throw new Error(j.error?.message||JSON.stringify(j).slice(0,200));return{text:j.choices?.[0]?.message?.content||'',model};
}
http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://x');const user=session(req);
 try{
  if(url.pathname==='/health')return res.end('ok');
  if(url.pathname==='/auth/google'){
   if(!GID)return json(res,501,{error:'未配置 GOOGLE_CLIENT_ID'});
   const redirect=`${url.origin==='http://x'?'https://'+req.headers.host:url.origin}/auth/google/callback`;
   const p=new URLSearchParams({client_id:GID,redirect_uri:redirect,response_type:'code',scope:'openid email profile',access_type:'online'});
   res.writeHead(302,{Location:`https://accounts.google.com/o/oauth2/v2/auth?${p}`});return res.end();
  }
  if(url.pathname==='/auth/google/callback'){
   const code=url.searchParams.get('code');const redirect=`https://${req.headers.host}/auth/google/callback`;
   const tr=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:GID,client_secret:GSECRET,redirect_uri:redirect,grant_type:'authorization_code'})});
   const tj=await tr.json();if(!tj.access_token)return json(res,401,{error:'谷歌登录失败'});
   const ur=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:`Bearer ${tj.access_token}`}});const u=await ur.json();
   setSess(res,{email:u.email,name:u.name});res.writeHead(302,{Location:'/'});return res.end();
  }
  if(url.pathname==='/auth/logout'){res.setHeader('Set-Cookie','sess=; Path=/; Max-Age=0');res.writeHead(302,{Location:'/'});return res.end()}
  if(url.pathname==='/api/me'){
   if(!user)return json(res,200,{user:null});
   const u=await getUser(user.email);const key=u?.key_enc?dec(u.key_enc):null;
   return json(res,200,{user,style:u?.style||null,hasKey:!!key,keyTail:key?key.slice(-4):null,provider:u?.provider||null,model:u?.model||null,messages:await getMsgs(user.email)});
  }
  if(url.pathname==='/api/identify'&&req.method==='POST'){
   const {key}=await body(req);if(!key)return json(res,400,{error:'没填key'});
   const r=await identify(key.trim());
   if(user)await saveUser(user.email,{key_enc:enc(key.trim()),provider:r.provider});
   return json(res,200,r);
  }
  if(url.pathname==='/api/save'&&req.method==='POST'){
   if(!user)return json(res,401,{error:'先登录'});
   const b=await body(req);await saveUser(user.email,{style:b.style||null,model:b.model||null});return json(res,200,{ok:true});
  }
  if(url.pathname==='/api/chat'&&req.method==='POST'){
   const b=await body(req);let key=b.key,provider=b.provider;
   if(user&&!key){const u=await getUser(user.email);key=u?.key_enc?dec(u.key_enc):null;provider=provider||u?.provider}
   if(!key)return json(res,400,{error:'先导入key'});
   if(!provider)provider=/^(AQ\.|AIza)/.test(key)?'gemini':'adaption';
   const messages=b.messages||[{role:'user',content:b.message||''}];
   const out=provider==='gemini'?await chatGemini(key,b.model||GEMINI_MODELS[0],messages):await chatAdaption(key,b.model||'deepseek-v4.1-flash-1017',messages);
   if(user){await saveMsg(user.email,'user',messages[messages.length-1].content,out.model);await saveMsg(user.email,'assistant',out.text,out.model)}
   return json(res,200,out);
  }
  const f=path.join(__dirname,'public','index.html');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(fs.readFileSync(f));
 }catch(e){json(res,500,{error:String(e.message||e)})}
}).listen(PORT,()=>console.log('agent智能聊天 listen',PORT));
