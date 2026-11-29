
const session = require("express-session");
const db = require("../database/db");

class SQLiteSessionStore extends session.Store {

    constructor() {
        super();

        this.getSession = db.prepare(
            "SELECT sess FROM sessions WHERE sid = ? AND expires_at > ?"
        );

        this.saveSession = db.prepare(`
            INSERT INTO sessions (sid, sess, expires_at)
            VALUES (?, ?, ?)
            ON CONFLICT(sid)
            DO UPDATE SET
                sess = excluded.sess,
                expires_at = excluded.expires_at
        `);

        this.deleteSession = db.prepare(
            "DELETE FROM sessions WHERE sid = ?"
        );

        this.cleanSessions = db.prepare(
            "DELETE FROM sessions WHERE expires_at <= ?"
        );

        // Remove expired sessions every hour
        this.cleanupTimer = setInterval(() => {
            this.cleanSessions.run(Date.now());
        }, 60 * 60 * 1000);

        this.cleanupTimer.unref();
    }

    get(sid, callback) {
        try {
            const row = this.getSession.get(sid, Date.now());

            callback(
                null,
                row ? JSON.parse(row.sess) : null
            );
        } catch (error) {
            callback(error);
        }
    }

    set(sid, sess, callback) {
        try {
            const expiresAt = sess.cookie?.expires
                ? new Date(sess.cookie.expires).getTime()
                : Date.now() + 24 * 60 * 60 * 1000;

            this.saveSession.run(
                sid,
                JSON.stringify(sess),
                expiresAt
            );

            callback?.(null);
        } catch (error) {
            callback?.(error);
        }
    }

    destroy(sid, callback) {
        try {
            this.deleteSession.run(sid);
            callback?.(null);
        } catch (error) {
            callback?.(error);
        }
    }

}

module.exports = SQLiteSessionStore;
