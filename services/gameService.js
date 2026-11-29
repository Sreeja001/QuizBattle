
const db = require("../database/db");

const QUESTIONS_PER_MATCH = 10;

const CATEGORIES = [
    "General Knowledge",
    "Aptitude",
    "Reasoning",
    "Mathematics",
    "Science",
    "Social Studies",
    "History"
];

const DIFFICULTIES = ["easy", "medium", "hard"];

// Create initial progress for all categories.
// Easy is unlocked; Medium and Hard remain locked.
function initializeProgress(userId) {
    const insert = db.prepare(`
        INSERT OR IGNORE INTO game_progress
        (user_id, category, difficulty, unlocked)
        VALUES (?, ?, ?, ?)
    `);

    const transaction = db.transaction(() => {
        for (const category of CATEGORIES) {
            DIFFICULTIES.forEach((difficulty, index) => {
                insert.run(userId, category, difficulty, index === 0 ? 1 : 0);
            });
        }
    });

    transaction();
}

// Get progress for a player
function getProgress(userId) {
    initializeProgress(userId);

    return db.prepare(`
        SELECT category, difficulty, unlocked, completed, best_score
        FROM game_progress
        WHERE user_id = ?
        ORDER BY category,
            CASE difficulty
                WHEN 'easy' THEN 1
                WHEN 'medium' THEN 2
                WHEN 'hard' THEN 3
            END
    `).all(userId);
}

// Select 10 questions from the database
function selectQuestions(category, difficulty) {
    const questions = db.prepare(`
        SELECT id
        FROM questions
        WHERE category = ?
          AND difficulty = ?
        ORDER BY RANDOM()
        LIMIT ?
    `).all(category, difficulty, QUESTIONS_PER_MATCH);

    if (questions.length < QUESTIONS_PER_MATCH) {
        throw new Error(
            `Only ${questions.length}/10 questions available for ${category} (${difficulty}). Generate or add more questions first.`
        );
    }

    return questions;
}

// Save question order for a match
function saveMatchQuestions(matchId, questions) {
    const insert = db.prepare(`
        INSERT INTO match_questions
        (match_id, question_id, question_number)
        VALUES (?, ?, ?)
    `);

    questions.forEach((question, index) => {
        insert.run(matchId, question.id, index + 1);
    });
}

// Start a single-player category game
function startSinglePlayer(userId, category, difficulty) {
    if (!CATEGORIES.includes(category)) {
        throw new Error("Invalid category.");
    }

    if (!DIFFICULTIES.includes(difficulty)) {
        throw new Error("Invalid difficulty.");
    }

    const user = db.prepare(
        "SELECT id FROM users WHERE id = ?"
    ).get(userId);

    if (!user) {
        throw new Error("User account not found.");
    }

    initializeProgress(userId);

    const progress = db.prepare(`
        SELECT unlocked
        FROM game_progress
        WHERE user_id = ? AND category = ? AND difficulty = ?
    `).get(userId, category, difficulty);

    if (!progress || progress.unlocked !== 1) {
        throw new Error("Complete the previous difficulty to unlock this level.");
    }

    const questions = selectQuestions(category, difficulty);

    const createMatch = db.transaction(() => {
        const match = db.prepare(`
            INSERT INTO matches (room_id, game_mode, status, started_at)
            VALUES (NULL, 'single_player', 'in_progress', CURRENT_TIMESTAMP)
        `).run();

        const matchId = Number(match.lastInsertRowid);

        db.prepare(`
            INSERT INTO scores (match_id, user_id, total_score, correct_answers)
            VALUES (?, ?, 0, 0)
        `).run(matchId, userId);

        saveMatchQuestions(matchId, questions);

        return matchId;
    });

    const matchId = createMatch();

    return {
        matchId,
        category,
        difficulty,
        totalQuestions: QUESTIONS_PER_MATCH,
        currentQuestion: 1
    };
}

// Start a multiplayer match after the room has started
function startMultiplayerMatch(userId, roomCode) {
    const room = db.prepare(`
        SELECT *
        FROM rooms
        WHERE room_code = ?
    `).get(roomCode.trim().toUpperCase());

    if (!room) {
        throw new Error("Room not found.");
    }

    if (room.status !== "in_progress") {
        throw new Error("The room has not started.");
    }

    const players = db.prepare(`
        SELECT user_id
        FROM room_players
        WHERE room_id = ?
        ORDER BY joined_at, id
    `).all(room.id);

    if (!players.some(player => player.user_id === userId)) {
        throw new Error("You are not a member of this room.");
    }

    if (players.length < 2) {
        throw new Error("At least two players are required.");
    }

    // Mixed category multiplayer questions
    const questions = db.prepare(`
        SELECT id
        FROM questions
        ORDER BY RANDOM()
        LIMIT ?
    `).all(QUESTIONS_PER_MATCH);

    if (questions.length < QUESTIONS_PER_MATCH) {
        throw new Error("Not enough questions in the database. Add at least 10 questions.");
    }

    const createMatch = db.transaction(() => {
        // Avoid creating duplicate active matches for this room
        const existing = db.prepare(`
            SELECT id
            FROM matches
            WHERE room_id = ? AND status = 'in_progress'
        `).get(room.id);

        if (existing) {
            return Number(existing.id);
        }

        const match = db.prepare(`
            INSERT INTO matches
            (room_id, game_mode, status, started_at)
            VALUES (?, 'multiplayer', 'in_progress', CURRENT_TIMESTAMP)
        `).run(room.id);

        const matchId = Number(match.lastInsertRowid);

        const insertScore = db.prepare(`
            INSERT INTO scores (match_id, user_id, total_score, correct_answers)
            VALUES (?, ?, 0, 0)
        `);

        players.forEach(player => {
            insertScore.run(matchId, player.user_id);
        });

        saveMatchQuestions(matchId, questions);

        return matchId;
    });

    return {
        matchId: createMatch(),
        roomCode: room.room_code,
        totalQuestions: QUESTIONS_PER_MATCH,
        currentQuestion: 1,
        players: players.length
    };
}

// Get a question without exposing its correct answer
function getQuestion(matchId, questionNumber, userId) {
    const match = db.prepare(`
        SELECT * FROM matches
        WHERE id = ? AND status = 'in_progress'
    `).get(matchId);

    if (!match) {
        throw new Error("Match is not active.");
    }

    if (match.game_mode === "single_player") {
        const player = db.prepare(`
            SELECT id FROM scores
            WHERE match_id = ? AND user_id = ?
        `).get(matchId, userId);

        if (!player) {
            throw new Error("You are not a player in this match.");
        }
    } else {
        const member = db.prepare(`
            SELECT rp.id
            FROM room_players rp
            JOIN matches m ON m.room_id = rp.room_id
            WHERE m.id = ? AND rp.user_id = ?
        `).get(matchId, userId);

        if (!member) {
            throw new Error("You are not a player in this match.");
        }
    }

    const question = db.prepare(`
        SELECT
            q.id,
            q.question_text,
            q.options_json,
            q.category,
            q.difficulty,
            mq.question_number
        FROM match_questions mq
        JOIN questions q ON q.id = mq.question_id
        WHERE mq.match_id = ? AND mq.question_number = ?
    `).get(matchId, questionNumber);

    if (!question) {
        throw new Error("Question not found.");
    }

    return {
        matchId,
        questionId: question.id,
        questionNumber: question.question_number,
        totalQuestions: QUESTIONS_PER_MATCH,
        question: question.question_text,
        options: JSON.parse(question.options_json),
        category: question.category,
        difficulty: question.difficulty
    };
}

// Submit an answer. The server determines correctness and points.
function submitAnswer(matchId, questionNumber, userId, selectedOption, responseTimeMs = 0) {
    if (!Number.isInteger(selectedOption) ||
        selectedOption < 0 || selectedOption > 3) {
        throw new Error("Invalid answer selection.");
    }

    const submit = db.transaction(() => {
        const match = db.prepare(`
            SELECT * FROM matches
            WHERE id = ? AND status = 'in_progress'
        `).get(matchId);

        if (!match) {
            throw new Error("Match is not active.");
        }

        const question = db.prepare(`
            SELECT q.id, q.correct_option
            FROM match_questions mq
            JOIN questions q ON q.id = mq.question_id
            WHERE mq.match_id = ? AND mq.question_number = ?
        `).get(matchId, questionNumber);

        if (!question) {
            throw new Error("Invalid question number.");
        }

        const player = db.prepare(`
            SELECT id FROM scores
            WHERE match_id = ? AND user_id = ?
        `).get(matchId, userId);

        if (!player) {
            throw new Error("You are not a player in this match.");
        }

        const existingAnswer = db.prepare(`
            SELECT id FROM answers
            WHERE match_id = ? AND question_id = ? AND user_id = ?
        `).get(matchId, question.id, userId);

        if (existingAnswer) {
            throw new Error("You have already answered this question.");
        }

        const isCorrect = selectedOption === question.correct_option;

        let earnedPoint = 0;

        if (isCorrect && match.game_mode === "single_player") {
            earnedPoint = 1;
        }

        if (isCorrect && match.game_mode === "multiplayer") {
            const previousCorrect = db.prepare(`
                SELECT id FROM answers
                WHERE match_id = ? AND question_id = ? AND is_correct = 1
                LIMIT 1
            `).get(matchId, question.id);

            if (!previousCorrect) {
                earnedPoint = 1;
            }
        }

        db.prepare(`
            INSERT INTO answers (
                match_id, question_id, user_id,
                selected_option, is_correct, response_time_ms
            )
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(
            matchId,
            question.id,
            userId,
            selectedOption,
            isCorrect ? 1 : 0,
            Math.max(0, Number(responseTimeMs) || 0)
        );

        if (isCorrect) {
            db.prepare(`
                UPDATE scores
                SET correct_answers = correct_answers + 1,
                    total_score = total_score + ?
                WHERE match_id = ? AND user_id = ?
            `).run(earnedPoint, matchId, userId);
        }

        return {
            accepted: true,
            isCorrect,
            earnedPoint,
            questionNumber
        };
    });

    return submit();
}

// Reveal correct answer after the question closes
function getQuestionResult(matchId, questionNumber) {
    const result = db.prepare(`
        SELECT
            q.correct_option,
            q.question_text,
            q.options_json,
            q.category,
            q.difficulty,
            mq.question_number
        FROM match_questions mq
        JOIN questions q ON q.id = mq.question_id
        WHERE mq.match_id = ? AND mq.question_number = ?
    `).get(matchId, questionNumber);

    if (!result) {
        throw new Error("Question result not found.");
    }

    return {
        questionNumber: result.question_number,
        correctOption: result.correct_option,
        explanation: "Correct answer revealed."
    };
}

// Complete match and update single-player progression
function finishMatch(matchId) {
    const finish = db.transaction(() => {
        const match = db.prepare(`
            SELECT * FROM matches WHERE id = ?
        `).get(matchId);

        if (!match) {
            throw new Error("Match not found.");
        }

        if (match.status === "completed") {
            return getLeaderboard(matchId);
        }

        db.prepare(`
            UPDATE matches
            SET status = 'completed',
                completed_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(matchId);

        if (match.game_mode === "single_player") {
            const score = db.prepare(`
                SELECT user_id, correct_answers
                FROM scores
                WHERE match_id = ?
            `).get(matchId);

            if (score) {
                const details = db.prepare(`
                    SELECT q.category, q.difficulty
                    FROM match_questions mq
                    JOIN questions q ON q.id = mq.question_id
                    WHERE mq.match_id = ?
                    LIMIT 1
                `).get(matchId);

                if (details) {
                    const userId = score.user_id;
                    const category = details.category;
                    const difficulty = details.difficulty;
                    const correct = score.correct_answers;

                    db.prepare(`
                        UPDATE game_progress
                        SET completed = 1,
                            best_score = MAX(best_score, ?),
                            completed_at = CURRENT_TIMESTAMP
                        WHERE user_id = ?
                          AND category = ?
                          AND difficulty = ?
                    `).run(correct, userId, category, difficulty);

                    if (correct >= 7 && difficulty !== "hard") {
                        const nextDifficulty =
                            difficulty === "easy" ? "medium" : "hard";

                        db.prepare(`
                            UPDATE game_progress
                            SET unlocked = 1
                            WHERE user_id = ?
                              AND category = ?
                              AND difficulty = ?
                        `).run(userId, category, nextDifficulty);
                    }
                }
            }
        }

        return getLeaderboard(matchId);
    });

    return finish();
}

// Get leaderboard
function getLeaderboard(matchId) {
    return db.prepare(`
        SELECT
            s.user_id,
            u.full_name,
            u.username,
            s.total_score,
            s.correct_answers
        FROM scores s
        JOIN users u ON u.id = s.user_id
        WHERE s.match_id = ?
        ORDER BY s.total_score DESC,
                 s.correct_answers DESC,
                 s.user_id ASC
    `).all(matchId);
}

module.exports = {
    CATEGORIES,
    DIFFICULTIES,
    QUESTIONS_PER_MATCH,
    initializeProgress,
    getProgress,
    startSinglePlayer,
    startMultiplayerMatch,
    getQuestion,
    submitAnswer,
    getQuestionResult,
    finishMatch,
    getLeaderboard
};
