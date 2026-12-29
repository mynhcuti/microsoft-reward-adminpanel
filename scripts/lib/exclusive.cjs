const { DatabaseSync } = require('node:sqlite')
const fs = require('node:fs')
const path = require('node:path')

// SQLite releases this write lock when the process exits, including an unclean exit.
function acquire(file, runId = '', wait = 0) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    const db = new DatabaseSync(file)
    try {
        db.exec('PRAGMA busy_timeout = ' + Number(wait))
        db.exec('BEGIN IMMEDIATE')
    } catch (error) {
        db.close()
        if (error.errcode !== 5) throw error
        let owner
        try {
            owner = fs.readFileSync(file + '.owner', 'utf8')
        } catch {
            /* optional display hint */
        }
        throw Object.assign(new Error('A writer is already active.'), {
            code: runId ? 'ALREADY_RUNNING' : 'CONFLICT',
            status: 409,
            runId: owner
        })
    }
    if (runId) {
        try {
            fs.writeFileSync(file + '.owner', runId, { mode: 0o600 })
        } catch (error) {
            db.close()
            throw error
        }
    }
    return () => db.close()
}

function acquireRun(root, runId) {
    return acquire(path.join(root, 'config', 'runner.lock.db'), runId)
}

module.exports = { acquire, acquireRun }
