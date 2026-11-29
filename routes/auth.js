
const express = require("express");
const bcrypt = require("bcryptjs");
const db = require("../database/db");

const router = express.Router();

// Register new account
router.post("/register", async (req, res) => {

    try {

        const { fullName, username, email, password } = req.body;

        if (!fullName || !username || !email || !password) {
            return res.status(400).json({
                success: false,
                message: "All fields are required."
            });
        }

        if (fullName.trim().length > 60 ||
            username.trim().length < 3 ||
            username.trim().length > 25 ||
            !/^[a-zA-Z0-9_]+$/.test(username.trim()) ||
            email.trim().length > 254 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
            password.length < 10 ||
            password.length > 72) {

            return res.status(400).json({
                success: false,
                message: "Check your details. Username must be 3–25 characters and password 10–72 characters."
            });
        }

        const cleanName = fullName.trim();
        const cleanUsername = username.trim();
        const cleanEmail = email.trim().toLowerCase();

        const existingUser = db.prepare(`
            SELECT id FROM users
            WHERE username = ? OR email = ?
        `).get(cleanUsername, cleanEmail);

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "Username or email already exists."
            });
        }

        const passwordHash = await bcrypt.hash(password, 12);

        const result = db.prepare(`
            INSERT INTO users
            (full_name, username, email, password_hash)
            VALUES (?, ?, ?, ?)
        `).run(
            cleanName,
            cleanUsername,
            cleanEmail,
            passwordHash
        );

        req.session.userId = result.lastInsertRowid;

        res.status(201).json({
            success: true,
            message: "Account created successfully.",
            redirect: "/dashboard.html"
        });

    } catch (error) {

        if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
            return res.status(409).json({
                success: false,
                message: "Username or email already exists."
            });
        }

        console.error("Registration error:", error);

        res.status(500).json({
            success: false,
            message: "Unable to create account."
        });
    }

});


// Login
router.post("/login", async (req, res) => {

    try {

        const { identifier, password } = req.body;

        if (
            typeof identifier !== "string" ||
            typeof password !== "string" ||
            !identifier.trim() ||
            !password ||
            identifier.length > 254 ||
            password.length > 72
        ) {
            return res.status(400).json({
                success: false,
                message: "Enter your username/email and password."
            });
        }

        const user = db.prepare(`
            SELECT id, full_name, username, email, password_hash
            FROM users
            WHERE username = ? COLLATE NOCASE
               OR email = ? COLLATE NOCASE
        `).get(identifier.trim(), identifier.trim());

        const validPassword = user
            ? await bcrypt.compare(password, user.password_hash)
            : false;

        if (!validPassword) {
            return res.status(401).json({
                success: false,
                message: "Invalid username/email or password."
            });
        }

        req.session.regenerate((error) => {

            if (error) {
                return res.status(500).json({
                    success: false,
                    message: "Unable to start your session."
                });
            }

            req.session.userId = user.id;

            req.session.save((saveError) => {

                if (saveError) {
                    return res.status(500).json({
                        success: false,
                        message: "Unable to save your session."
                    });
                }

                res.json({
                    success: true,
                    message: "Login successful.",
                    redirect: "/dashboard.html"
                });

            });

        });

    } catch (error) {

        console.error("Login error:", error);

        res.status(500).json({
            success: false,
            message: "Unable to log in."
        });
    }

});


// Current logged-in user
router.get("/me", (req, res) => {

    if (!req.session.userId) {
        return res.status(401).json({
            success: false,
            message: "Please log in."
        });
    }

    const user = db.prepare(`
        SELECT id, full_name, username, email, created_at
        FROM users
        WHERE id = ?
    `).get(req.session.userId);

    if (!user) {
        return res.status(401).json({
            success: false,
            message: "Account not found."
        });
    }

    res.json({
        success: true,
        user
    });

});


// Logout
router.post("/logout", (req, res) => {

    req.session.destroy((error) => {

        if (error) {
            return res.status(500).json({
                success: false,
                message: "Unable to log out."
            });
        }

        res.clearCookie("quizbattle.sid");

        res.json({
            success: true,
            message: "Logged out successfully."
        });

    });

});

module.exports = router;
