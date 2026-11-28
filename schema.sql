CREATE TABLE IF NOT EXISTS bots(id TEXT PRIMARY KEY, token TEXT NOT NULL, owner_id TEXT NOT NULL, channel TEXT DEFAULT '', stats TEXT DEFAULT '{}');
CREATE TABLE IF NOT EXISTS users(bot_id TEXT, user_id TEXT, name TEXT, banned INTEGER DEFAULT 0, PRIMARY KEY(bot_id,user_id));
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id TEXT, user_id TEXT, from_owner INTEGER, text TEXT, ts INTEGER, read_owner INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS m_idx ON messages(bot_id,user_id,from_owner,read_owner);
