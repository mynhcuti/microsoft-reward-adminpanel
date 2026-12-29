import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { backup, DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { getProjectRoot, loadEnvFile, resolveProjectFile } from '../lib/projectFiles.cjs'
import { acquireRun, acquire } from '../lib/exclusive.cjs'
import { createStore } from '../lib/adminStore.js'
import { getSessionDbPath } from '../lib/sessionDatabase.cjs'
import { resolveConfigOverrides } from '../../dist/config/ConfigEnvOverrides.js'

// Keep a portable, private backup outside the web root. Do not copy a live SQLite file directly.
export async function backupProject(root, sessionPath) {
    const unlock = acquireRun(root, randomUUID())
    const config = path.join(root, 'config')
    const store = path.join(config, 'admin-store.json')
    const folder = path.join(config, 'backups', new Date().toISOString().replaceAll(':', '-') + '-' + randomUUID())
    try {
        fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
        const release = acquire(store + '.lock.db', '', 1500)
        try {
            const snapshot = createStore(store).load()
            if (!fs.existsSync(store))
                fs.writeFileSync(path.join(folder, 'admin-store.json'), JSON.stringify(snapshot), {
                    mode: 0o600,
                    flag: 'wx'
                })
            for (const file of [
                store,
                path.join(config, 'run-history.json'),
                path.join(config, 'dashboard-history.json'),
                path.join(config, 'schedule.json'),
                path.join(root, 'config.json')
            ]) {
                if (!file || !fs.existsSync(file)) continue
                const raw = fs.readFileSync(file)
                JSON.parse(raw)
                fs.writeFileSync(path.join(folder, path.basename(file)), raw, { mode: 0o600, flag: 'wx' })
            }
        } finally {
            release()
        }
        const { exists, dbPath } = getSessionDbPath(root, sessionPath)
        if (exists) {
            const sqlite = path.join(folder, 'sessions.db')
            const db = new DatabaseSync(dbPath, { readOnly: true })
            try {
                await backup(db, sqlite)
            } finally {
                db.close()
            }
            fs.chmodSync(sqlite, 0o600)
            const copy = new DatabaseSync(sqlite, { readOnly: true })
            try {
                if (copy.prepare('PRAGMA quick_check').get().quick_check !== 'ok')
                    throw Error('SQLite verification failed')
            } finally {
                copy.close()
            }
        }
        fs.writeFileSync(path.join(folder, 'COMPLETE'), new Date().toISOString(), { mode: 0o600 })
        return folder
    } finally {
        unlock()
    }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const root = getProjectRoot(path.dirname(fileURLToPath(import.meta.url)))
    loadEnvFile(root)
    const file = resolveProjectFile('config.json', root)
    const config = resolveConfigOverrides(file ? JSON.parse(fs.readFileSync(file, 'utf8')) : {})
    console.log('Verified backup:', await backupProject(root, config.sessionPath ?? 'sessions'))
}
