create table if not exists ai_chat_users(email text primary key, key_enc text, provider text, model text, style text, updated_at timestamptz default now());
create table if not exists ai_chat_messages(id bigint generated always as identity primary key, email text, role text, content text, model text, created_at timestamptz default now());
