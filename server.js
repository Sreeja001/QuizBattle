
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const session = require("express-session");

const SQLiteSessionStore = require("./services/sessionStore");
const authRoutes = require("./routes/auth");
const roomService = require("./services/roomService");
const gameService = require("./services/gameService");
const aiQuestionService = require("./services/aiQuestionService");
const db = require("./database/db");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = 3000;
const QUESTION_TIME = 15;
const RESULT_DELAY = 3000;
const TOTAL_QUESTIONS = 10;

// Active games and their timers
const activeGames = new Map();

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// Session configuration
const sessionMiddleware = session({
    name: "quizbattle.sid",
    secret: process.env.SESSION_SECRET ||
        "quizbattle-local-development-secret-change-before-deployment",
    store: new SQLiteSessionStore(),
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        maxAge: 24 * 60 * 60 * 1000
    }
});

app.use(sessionMiddleware);

// Frontend
app.use(express.static("public"));

// Authentication
app.use("/api/auth", authRoutes);

// Dashboard API
app.get("/api/dashboard", (req, res) => {
    if (!req.session.userId) {
        return res.status(401).json({
            success: false,
            message: "Please log in."
        });
    }

    res.json({
        success: true,
        message: "Welcome to QuizBattle!"
    });
});

// Share sessions with Socket.IO
io.engine.use(sessionMiddleware);

// Count questions available for a single-player category
function countCategoryQuestions(category, difficulty) {
    return db.prepare(`
        SELECT COUNT(*) AS total
        FROM questions
        WHERE category = ? AND difficulty = ?
    `).get(category, difficulty).total;
}

// Ensure a single-player level has 10 questions
async function ensureSingleQuestions(category, difficulty) {
    let available = countCategoryQuestions(category, difficulty);

    if (available >= TOTAL_QUESTIONS) {
        return;
    }

    const missing = TOTAL_QUESTIONS - available;

    await aiQuestionService.generateQuestions(
        category,
        difficulty,
        missing
    );

    available = countCategoryQuestions(category, difficulty);

    if (available < TOTAL_QUESTIONS) {
        throw new Error(
            `Only ${available}/10 questions available. Add more questions or configure your AI API.`
        );
    }
}

// Ensure multiplayer has at least 10 questions
async function ensureMultiplayerQuestions() {
    let available = db.prepare(`
        SELECT COUNT(*) AS total FROM questions
    `).get().total;

    if (available >= TOTAL_QUESTIONS) {
        return;
    }

    // Generate questions across different categories if AI is configured
    for (const category of gameService.CATEGORIES) {
        if (available >= TOTAL_QUESTIONS) break;

        const generated = await aiQuestionService.generateQuestions(
            category,
            "medium",
            Math.min(2, TOTAL_QUESTIONS - available)
        );

        available += generated.saved;
    }

    available = db.prepare(`
        SELECT COUNT(*) AS total FROM questions
    `).get().total;

    if (available < TOTAL_QUESTIONS) {
        throw new Error(
            `Only ${available}/10 questions available. Add questions or configure your AI API.`
        );
    }
}

// Send a question to every player in a match
function sendQuestion(matchId) {
    const game = activeGames.get(matchId);

    if (!game || game.finished) return;

    if (game.currentQuestion > TOTAL_QUESTIONS) {
        finishGame(matchId);
        return;
    }

    try {
        const question = gameService.getQuestion(
            matchId,
            game.currentQuestion,
            game.ownerUserId
        );

        game.questionId = question.questionId;
        game.startedAt = Date.now();
        game.deadline = game.startedAt + QUESTION_TIME * 1000;
        game.revealed = false;

        io.to(game.channel).emit("new-question", {
            ...question,
            timeLimit: QUESTION_TIME,
            deadline: game.deadline
        });

        game.timer = setTimeout(() => {
            closeQuestion(matchId);
        }, QUESTION_TIME * 1000);

        console.log(
            `Match ${matchId}: Question ${game.currentQuestion}`
        );

    } catch (error) {
        console.error("Question error:", error.message);
        io.to(game.channel).emit("game-error", {
            message: error.message
        });
    }
}

// Reveal the correct answer
function closeQuestion(matchId) {
    const game = activeGames.get(matchId);

    if (!game || game.finished || game.revealed) return;

    game.revealed = true;

    clearTimeout(game.timer);

    try {
        const result = gameService.getQuestionResult(
            matchId,
            game.currentQuestion
        );

        const leaderboard = gameService.getLeaderboard(matchId);

        io.to(game.channel).emit("question-result", {
            ...result,
            leaderboard
        });

        game.nextTimer = setTimeout(() => {
            game.currentQuestion++;

            if (game.currentQuestion > TOTAL_QUESTIONS) {
                finishGame(matchId);
            } else {
                sendQuestion(matchId);
            }
        }, RESULT_DELAY);

    } catch (error) {
        console.error("Question result error:", error.message);
        finishGame(matchId);
    }
}

// Finish the match
function finishGame(matchId) {
    const game = activeGames.get(matchId);

    if (!game || game.finished) return;

    game.finished = true;

    clearTimeout(game.timer);
    clearTimeout(game.nextTimer);

    try {
        const leaderboard = gameService.finishMatch(matchId);

        if (game.roomCode) {
            db.prepare(`
                UPDATE rooms
                SET status = 'completed'
                WHERE room_code = ?
            `).run(game.roomCode);
        }

        io.to(game.channel).emit("match-finished", {
            matchId,
            leaderboard,
            winner: leaderboard[0] || null
        });

        console.log("Match completed:", matchId);

    } catch (error) {
        console.error("Match completion error:", error.message);

        io.to(game.channel).emit("game-error", {
            message: error.message
        });
    }
}

// Start the game timer and first question
function beginGame(matchId, channel, ownerUserId, roomCode = null) {
    activeGames.set(matchId, {
        matchId,
        channel,
        ownerUserId,
        roomCode,
        currentQuestion: 1,
        questionId: null,
        startedAt: null,
        deadline: null,
        revealed: false,
        finished: false,
        timer: null,
        nextTimer: null
    });

    sendQuestion(matchId);
}

// Socket.IO connections
io.on("connection", (socket) => {

    const userId = socket.request.session?.userId;

    if (!userId) {
        socket.disconnect(true);
        return;
    }

    console.log("Authenticated user connected:", userId);

    // CREATE ROOM
    socket.on("create-room", (data = {}, callback) => {
        try {
            const maxGuestPlayers = Number(data.maxGuestPlayers ?? 4);

            const room = roomService.createRoom(
                userId,
                maxGuestPlayers
            );

            socket.join(room.room_code);

            if (typeof callback === "function") {
                callback({ success: true, room });
            }

            io.to(room.room_code).emit("room-updated", room);

            console.log("Room created:", room.room_code);

        } catch (error) {
            if (typeof callback === "function") {
                callback({
                    success: false,
                    message: error.message
                });
            }
        }
    });

    // JOIN ROOM
    socket.on("join-room", (data = {}, callback) => {
        try {
            if (typeof data.roomCode !== "string") {
                throw new Error("Please enter a valid room code.");
            }

            const room = roomService.joinRoom(
                userId,
                data.roomCode
            );

            socket.join(room.room_code);

            if (typeof callback === "function") {
                callback({ success: true, room });
            }

            io.to(room.room_code).emit("room-updated", room);

            console.log("User", userId, "joined room", room.room_code);

        } catch (error) {
            if (typeof callback === "function") {
                callback({
                    success: false,
                    message: error.message
                });
            }
        }
    });

    // GET ROOM DETAILS
    socket.on("get-room", (data = {}, callback) => {
        try {
            if (typeof data.roomCode !== "string") {
                throw new Error("Invalid room code.");
            }

            const room = roomService.getRoomDetails(
                data.roomCode.trim().toUpperCase()
            );

            if (!room) {
                throw new Error("Room not found.");
            }

            if (!room.players.some(player => player.user_id === userId)) {
                throw new Error("You are not a member of this room.");
            }

            socket.join(room.room_code);

            if (typeof callback === "function") {
                callback({ success: true, room });
            }

        } catch (error) {
            if (typeof callback === "function") {
                callback({
                    success: false,
                    message: error.message
                });
            }
        }
    });

    // READY STATUS
    socket.on("set-ready", (data = {}, callback) => {
        try {
            const room = roomService.setPlayerReady(
                userId,
                data.roomCode,
                data.isReady
            );

            io.to(room.room_code).emit("room-updated", room);

            if (typeof callback === "function") {
                callback({ success: true, room });
            }

        } catch (error) {
            if (typeof callback === "function") {
                callback({
                    success: false,
                    message: error.message
                });
            }
        }
    });

    // START MULTIPLAYER GAME - HOST ONLY
    socket.on("start-game", async (data = {}, callback) => {
        try {
            if (typeof data.roomCode !== "string") {
                throw new Error("Invalid room code.");
            }

            const roomCode = data.roomCode.trim().toUpperCase();

            

            const room = roomService.startRoom(
                userId,
                roomCode
            );

            const match = gameService.startMultiplayerMatch(
                userId,
                roomCode
            );

            socket.join(roomCode);

            const matchId = match.matchId;

            const updatedRoom = roomService.getRoomDetails(roomCode);

            io.to(roomCode).emit("room-updated", updatedRoom);

            io.to(roomCode).emit("game-started", {
                room: updatedRoom,
                matchId,
                totalQuestions: TOTAL_QUESTIONS
            });

            beginGame(
                matchId,
                roomCode,
                userId,
                roomCode
            );

            if (typeof callback === "function") {
                callback({
                    success: true,
                    room: updatedRoom,
                    match
                });
            }

            console.log("Multiplayer game started:", roomCode);

        } catch (error) {
            if (typeof callback === "function") {
                callback({
                    success: false,
                    message: error.message
                });
            } else {
                socket.emit("game-error", {
                    message: error.message
                });
            }
        }
    });

    // SINGLE PLAYER PROGRESS
    socket.on("get-single-player-progress", (callback) => {
        try {
            const progress = gameService.getProgress(userId);

            if (typeof callback === "function") {
                callback({
                    success: true,
                    categories: gameService.CATEGORIES,
                    progress
                });
            }

        } catch (error) {
            if (typeof callback === "function") {
                callback({
                    success: false,
                    message: error.message
                });
            }
        }
    });

    // START SINGLE PLAYER GAME
    socket.on("single-player-start", async (data = {}, callback) => {
        try {
            const { category, difficulty } = data;

            const match = gameService.startSinglePlayer(
                userId,
                category,
                difficulty
            );

            const channel = `match-${match.matchId}`;

            socket.join(channel);

            beginGame(
                match.matchId,
                channel,
                userId
            );

            if (typeof callback === "function") {
                callback({
                    success: true,
                    match
                });
            }

        } catch (error) {
            if (typeof callback === "function") {
                callback({
                    success: false,
                    message: error.message
                });
            }
        }
    });

    // SUBMIT ANSWER
    socket.on("submit-answer", (data = {}, callback) => {
        try {
            const matchId = Number(data.matchId);
            const selectedOption = Number(data.selectedOption);
            const game = activeGames.get(matchId);

            if (!game || game.finished || game.revealed) {
                throw new Error("This question is no longer active.");
            }

            if (Date.now() > game.deadline) {
                throw new Error("Time is up!");
            }

            if (Number(data.questionNumber) !== game.currentQuestion) {
                throw new Error("This question has already ended.");
            }

            const responseTime = Date.now() - game.startedAt;

            const result = gameService.submitAnswer(
                matchId,
                game.currentQuestion,
                userId,
                selectedOption,
                responseTime
            );

            if (typeof callback === "function") {
                callback({
                    success: true,
                    ...result
                });
            }

            socket.emit("answer-accepted", {
                questionNumber: game.currentQuestion,
                isCorrect: result.isCorrect,
                earnedPoint: result.earnedPoint
            });

            // Reveal early if every player has answered
            const totalPlayers = db.prepare(`
                SELECT COUNT(*) AS total
                FROM scores
                WHERE match_id = ?
            `).get(matchId).total;

            const answeredPlayers = db.prepare(`
                SELECT COUNT(*) AS total
                FROM answers
                WHERE match_id = ? AND question_id = ?
            `).get(matchId, game.questionId).total;

            if (answeredPlayers >= totalPlayers) {
                closeQuestion(matchId);
            }

        } catch (error) {
            if (typeof callback === "function") {
                callback({
                    success: false,
                    message: error.message
                });
            }
        }
    });

    // RECONNECT TO ACTIVE GAME
    socket.on("get-game-state", (data = {}, callback) => {
        try {
            const matchId = Number(data.matchId);
            const game = activeGames.get(matchId);

            if (!game || game.finished) {
                throw new Error("Active game not found.");
            }

            const question = gameService.getQuestion(
                matchId,
                game.currentQuestion,
                userId
            );

            socket.join(game.channel);

            if (typeof callback === "function") {
                callback({
    success: true,
    question,
    timeLeft: Math.max(
        0,
        Math.ceil((game.deadline - Date.now()) / 1000)
    ),
    revealed: game.revealed,
    result: game.revealed
        ? gameService.getQuestionResult(matchId, game.currentQuestion)
        : null,
    leaderboard: game.revealed
        ? gameService.getLeaderboard(matchId)
        : []
});
            }

        } catch (error) {
            if (typeof callback === "function") {
                callback({
                    success: false,
                    message: error.message
                });
            }
        }
    });

    // LEADERBOARD
    socket.on("get-leaderboard", (data = {}, callback) => {
        try {
            const matchId = Number(data.matchId);

            const player = db.prepare(`
                SELECT id
                FROM scores
                WHERE match_id = ? AND user_id = ?
            `).get(matchId, userId);

            if (!player) {
                throw new Error("You are not in this match.");
            }

            const leaderboard = gameService.getLeaderboard(matchId);

            if (typeof callback === "function") {
                callback({
                    success: true,
                    leaderboard
                });
            }

        } catch (error) {
            if (typeof callback === "function") {
                callback({
                    success: false,
                    message: error.message
                });
            }
        }
    });

    socket.on("disconnect", () => {
        console.log("User disconnected:", userId);
    });

});

// Start server
server.listen(PORT, () => {
    console.log(`QuizBattle running at http://localhost:${PORT}`);
});
