const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { getProjectRoot } = require('./projectFiles.cjs')

// Workers and Admin share the receipt ledger. Never store message bodies, URLs or credentials.
function ledger(root, write, action) {
    const file = path.join(root, 'config', 'notification-history.db')
    if (!write && !fs.existsSync(file)) return []
    if (write) fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    const db = new DatabaseSync(file, { readOnly: !write })
    try {
        db.exec('PRAGMA busy_timeout=1200')
        if (write)
            db.exec(
                'CREATE TABLE IF NOT EXISTS reminders (ref TEXT PRIMARY KEY, untilAt INTEGER); CREATE TABLE IF NOT EXISTS receipts(id INTEGER PRIMARY KEY, at INTEGER, channel TEXT, event TEXT, ok INTEGER, code INTEGER, ref TEXT)'
            )
        return action(db)
    } finally {
        db.close()
    }
}
function recordDelivery(channel, event, ok, code, root, reference = '') {
    try {
        ledger(root ?? getProjectRoot(__dirname), true, db => {
            db.exec('BEGIN IMMEDIATE')
            db.prepare('INSERT INTO receipts(at,channel,event,ok,code,ref) VALUES(?,?,?,?,?,?)').run(
                Date.now(),
                channel,
                event,
                Number(ok),
                code,
                reference
            )
            if (reference && ok) {
                db.prepare('DELETE FROM reminders WHERE untilAt<=?').run(Date.now())
                db.prepare('INSERT OR REPLACE INTO reminders VALUES (?,?)').run(reference, Date.now() + 86400000)
            }
            db.exec('DELETE FROM receipts WHERE id <= (SELECT MAX(id) - 500 FROM receipts); COMMIT')
        })
    } catch {
        console.warn('[ADMIN] Could not write notification history.')
    }
}
function recentDeliveries(root) {
    return ledger(root, false, db =>
        db
            .prepare('SELECT id,at,channel,event,ok,code FROM receipts ORDER BY id DESC LIMIT 100')
            .all()
            .map(r => ({ ...r, ok: !!r.ok }))
    )
}
function recentlySent(root, ref) {
    return !!ledger(root, false, db =>
        db.prepare('SELECT 1 AS sent FROM reminders WHERE ref=? AND untilAt>?').get(ref, Date.now())
    )?.sent
}
module.exports = { recordDelivery, recentDeliveries, recentlySent }
