import { notificationCenter } from './adminNotifications.js'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { backupProject } from '../main/backup.js'
import { createStore, problem } from './adminStore.js'
import { writeJsonAtomic, resolveProjectFile } from './projectFiles.cjs'
import { acquire, acquireRun } from './exclusive.cjs'
import { readJsonObject, sendJson } from '../../dist/control-api/http.js'
import { resolveConfigOverrides } from '../../dist/config/ConfigEnvOverrides.js'

const channels = ['telegram', 'discord', 'ntfy']
const finite = v => (Number.isFinite(v) ? v : null)
const project = entry => ({
    id: entry.runId ?? entry.run.runId ?? entry.exit?.runId,
    start: entry.startedAt,
    end: entry.endedAt,
    status: entry.exit?.status ?? entry.run.status,
    operation: entry.run.operation ?? 'rewards',
    points: finite(entry.run.collected),
    accounts: entry.run.accounts.map(a => ({
        email: a.email,
        status: a.status,
        success: a.success,
        duration: finite(a.durationSeconds),
        balance: a.pointsKnown === false ? null : finite(a.finalPoints ?? a.live?.balance),
        points: a.pointsKnown === false ? null : finite(a.collectedPoints ?? a.live?.gained),
        sources: Object.fromEntries(Object.entries(a.live?.bySource ?? {}).filter(([, v]) => Number.isFinite(v)))
    }))
})
export function dashboardRoutes({ root, pm, storage, effectiveConfig, readOnly, accounts }) {
    const notifications = notificationCenter({ root, pm, storage, effectiveConfig, readOnly, accounts })
    const directory = path.join(root, 'config', 'backups')
    const archive = path.join(root, 'config', 'dashboard-history.json')
    const recent = () => pm.getHistory().map(project)
    const history = () => {
        let saved = []
        try {
            if (fs.existsSync(archive)) saved = JSON.parse(fs.readFileSync(archive, 'utf8'))
            if (
                !Array.isArray(saved) ||
                !saved.every(
                    r =>
                        typeof r?.id === 'string' &&
                        Number.isFinite(Date.parse(r.end)) &&
                        Array.isArray(r.accounts) &&
                        r.accounts.every(
                            a => typeof a?.email === 'string' && a.sources && typeof a.sources === 'object'
                        )
                )
            )
                throw Error('Invalid entry')
        } catch {
            throw problem(503, 'Invalid dashboard history')
        }
        const all = new Map([...saved, ...recent()].map(r => [r.id, r]))
        return [...all.values()]
            .filter(r => r.id && Date.parse(r.end) >= Date.now() - 91 * 86400000)
            .sort((a, b) => Date.parse(b.end) - Date.parse(a.end))
    }
    const remember = () => {
        if (readOnly) return
        try {
            const release = acquire(archive + '.lock.db', '', 1000)
            try {
                writeJsonAtomic(archive, history(), { backup: false })
            } finally {
                release()
            }
        } catch {
            console.warn('[ADMIN] Could not save dashboard history.')
        }
    }
    pm.on('exit', remember)
    const backups = () =>
        !fs.existsSync(directory)
            ? []
            : fs
                  .readdirSync(directory, { withFileTypes: true })
                  .filter(d => d.isDirectory() && /^[\dTZ.-]+-[0-9a-f-]{36}$/i.test(d.name))
                  .filter(
                      d =>
                          fs.existsSync(path.join(directory, d.name, 'COMPLETE')) &&
                          fs.existsSync(path.join(directory, d.name, 'admin-store.json'))
                  )
                  .map(d => ({
                      id: d.name,
                      date: fs.statSync(path.join(directory, d.name, 'COMPLETE')).mtime.toISOString()
                  }))
                  .sort((a, b) => b.date.localeCompare(a.date))
    const trash = new Map()
    let saving = false
    const info = () => ({ backups: backups(), channels: notifications.metadata() })
    async function route(req, res, pathname) {
        const send = data => sendJson(res, 200, data)
        if (req.method === 'GET' && pathname === '/api/insights') return send({ history: history() })
        if (req.method === 'GET' && pathname === '/api/manage') return send(info())
        if (req.method === 'GET' && pathname === '/api/manage/deliveries')
            return send({ history: notifications.history() })
        if (req.method !== 'POST' || readOnly) return sendJson(res, 403, { error: 'Read only' })
        const body = await readJsonObject(req)
        if (pathname === '/api/manage/test' || pathname === '/api/manage/chats')
            return send(await notifications.manual(body, pathname.endsWith('/chats')))
        if (pathname === '/api/manage/undo') {
            const entry = trash.get(body.key)
            if (!entry || entry.expiry < Date.now()) throw problem(410, 'Undo expired')
            storage.update(store => {
                if (store.vouchers.some(v => v.id === entry.item.id)) throw problem(409, 'Voucher already exists')
                store.vouchers.unshift({ ...entry.item, revision: (entry.item.revision ?? 0) + 1 })
            })
            trash.delete(body.key)
            return send({ ok: true })
        }
        if (pm.getStatus().state !== 'idle' || saving) throw problem(409, 'Service busy')
        if (pathname === '/api/manage/channel') return send(notifications.save(body))
        if (pathname === '/api/manage/channels') {
            const file = resolveProjectFile('config.json', root)
            if (!file) throw problem(409, 'Run npm run setup:config')
            const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
            raw.webhook ??= {}
            for (const { key, ready } of info().channels) {
                if (typeof body[key] !== 'boolean' || (!ready && body[key] && !effectiveConfig().webhook[key].enabled))
                    throw problem(400, 'Channel is not configured')
                raw.webhook[key] = { ...raw.webhook[key], enabled: body[key] }
            }
            const next = resolveConfigOverrides(raw)
            if (channels.some(key => next.webhook[key].enabled !== body[key]))
                throw problem(409, 'Environment override')
            writeJsonAtomic(file, raw)
            return send(info())
        }
        if (['/api/manage/backup', '/api/manage/restore'].includes(pathname)) {
            const restore = pathname.endsWith('/restore')
            if (restore && !backups().some(b => b.id === body.id)) throw problem(404, 'Unknown backup')
            saving = true
            try {
                const before = JSON.stringify(storage.load())
                await backupProject(root, effectiveConfig().sessionPath)
                if (restore) {
                    const release = acquireRun(root, randomUUID())
                    try {
                        const file = path.join(directory, body.id, 'admin-store.json')
                        if (!fs.lstatSync(file).isFile()) throw problem(400, 'Invalid backup')
                        const original = createStore(file).load()
                        storage.update(store => {
                            if (before !== JSON.stringify(store)) throw problem(409, 'Store changed during backup')
                            const revision = Date.now()
                            for (const v of original.vouchers) v.revision = revision
                            store.vouchers = original.vouchers
                            store.accountNotes = original.accountNotes
                            store.accountSnapshots = original.accountSnapshots
                        })
                        trash.clear()
                    } finally {
                        release()
                    }
                }
                return send(info())
            } finally {
                saving = false
            }
        }
        return sendJson(res, 404, { error: 'Not found' })
    }
    return {
        route,
        dispose: () => {
            notifications.dispose()
            pm.off('exit', remember)
        },
        removed(item) {
            const key = randomUUID()
            trash.set(key, { item, expiry: Date.now() + 15000 })
            setTimeout(() => trash.delete(key), 15000).unref()
            return key
        }
    }
}
