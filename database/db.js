
const Database = require("better-sqlite3");
const path = require("path");

const db = new Database(
    path.join(__dirname, "quizbattle.db")
);

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`

    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        username TEXT NOT NULL COLLATE NOCASE UNIQUE,
        email TEXT NOT NULL COLLATE NOCASE UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS friendships (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        friend_id INTEGER NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (friend_id) REFERENCES users(id) ON DELETE CASCADE,
        CHECK (user_id < friend_id),
        UNIQUE (user_id, friend_id)
    );

    CREATE TABLE IF NOT EXISTS friend_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sender_id INTEGER NOT NULL,
        receiver_id INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'accepted', 'rejected')),
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE,
        CHECK (sender_id != receiver_id),
        UNIQUE (sender_id, receiver_id)
    );

    CREATE TABLE IF NOT EXISTS rooms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_code TEXT NOT NULL UNIQUE,
        host_id INTEGER NOT NULL,
        visibility TEXT NOT NULL DEFAULT 'private'
            CHECK (visibility IN ('private', 'public')),
        status TEXT NOT NULL DEFAULT 'waiting'
            CHECK (status IN ('waiting', 'in_progress', 'completed')),
        max_guest_players INTEGER NOT NULL DEFAULT 4
            CHECK (max_guest_players BETWEEN 1 AND 6),
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (host_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS room_players (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        joined_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE (room_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS matches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id INTEGER,
        game_mode TEXT NOT NULL
            CHECK (game_mode IN ('multiplayer', 'single_player')),
        status TEXT NOT NULL DEFAULT 'waiting'
            CHECK (status IN ('waiting', 'in_progress', 'completed')),
        started_at TEXT,
        completed_at TEXT,
        FOREIGN KEY (room_id) REFERENCES rooms(id)
    );

    CREATE TABLE IF NOT EXISTS questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        question_text TEXT NOT NULL,
        options_json TEXT NOT NULL,
        correct_option INTEGER NOT NULL,
        category TEXT,
        difficulty TEXT DEFAULT 'medium'
            CHECK (difficulty IN ('easy', 'medium', 'hard')),
        created_by TEXT DEFAULT 'admin',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS answers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id INTEGER NOT NULL,
        question_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        selected_option INTEGER NOT NULL,
        is_correct INTEGER NOT NULL DEFAULT 0,
        response_time_ms INTEGER,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
        FOREIGN KEY (question_id) REFERENCES questions(id),
        FOREIGN KEY (user_id) REFERENCES users(id),
        UNIQUE (match_id, question_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS scores (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        total_score INTEGER NOT NULL DEFAULT 0,
        correct_answers INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id),
        UNIQUE (match_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS sessions (
        sid TEXT PRIMARY KEY,
        sess TEXT NOT NULL,
        expires_at INTEGER NOT NULL
    );

    -- Single-player progress, separately tracked per category and difficulty
    CREATE TABLE IF NOT EXISTS game_progress (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        category TEXT NOT NULL,
        difficulty TEXT NOT NULL
            CHECK (difficulty IN ('easy', 'medium', 'hard')),
        unlocked INTEGER NOT NULL DEFAULT 0
            CHECK (unlocked IN (0, 1)),
        completed INTEGER NOT NULL DEFAULT 0
            CHECK (completed IN (0, 1)),
        best_score INTEGER NOT NULL DEFAULT 0
            CHECK (best_score BETWEEN 0 AND 10),
        completed_at TEXT,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE (user_id, category, difficulty)
    );

    -- Fixes the question order for each match
    CREATE TABLE IF NOT EXISTS match_questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id INTEGER NOT NULL,
        question_id INTEGER NOT NULL,
        question_number INTEGER NOT NULL,
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
        FOREIGN KEY (question_id) REFERENCES questions(id),
        UNIQUE (match_id, question_number),
        UNIQUE (match_id, question_id)
    );

    CREATE INDEX IF NOT EXISTS idx_friend_requests_receiver
        ON friend_requests(receiver_id, status);

    CREATE INDEX IF NOT EXISTS idx_room_status
        ON rooms(status, visibility);

    CREATE INDEX IF NOT EXISTS idx_match_status
        ON matches(status);

    CREATE INDEX IF NOT EXISTS idx_sessions_expiry
        ON sessions(expires_at);

    CREATE INDEX IF NOT EXISTS idx_questions_category_difficulty
        ON questions(category, difficulty);

    CREATE INDEX IF NOT EXISTS idx_game_progress_user
        ON game_progress(user_id, category);

    CREATE INDEX IF NOT EXISTS idx_match_questions_match
        ON match_questions(match_id, question_number);

    CREATE INDEX IF NOT EXISTS idx_answers_match_question
        ON answers(match_id, question_id);

`);

// Migrate old room capacity constraints if required
const roomTable = db.prepare(`
    SELECT sql
    FROM sqlite_master
    WHERE type = 'table' AND name = 'rooms'
`).get();

if (roomTable && !/BETWEEN\s+1\s+AND\s+6/i.test(roomTable.sql)) {
    console.log("Updating room player capacity...");

    db.pragma("foreign_keys = OFF");

    try {
        const migrateRooms = db.transaction(() => {
            db.exec(`
                CREATE TABLE rooms_new (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    room_code TEXT NOT NULL UNIQUE,
                    host_id INTEGER NOT NULL,
                    visibility TEXT NOT NULL DEFAULT 'private'
                        CHECK (visibility IN ('private', 'public')),
                    status TEXT NOT NULL DEFAULT 'waiting'
                        CHECK (status IN ('waiting', 'in_progress', 'completed')),
                    max_guest_players INTEGER NOT NULL DEFAULT 1
                        CHECK (max_guest_players BETWEEN 1 AND 6),
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (host_id) REFERENCES users(id)
                );

                INSERT INTO rooms_new (
                    id, room_code, host_id, visibility,
                    status, max_guest_players, created_at
                )
                SELECT
                    id, room_code, host_id, visibility,
                    status, max_guest_players, created_at
                FROM rooms;

                DROP TABLE rooms;
                ALTER TABLE rooms_new RENAME TO rooms;

                CREATE INDEX IF NOT EXISTS idx_room_status
                    ON rooms(status, visibility);
            `);
        });

        migrateRooms();
        console.log("Room capacity updated successfully!");

    } finally {
        db.pragma("foreign_keys = ON");
    }

    const violations = db.pragma("foreign_key_check");

    if (violations.length > 0) {
        throw new Error(
            "Database migration detected foreign-key violations."
        );
    }
}

console.log("QuizBattle database initialized successfully!");

module.exports = db;
