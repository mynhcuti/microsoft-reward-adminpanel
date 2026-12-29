import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { matchesToken } from '../../dist/control-api/access.js'
import { readJsonObject, sendJson } from '../../dist/control-api/http.js'

const secret = () => randomBytes(32).toString('hex')
const local = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

export function createAdminAccess({ root, host, port, token, readOnly, origin }) {
    const loopback = local.has(host)
    if (!loopback && (!token || !origin)) throw new Error('Remote Admin requires ADMIN_TOKEN and ADMIN_ORIGIN.')
    if (!token) {
        const filename = path.join(root, 'config', 'admin-token')
        fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 })
        try {
            fs.writeFileSync(filename, secret(), { flag: 'wx', mode: 0o600 })
        } catch (error) {
            if (error.code !== 'EEXIST') throw error
        }
        token = fs.readFileSync(filename, 'utf8').trim()
        if (!token) throw new Error('Empty config/admin-token')
        console.log('[ADMIN] Mã đăng nhập nằm trong config/admin-token. Không chia sẻ tệp này.')
    }
    const configured = origin ? new URL(origin) : null
    const sessions = new Map()
    function endSession(id) {
        const session = sessions.get(id)
        sessions.delete(id)
        if (session) for (const stream of session.streams) stream.end()
    }
    const cookie = 'rewards_admin_' + port
    const duration = 8 * 60 * 60
    return async function authorize(req, res, url) {
        const deny = (status, error) => {
            sendJson(res, status, { error })
            return false
        }
        const authority = req.headers.host
        if (
            !authority ||
            (configured
                ? authority !== configured.host
                : !['127.0.0.1', 'localhost', '[::1]'].some(name => authority === name + ':' + port))
        )
            return deny(403, 'Host không hợp lệ.')
        const expected = configured?.origin ?? 'http://' + authority
        if ((req.headers.origin && req.headers.origin !== expected) || req.headers['sec-fetch-site'] === 'cross-site')
            return deny(403, 'Nguồn yêu cầu không hợp lệ.')
        if (!url.pathname.startsWith('/api/')) return true
        const id = req.headers.cookie
            ?.split(/;\s*/)
            .find(x => x.startsWith(cookie + '='))
            ?.slice(cookie.length + 1)
        const bearer = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1]
        const write = req.method !== 'GET'
        if (write && !bearer && req.headers.origin !== expected) return deny(403, 'Yêu cầu cần có Origin hợp lệ.')
        if (write && req.method !== 'DELETE' && !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? ''))
            return deny(415, 'Cần gửi JSON.')
        const now = Date.now()
        if (req.method === 'POST' && url.pathname === '/api/login') {
            const body = await readJsonObject(req)
            if (typeof body.token !== 'string' || !matchesToken(body.token, token))
                return deny(401, 'Mã đăng nhập không đúng.')
            for (const [key, session] of sessions) if (session.expiry <= now) endSession(key)
            endSession(id)
            if (sessions.size >= 64) return deny(429, 'Quá nhiều phiên đăng nhập.')
            const value = secret()
            sessions.set(value, { expiry: now + duration * 1000, streams: new Set() })
            res.setHeader(
                'Set-Cookie',
                cookie +
                    '=' +
                    value +
                    '; HttpOnly; SameSite=Strict; Path=/api; Max-Age=' +
                    duration +
                    (expected.startsWith('https:') ? '; Secure' : '')
            )
            sendJson(res, 200, { ok: true })
            return false
        }
        if (!((bearer && matchesToken(bearer, token)) || (id && sessions.get(id)?.expiry > now)))
            return deny(401, 'Vui lòng đăng nhập Admin.')
        if (req.method === 'GET' && url.pathname === '/api/access') {
            sendJson(res, 200, {
                sessions: [...sessions.values()].filter(s => s.expiry > now).length,
                expires: sessions.get(id)?.expiry ?? null,
                local: loopback
            })
            return false
        }
        if (!readOnly && req.method === 'POST' && url.pathname === '/api/revoke') {
            for (const key of sessions.keys()) if (key !== id) endSession(key)
            sendJson(res, 200, { ok: true })
            return false
        }
        if (req.method === 'POST' && url.pathname === '/api/logout') {
            endSession(id)
            res.setHeader('Set-Cookie', cookie + '=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0')
            sendJson(res, 200, { ok: true })
            return false
        }
        if (readOnly && write) return deny(403, 'Admin đang ở chế độ chỉ đọc.')
        if (!bearer && url.pathname === '/api/run/events') {
            const session = sessions.get(id)
            session.streams.add(res)
            const timer = setTimeout(() => endSession(id), Math.max(1, session.expiry - now))
            res.once('close', () => {
                session.streams.delete(res)
                clearTimeout(timer)
            })
        }
        return true
    }
}
