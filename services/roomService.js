
const crypto = require("crypto");
const db = require("../database/db");

const CODE_CHARACTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// Store each player's Ready status separately.
db.exec(`
    CREATE TABLE IF NOT EXISTS room_player_ready (
        room_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        is_ready INTEGER NOT NULL DEFAULT 0
            CHECK (is_ready IN (0, 1)),
        PRIMARY KEY (room_id, user_id),
        FOREIGN KEY (room_id, user_id)
            REFERENCES room_players(room_id, user_id)
            ON DELETE CASCADE
    );
`);

function generateRoomCode() {
    let code = "";

    for (let i = 0; i < 6; i++) {
        const index = crypto.randomInt(0, CODE_CHARACTERS.length);
        code += CODE_CHARACTERS[index];
    }

    return code;
}

// Get room details and player readiness.
function getRoomDetails(roomCode) {
    const room = db.prepare(`
        SELECT
            r.id,
            r.room_code,
            r.host_id,
            r.visibility,
            r.status,
            r.max_guest_players,
            r.created_at,
            u.full_name AS host_name
        FROM rooms r
        JOIN users u ON u.id = r.host_id
        WHERE r.room_code = ?
    `).get(roomCode);

    if (!room) return null;

    const players = db.prepare(`
        SELECT
            rp.user_id,
            u.full_name,
            u.username,
            rp.joined_at,
            COALESCE(rpr.is_ready, 0) AS is_ready
        FROM room_players rp
        JOIN users u ON u.id = rp.user_id
        LEFT JOIN room_player_ready rpr
            ON rpr.room_id = rp.room_id
            AND rpr.user_id = rp.user_id
        WHERE rp.room_id = ?
        ORDER BY rp.joined_at ASC, rp.id ASC
    `).all(room.id);

    return {
        ...room,
        players,
        total_players: players.length,
        max_total_players: room.max_guest_players + 1
    };
}

// Create a private room.
function createRoom(userId, maxGuestPlayers = 1) {
    if (!Number.isInteger(maxGuestPlayers) ||
        maxGuestPlayers < 1 ||
        maxGuestPlayers > 6) {
        throw new Error("Choose a room size between 2 and 7 total players.");
    }

    const create = db.transaction(() => {
        let roomCode;

        do {
            roomCode = generateRoomCode();
        } while (
            db.prepare("SELECT id FROM rooms WHERE room_code = ?")
                .get(roomCode)
        );

        const result = db.prepare(`
            INSERT INTO rooms
            (room_code, host_id, visibility, max_guest_players)
            VALUES (?, ?, 'private', ?)
        `).run(roomCode, userId, maxGuestPlayers);

        db.prepare(`
            INSERT INTO room_players (room_id, user_id)
            VALUES (?, ?)
        `).run(result.lastInsertRowid, userId);

        return roomCode;
    });

    return getRoomDetails(create());
}

// Join an existing room.
function joinRoom(userId, roomCode) {
    const cleanCode = roomCode.trim().toUpperCase();

    const join = db.transaction(() => {
        const room = db.prepare(`
            SELECT *
            FROM rooms
            WHERE room_code = ?
        `).get(cleanCode);

        if (!room) {
            throw new Error("Room not found. Check the room code.");
        }

        if (room.status !== "waiting") {
            throw new Error("This room is no longer accepting players.");
        }

        const existingPlayer = db.prepare(`
            SELECT id
            FROM room_players
            WHERE room_id = ? AND user_id = ?
        `).get(room.id, userId);

        if (existingPlayer) {
            return cleanCode;
        }

        const count = db.prepare(`
            SELECT COUNT(*) AS total
            FROM room_players
            WHERE room_id = ?
        `).get(room.id).total;

        if (count >= room.max_guest_players + 1) {
            throw new Error("This room is full.");
        }

        db.prepare(`
            INSERT INTO room_players (room_id, user_id)
            VALUES (?, ?)
        `).run(room.id, userId);

        return cleanCode;
    });

    return getRoomDetails(join());
}

// Update a player's Ready status.
function setPlayerReady(userId, roomCode, isReady) {
    if (typeof isReady !== "boolean") {
        throw new Error("Invalid Ready status.");
    }

    const cleanCode = roomCode.trim().toUpperCase();

    const update = db.transaction(() => {
        const room = db.prepare(`
            SELECT id, status
            FROM rooms
            WHERE room_code = ?
        `).get(cleanCode);

        if (!room) {
            throw new Error("Room not found.");
        }

        if (room.status !== "waiting") {
            throw new Error("The game has already started.");
        }

        const membership = db.prepare(`
            SELECT user_id
            FROM room_players
            WHERE room_id = ? AND user_id = ?
        `).get(room.id, userId);

        if (!membership) {
            throw new Error("You are not a member of this room.");
        }

        db.prepare(`
            INSERT INTO room_player_ready (room_id, user_id, is_ready)
            VALUES (?, ?, ?)
            ON CONFLICT(room_id, user_id)
            DO UPDATE SET is_ready = excluded.is_ready
        `).run(room.id, userId, isReady ? 1 : 0);
    });

    update();

    return getRoomDetails(cleanCode);
}

// Start the game. Only the host can start it.
function startRoom(userId, roomCode) {
    const cleanCode = roomCode.trim().toUpperCase();

    const start = db.transaction(() => {
        const room = db.prepare(`
            SELECT *
            FROM rooms
            WHERE room_code = ?
        `).get(cleanCode);

        if (!room) {
            throw new Error("Room not found.");
        }

        if (room.host_id !== userId) {
            throw new Error("Only the host can start the game.");
        }

        if (room.status !== "waiting") {
            throw new Error("This game has already started.");
        }

        const players = db.prepare(`
            SELECT
                rp.user_id,
                COALESCE(rpr.is_ready, 0) AS is_ready
            FROM room_players rp
            LEFT JOIN room_player_ready rpr
                ON rpr.room_id = rp.room_id
                AND rpr.user_id = rp.user_id
            WHERE rp.room_id = ?
        `).all(room.id);

        if (players.length < 2) {
            throw new Error("At least 2 players are required to start.");
        }

        if (players.some(player => player.is_ready !== 1)) {
            throw new Error("All players must be ready before starting.");
        }

        db.prepare(`
            UPDATE rooms
            SET status = 'in_progress'
            WHERE id = ?
        `).run(room.id);
    });

    start();

    return getRoomDetails(cleanCode);
}

module.exports = {
    createRoom,
    joinRoom,
    getRoomDetails,
    setPlayerReady,
    startRoom
};
