
const db = require("../database/db");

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

function validateQuestion(question, category, difficulty) {
    if (!question || typeof question.question_text !== "string") {
        return false;
    }

    if (!Array.isArray(question.options) || question.options.length !== 4) {
        return false;
    }

    if (!question.options.every(
        option => typeof option === "string" && option.trim()
    )) {
        return false;
    }

    if (new Set(question.options.map(x => x.trim().toLowerCase())).size !== 4) {
        return false;
    }

    if (
        !Number.isInteger(question.correct_option) ||
        question.correct_option < 0 ||
        question.correct_option > 3
    ) {
        return false;
    }

    return true;
}

function extractQuestions(response) {
    const content = response?.choices?.[0]?.message?.content;

    if (typeof content !== "string") {
        throw new Error("AI provider returned an unexpected response.");
    }

    const cleaned = content
        .replace(/```json/gi, "")
        .replace(/```/g, "")
        .trim();

    const parsed = JSON.parse(cleaned);

    if (!Array.isArray(parsed)) {
        throw new Error("AI response must contain a JSON array.");
    }

    return parsed;
}

async function generateQuestions(
    category,
    difficulty,
    count = 10
) {
    if (!CATEGORIES.includes(category)) {
        throw new Error("Invalid question category.");
    }

    if (!DIFFICULTIES.includes(difficulty)) {
        throw new Error("Invalid difficulty.");
    }

    if (!Number.isInteger(count) || count < 1 || count > 20) {
        throw new Error("Question count must be between 1 and 20.");
    }

    const apiUrl = process.env.AI_API_URL;
    const apiKey = process.env.AI_API_KEY;
    const model = process.env.AI_MODEL;

    if (!apiUrl || !apiKey || !model) {
        throw new Error(
            "AI is not configured. Set AI_API_URL, AI_API_KEY and AI_MODEL."
        );
    }

    const prompt = `
Generate exactly ${count} original multiple-choice quiz questions.

Category: ${category}
Difficulty: ${difficulty}

Rules:
- Each question must have exactly four answer options.
- Only one option must be correct.
- correct_option must be a zero-based index: 0, 1, 2 or 3.
- Questions must be factually accurate and suitable for a quiz.
- Avoid duplicate or ambiguous questions.
- Include a short explanation for every answer.

Return ONLY valid JSON in this format:
[
  {
    "question_text": "Question here?",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "correct_option": 1,
    "explanation": "Short explanation."
  }
]
`;

    const response = await fetch(apiUrl, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            model,
            messages: [
                {
                    role: "system",
                    content: "You generate accurate educational quiz questions. Return valid JSON only."
                },
                {
                    role: "user",
                    content: prompt
                }
            ],
            temperature: 0.7
        })
    });

    if (!response.ok) {
        throw new Error(
            `AI provider error: HTTP ${response.status}`
        );
    }

    const result = await response.json();
    const questions = extractQuestions(result);

    if (questions.length !== count) {
        throw new Error(
            `AI generated ${questions.length} questions instead of ${count}.`
        );
    }

    const insertQuestion = db.prepare(`
        INSERT INTO questions (
            question_text,
            options_json,
            correct_option,
            category,
            difficulty,
            created_by
        )
        VALUES (?, ?, ?, ?, ?, 'ai')
    `);

    const saveQuestions = db.transaction((items) => {
        let saved = 0;

        for (const question of items) {
            if (!validateQuestion(question, category, difficulty)) {
                continue;
            }

            const duplicate = db.prepare(`
                SELECT id
                FROM questions
                WHERE question_text = ?
            `).get(question.question_text.trim());

            if (duplicate) {
                continue;
            }

            insertQuestion.run(
                question.question_text.trim(),
                JSON.stringify(question.options),
                question.correct_option,
                category,
                difficulty
            );

            saved++;
        }

        return saved;
    });

    const savedCount = saveQuestions(questions);

    if (savedCount === 0) {
        throw new Error("No valid new questions were saved.");
    }

    return {
        success: true,
        generated: questions.length,
        saved: savedCount,
        category,
        difficulty
    };
}

module.exports = {
    CATEGORIES,
    DIFFICULTIES,
    generateQuestions
};
