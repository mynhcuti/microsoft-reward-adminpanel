import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { problem } from './adminStore.js'
import { resolveProjectFile, writeJsonAtomic } from './projectFiles.cjs'
import { acquire } from './exclusive.cjs'
import { recentDeliveries, recordDelivery, recentlySent } from './delivery.cjs'
import { ENV_OVERRIDES, resolveConfigOverrides } from '../../dist/config/ConfigEnvOverrides.js'

const fields = { telegram: ['botToken', 'chatId'], discord: ['url'], ntfy: ['topic', 'token'] }
const names = Object.keys(fields)
const events = ['summary', 'session', 'voucher', 'logs']
const ready = (key, c) =>
    key === 'telegram' ? !!(c.botToken && c.chatId) : key === 'discord' ? !!c.url : !!(c.url && c.topic)
const locked = key =>
    ENV_OVERRIDES.filter(o => o.path.startsWith('webhook.' + key + '.') && !!process.env[o.env]).map(
        o => o.path.split('.')[2]
    )
const revision = file => (file ? String(fs.statSync(file, { bigint: true }).mtimeNs) : 'none')
function validate(key, c, lookup = false) {
    if (key === 'telegram') {
        if (!/^\d{5,16}:[a-zA-Z0-9_-]{25,100}$/.test(c.botToken)) throw problem(400, 'Bot Token không hợp lệ.')
        if (!lookup && !/^(?:-?\d{1,20}|@[a-zA-Z0-9_]{5,32})$/.test(String(c.chatId)))
            throw problem(400, 'Chat ID không hợp lệ.')
    } else if (key === 'discord') {
        if (
            !/^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d{5,25}\/[a-zA-Z0-9._-]{15,256}$/.test(
                c.url
            )
        )
            throw problem(400, 'URL webhook Discord không hợp lệ.')
    } else {
        // The base is provisioned by the operator, never a URL supplied by a browser.
        if (
            !/^https:\/\/[^\s?#@]+$/.test(c.url) ||
            !/^[\w-]{1,64}$/.test(c.topic) ||
            ['app', 'static', 'file', 'docs', 'settings', 'v1'].includes(c.topic)
        )
            throw problem(400, 'Cần máy chủ HTTPS và topic ntfy hợp lệ.')
        if (c.token && !/^[\x21-\x7e]{1,512}$/.test(c.token)) throw problem(400, 'Token ntfy không hợp lệ.')
    }
}
function payload(key, c, text) {
    if (key === 'telegram')
        return ['https://api.telegram.org/bot' + c.botToken + '/sendMessage', { chat_id: c.chatId, text }]
    if (key === 'discord') return [c.url + '?wait=true', { content: text, allowed_mentions: { parse: [] } }]
    return [c.url.replace(/\/+$/, '') + '/' + c.topic, text]
}
export function notificationCenter({ root, pm, storage, effectiveConfig, readOnly, accounts, request = fetch }) {
    const file = () => resolveProjectFile('config.json', root)
    const pending = new Set(),
        cooldown = new Map()
    function metadata() {
        const { webhook } = effectiveConfig()
        return names.map(key => {
            const c = webhook[key]
            return {
                key,
                enabled: !!c.enabled,
                ready: ready(key, c),
                events: c.events ?? (c.enabled ? ['logs'] : ['summary', 'session', 'voucher']),
                locked: locked(key),
                configured: fields[key].filter(k => !!c[k]),
                custom: key === 'ntfy' && !!c.url && c.url.replace(/\/+$/, '') !== 'https://ntfy.sh',
                revision: revision(file())
            }
        })
    }
    function draft(body, lookup = false) {
        const key = body.key
        if (!names.includes(key) || (lookup && key !== 'telegram')) throw problem(400, 'Kênh không hợp lệ.')
        const current = effectiveConfig().webhook[key]
        const c = { ...current },
            changes = {}
        for (const field of lookup ? ['botToken'] : fields[key]) {
            const value = body.fields?.[field]
            if (value === undefined || value === '') continue
            if (locked(key).includes(field)) throw problem(409, 'Thông tin do biến môi trường quản lý.')
            if (typeof value !== 'string' || !value.trim() || value.length > 1024)
                throw problem(400, 'Thông tin không hợp lệ.')
            changes[field] = c[field] = value.trim()
        }
        if (key === 'ntfy' && !c.url) changes.url = c.url = 'https://ntfy.sh'
        if (key === 'ntfy' && body.clearToken && !locked(key).includes('token')) changes.token = c.token = ''
        return { key, c, changes }
    }
    function save(body) {
        const target = file()
        if (!target) throw problem(409, 'Run npm run setup:config')
        const release = acquire(path.join(root, 'config', 'notifications.lock.db'), '', 500)
        try {
            if (body.revision !== revision(target))
                throw problem(409, 'Cấu hình đã thay đổi. Mở lại cửa sổ để cập nhật.')
            const { key, c, changes } = draft(body)
            if (
                typeof body.enabled !== 'boolean' ||
                !Array.isArray(body.events) ||
                body.events.some(e => !events.includes(e)) ||
                (body.enabled && !body.events.length)
            )
                throw problem(400, 'Kiểm tra lại lựa chọn sự kiện.')
            if (body.enabled || Object.keys(changes).length) validate(key, c)
            if (locked(key).includes('enabled')) {
                if (body.enabled !== c.enabled) throw problem(409, 'Trạng thái do biến môi trường quản lý.')
            } else changes.enabled = body.enabled
            const raw = JSON.parse(fs.readFileSync(target, 'utf8'))
            raw.webhook ??= {}
            raw.webhook[key] = { ...raw.webhook[key], ...changes, events: [...new Set(body.events)] }
            const next = resolveConfigOverrides(raw).webhook[key]
            if (
                !next.events ||
                next.enabled !== body.enabled ||
                Object.entries(changes).some(([k, v]) => next[k] !== v)
            )
                throw problem(409, 'Kiểm tra cấu hình máy chủ.')
            writeJsonAtomic(target, raw)
            return { ok: true }
        } finally {
            release()
        }
    }
    async function transmit(key, c, event, text, ref = '') {
        let code = 0,
            ok
        try {
            validate(key, c)
            const [url, data] = payload(key, c, text)
            const headers =
                key === 'ntfy'
                    ? {
                          'Content-Type': 'text/plain; charset=utf-8',
                          ...(c.token ? { Authorization: 'Bearer ' + c.token } : {})
                      }
                    : { 'Content-Type': 'application/json' }
            const r = await request(url, {
                method: 'POST',
                headers,
                body: typeof data === 'string' ? data : JSON.stringify(data),
                redirect: 'error',
                signal: AbortSignal.timeout(9000)
            })
            code = r.status
            ok = r.ok
            if (key === 'telegram' && ok) ok = (await r.json()).ok === true
            else await r.body?.cancel()
        } catch {
            ok = false
        }
        recordDelivery(key, event, ok, code, root, ref)
        return { ok, code }
    }
    async function manual(body, lookup) {
        const { key, c } = draft(body, lookup)
        validate(key, c, lookup)
        const action = key + (lookup ? '-lookup' : '-test')
        if ((cooldown.get(action) ?? 0) > Date.now()) throw problem(429, 'Vui lòng đợi vài giây rồi thử lại.')
        cooldown.set(action, Date.now() + 3000)
        if (!lookup) return transmit(key, c, 'test', '🌸 Rewards OS · Tin nhắn thử nghiệm. Kênh thông báo đã kết nối.')
        try {
            const response = await request(
                'https://api.telegram.org/bot' + c.botToken + '/getUpdates?limit=100&timeout=0',
                { redirect: 'error', signal: AbortSignal.timeout(9000) }
            )
            if (response.status === 409)
                throw problem(409, 'Bot đang dùng webhook hoặc có tiến trình khác nhận tin. Hãy nhập Chat ID thủ công.')
            if (!response.ok) throw Error()
            const json = await response.json()
            if (!json.ok || !Array.isArray(json.result)) throw Error()
            const chats = new Map()
            for (const update of json.result.reverse()) {
                const chat = (update.message ?? update.channel_post ?? update.my_chat_member)?.chat
                if (!Number.isSafeInteger(chat?.id) || chats.has(chat.id)) continue
                chats.set(chat.id, { id: String(chat.id), type: chat.type })
            }
            return { chats: [...chats.values()] }
        } catch (e) {
            if (e.publicMessage) throw e
            throw problem(502, 'Không lấy được Chat ID. Kiểm tra Bot Token và kết nối.')
        }
    }
    async function publish(event, text, identity) {
        if (readOnly) return
        const webhook = effectiveConfig().webhook
        await Promise.all(
            names.map(async key => {
                const c = webhook[key]
                if (!c.enabled || !c.events?.includes(event) || !ready(key, c)) return
                const ref = createHash('sha256')
                    .update(JSON.stringify([key, event, c.chatId ?? c.topic ?? c.url, identity]))
                    .digest('hex')
                if (pending.has(ref) || recentlySent(root, ref)) return
                pending.add(ref)
                try {
                    await transmit(key, c, event, text, ref)
                } finally {
                    pending.delete(ref)
                }
            })
        )
    }
    async function check() {
        if (readOnly) return
        const { webhook } = effectiveConfig()
        if (
            !names.some(k => {
                const c = webhook[k]
                return c.enabled && c.events?.some(e => e === 'voucher' || e === 'session')
            })
        )
            return
        const { accountSnapshots, vouchers } = storage.load()
        const issues = accounts().filter(a => accountSnapshots[a.email.toLowerCase()]?.sessionIssue)
        const due = vouchers.filter(
            v =>
                !v.isDemo &&
                v.status === 'available' &&
                Date.parse(v.expiresAt) > Date.now() &&
                Date.parse(v.expiresAt) <= Date.now() + 7 * 86400000
        )
        const jobs = []
        if (issues.length)
            jobs.push(
                publish(
                    'session',
                    'Rewards OS · Cần kiểm tra phiên đăng nhập của tài khoản ' +
                        issues.map(a => '#' + a.index).join(', ') +
                        '.',
                    issues.map(a => a.email).sort()
                )
            )
        if (due.length)
            jobs.push(
                publish(
                    'voucher',
                    'Rewards OS · ' +
                        due.length +
                        ' voucher chưa dùng sẽ hết hạn trong 7 ngày tới. Xem Kho voucher để kiểm tra.',
                    due.map(v => v.id + v.expiresAt).sort()
                )
            )
        await Promise.all(jobs)
    }
    async function summary(exit) {
        if (readOnly) return
        const item = pm.getHistory().find(r => r.runId === exit.runId)
        if (!item || item.run.operation === 'session-regeneration') return
        const run = item.run
        const points = Number.isFinite(run.collected)
            ? run.collected.toLocaleString('vi-VN') + ' điểm'
            : 'chưa xác định số điểm'
        const status =
            {
                completed: 'Hoàn tất',
                failed: 'Lỗi',
                partial: 'Hoàn tất một phần',
                cancelled: 'Đã hủy',
                interrupted: 'Gián đoạn'
            }[exit.status] ?? 'Kết thúc'
        await publish(
            'summary',
            'Rewards OS · ' +
                status +
                ' · ' +
                points +
                ' · ' +
                run.accounts.filter(a => a.success).length +
                '/' +
                (run.accountsTotal ?? run.accounts.length) +
                ' tài khoản thành công.',
            item.runId
        )
    }
    const safe = task => arg =>
        void task(arg).catch(() => console.warn('[ADMIN] Unable to evaluate notification rules.'))
    const onSync = safe(check),
        onExit = safe(summary)
    if (!readOnly) {
        pm.on('exit', onExit)
        pm.on('sync', onSync)
    }
    const timer = readOnly ? null : setInterval(onSync, 3600000).unref()
    return {
        metadata,
        save,
        manual,
        history: () => recentDeliveries(root),
        dispose() {
            clearInterval(timer)
            pm.off('exit', onExit)
            pm.off('sync', onSync)
        }
    }
}
