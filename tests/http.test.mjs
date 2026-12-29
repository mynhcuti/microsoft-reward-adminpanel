import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fixture } from './fixture.mjs'
const request = (url, body, headers = {}, method = 'POST') =>
    fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000)
    })
const auth = { Authorization: 'Bearer test-admin' }
test('Admin authentication, SSE, redaction, reveal and write conflicts', { timeout: 30000 }, async t => {
    const { admin, file } = await fixture(t)
    const dash = admin + '/api/dashboard'
    const voucher = admin + '/api/vouchers/test'
    for (const route of ['/api/dashboard', '/api/run/events', '/api/run/logs'])
        assert.equal((await fetch(admin + route)).status, 401)
    assert.equal(
        (await request(admin + '/api/login', { token: 'test-admin' }, { Origin: 'https://example.invalid' })).status,
        403
    )
    const login = await request(admin + '/api/login', { token: 'test-admin' }, { Origin: admin })
    assert.equal(login.status, 200)
    const cookie = login.headers.get('set-cookie').split(';')[0]
    const headers = { cookie, Origin: admin }
    const response = await fetch(dash, { headers })
    const data = await response.json()
    assert.equal(response.status, 200, JSON.stringify(data))
    assert.equal(data.botConfig.rewardsMode, 'api')
    assert.doesNotMatch(JSON.stringify(data), /PRIVATE/)
    const controller = new AbortController()
    const stream = await fetch(admin + '/api/run/events', { headers, signal: controller.signal })
    assert.equal(stream.status, 200)
    const reader = stream.body.getReader()
    const chunk = await reader.read()
    assert.match(new TextDecoder().decode(chunk.value), /event: hello/)
    assert.equal((await request(voucher + '/reveal', {}, headers).then(r => r.json())).pin, 'PRIVATE')
    const edit = () => request(voucher, { status: 'used' }, { ...headers, 'If-Match': '0' }, 'PATCH')
    const changed = await edit()
    assert.equal(changed.status, 200)
    assert.doesNotMatch(await changed.text(), /PRIVATE/)
    assert.equal((await edit()).status, 409)
    const sync = await request(admin + '/api/sync-rewards', {}, headers)
    assert.equal(sync.status, 200)
    assert.doesNotMatch(await sync.text(), /PRIVATE/)
    const syncEvent = await reader.read()
    assert.match(new TextDecoder().decode(syncEvent.value), /event: sync/)
    controller.abort()
    assert.equal(JSON.parse(fs.readFileSync(file)).vouchers[0].pin, 'PRIVATE')
    fs.writeFileSync(file, '{')
    assert.equal((await fetch(dash, { headers })).status, 503)
    assert.equal(fs.readFileSync(file, 'utf8'), '{')
    await request(admin + '/api/logout', {}, headers)
    assert.equal((await fetch(dash, { headers })).status, 401)
})
test('read only forbids secrets and writes', async t => {
    const { admin } = await fixture(t, { ADMIN_READ_ONLY: 'true' })
    assert.equal((await fetch(admin + '/api/dashboard', { headers: auth })).status, 200)
    for (const endpoint of [
        'vouchers/test/reveal',
        'sync-rewards',
        'run/start',
        'manage/undo',
        'manage/backup',
        'manage/restore',
        'manage/channels',
        'manage/channel',
        'manage/chats',
        'manage/test',
        'revoke'
    ])
        assert.equal((await request(admin + '/api/' + endpoint, {}, auth)).status, 403)
})
test('both ports share one fake worker and one history', async t => {
    const { admin, api } = await fixture(t)
    const apiHeaders = { Authorization: 'Bearer test-api' }
    const results = await Promise.all([
        request(admin + '/api/run/start', {}, auth),
        request(api + '/start', {}, apiHeaders)
    ])
    assert.deepEqual(results.map(r => r.status).sort(), [202, 409])
    const status = async () => await fetch(admin + '/api/run/status', { headers: auth }).then(r => r.json())
    const current = await status()
    const control = await fetch(api + '/status', { headers: apiHeaders }).then(r => r.json())
    assert.ok(current.status.runId)
    assert.equal(current.status.runId, control.runId)
    for (let i = 0; i < 60 && (await status()).status.state !== 'idle'; i++)
        await new Promise(resolve => setTimeout(resolve, 100))
    const final = await status()
    assert.equal(final.status.state, 'idle')
    assert.equal(final.history.length, 1)
    assert.equal(final.history[0].runId, current.status.runId)
    const insights = await fetch(admin + '/api/insights', { headers: auth }).then(r => r.json())
    assert.deepEqual(
        insights.history.map(r => r.id),
        [current.status.runId]
    )
})

test('a cancelled worker never reports completion and can release its lock', { timeout: 20000 }, async t => {
    const { admin } = await fixture(t)
    const run = admin + '/api/run/'
    const start = await request(run + 'start', {}, auth)
    const { runId } = await start.json()
    assert.ok(runId)
    assert.equal((await request(run + 'stop', { runId: 'unrelated' }, auth)).status, 409)
    assert.equal((await request(run + 'stop', { runId }, auth)).status, 202)
    let current
    for (let i = 0; i < 60; i++) {
        current = (await fetch(run + 'status', { headers: auth }).then(r => r.json())).status
        if (current.state === 'idle') break
        await new Promise(resolve => setTimeout(resolve, 100))
    }
    assert.equal(current.lastExit.status, 'cancelled')
    assert.equal(current.lastExit.executionComplete, false)
    const result = await fetch(run + 'events?replay=2', { headers: { ...auth, 'Last-Event-ID': '99999' } })
    const reader = result.body.getReader()
    let text = ''
    while (!text.includes('event: log')) text += new TextDecoder().decode((await reader.read()).value)
    await reader.cancel()
    assert.ok(text.includes('event: reset') && text.indexOf('event: reset') < text.indexOf('event: log'))
})
test('local generated token grants access without becoming a public asset', async t => {
    const { admin, root } = await fixture(t, { ADMIN_TOKEN: '' })
    const token = fs.readFileSync(root + '/config/admin-token', 'utf8')
    assert.equal(token.length, 64)
    assert.equal((await fetch(admin + '/api/dashboard', { headers: { Authorization: 'Bearer ' + token } })).status, 200)
    assert.ok(!(await fetch(admin + '/config/admin-token').then(r => r.text())).includes(token))
})

test('Admin backups, rollback, one-use undo and channel validation', async t => {
    const { admin, file } = await fixture(t)
    const base = admin + '/api/'
    for (const endpoint of ['manage', 'access', 'insights']) assert.equal((await fetch(base + endpoint)).status, 401)
    const manage = async (path, body = {}) => request(base + 'manage/' + path, body, auth)
    const initial = await manage('backup')
    assert.equal(initial.status, 200)
    const data = await initial.json()
    assert.doesNotMatch(JSON.stringify(data), /PRIVATE/)
    const id = data.backups[0].id
    assert.equal((await manage('restore', { id: '../../' })).status, 404)
    assert.equal((await manage('channels', { telegram: true, discord: false, ntfy: false })).status, 400)
    const voucher = base + 'vouchers/test'
    const deleted = await request(voucher, undefined, { ...auth, 'If-Match': '0' }, 'DELETE')
    assert.equal(deleted.status, 200)
    const response = await deleted.json()
    assert.doesNotMatch(JSON.stringify(response), /PRIVATE/)
    const key = response.undo
    assert.ok(key)
    const records = () => JSON.parse(fs.readFileSync(file)).vouchers
    assert.equal(records().length, 0)
    assert.equal((await manage('undo', { key })).status, 200)
    assert.equal((await manage('undo', { key })).status, 410)
    assert.equal(records()[0].revision, 1)
    assert.equal((await request(voucher, { status: 'used' }, { ...auth, 'If-Match': '1' }, 'PATCH')).status, 200)
    assert.equal(records()[0].status, 'used')
    const restored = await manage('restore', { id })
    assert.equal(restored.status, 200)
    assert.equal((await restored.json()).backups.length, 2)
    assert.equal(records()[0].status, 'available')
    assert.equal(records()[0].pin, 'PRIVATE')
    assert.ok(records()[0].revision > 1)
})
test('Revoking other Admin sessions keeps only the caller logged in', async t => {
    const { admin } = await fixture(t)
    const login = async () => ({
        cookie: (await request(admin + '/api/login', { token: 'test-admin' }, { Origin: admin })).headers
            .get('set-cookie')
            .split(';')[0],
        Origin: admin
    })
    const a = await login(),
        b = await login()
    const access = headers => fetch(admin + '/api/access', { headers })
    assert.equal((await (await access(a)).json()).sessions, 2)
    assert.equal((await request(admin + '/api/revoke', {}, a)).status, 200)
    assert.equal((await access(b)).status, 401)
    assert.equal((await (await access(a)).json()).sessions, 1)
})

test('An invalid insights archive leaves the dashboard and original bytes intact', async t => {
    const { admin, root } = await fixture(t)
    const path = root + '/config/dashboard-history.json'
    const original = '[{"id":"broken"}]'
    fs.writeFileSync(path, original)
    assert.equal((await fetch(admin + '/api/insights', { headers: auth })).status, 503)
    assert.equal((await fetch(admin + '/api/dashboard', { headers: auth })).status, 200)
    assert.equal(fs.readFileSync(path, 'utf8'), original)
})
test('Classic Admin is available as an authenticated fallback', async t => {
    const { admin } = await fixture(t, { ADMIN_CLASSIC: 'true' })
    const html = await fetch(admin).then(r => r.text())
    assert.match(html, /app.js/)
    assert.equal((await fetch(admin + '/api/dashboard')).status, 401)
})
