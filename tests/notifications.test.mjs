import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fixture } from './fixture.mjs'

const token = '123456:' + 'Z'.repeat(35),
    fields = { botToken: token, chatId: '123456789' }
function client(admin) {
    const call = (route, body) =>
        fetch(admin + '/api/' + route, {
            headers: { Authorization: 'Bearer test-admin', 'Content-Type': 'application/json' },
            method: body ? 'POST' : 'GET',
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(6500)
        })
    const send = (op, body) => call('manage/' + op, body)
    const channel = async key => {
        const info = await (await call('manage')).json()
        assert.doesNotMatch(JSON.stringify(info), /fake-test-token|ZZZZZZZZZ|123456789|sample-topic/)
        return info.channels.find(c => c.key === key)
    }
    return { call, send, channel }
}
test('Admin config, masked Telegram discovery, events, cooldown, history and stale updates', async t => {
    const { root, admin, file } = await fixture(t)
    const { call, send, channel } = client(admin)
    const key = 'telegram'
    assert.equal((await fetch(admin + '/api/manage/deliveries')).status, 401)
    const initial = await channel(key)
    const tg = { key, fields, enabled: true, events: ['session', 'summary', 'voucher'], revision: initial.revision }
    const chats = await (await send('chats', tg)).json()
    assert.deepEqual(chats, { chats: [{ id: '123456789', type: 'private' }] })
    assert.equal((await send('channel', { ...tg, events: ['invalid'] })).status, 400)
    assert.equal((await send('channel', tg)).status, 200)
    assert.equal((await send('channel', tg)).status, 409)
    const after = await channel(key)
    assert.equal(after.ready, true)
    assert.deepEqual(after.events, tg.events)
    assert.equal((await send('channel', { ...tg, revision: after.revision, fields: {} })).status, 200)
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'config.json'))).webhook.telegram.botToken, token)
    assert.deepEqual(await (await send('test', { key })).json(), { ok: true, code: 200 })
    assert.equal((await send('test', { key })).status, 429)
    const store = JSON.parse(fs.readFileSync(file))
    store.vouchers[0].expiresAt = new Date(Date.now() + 86400000).toISOString()
    fs.writeFileSync(file, JSON.stringify(store))
    for (let i = 0; i < 2; i++) assert.equal((await call('sync-rewards', {})).status, 200)
    assert.equal((await call('run/start', {})).status, 202)
    let history = []
    for (let attempt = 0; attempt < 65; attempt++) {
        history = (await (await send('deliveries')).json()).history
        if (history.some(r => r.event === 'summary')) break
        await new Promise(resolve => setTimeout(resolve, 100))
    }
    assert.deepEqual(history.map(r => r.event).sort(), ['session', 'summary', 'test', 'voucher'])
    assert.ok(history.every(r => r.ok && r.channel === key))
    assert.doesNotMatch(JSON.stringify(history), /PRIVATE|ZZZZZ|123456789|@/)
    assert.doesNotMatch(fs.readFileSync(path.join(root, 'outbox.log'), 'utf8'), /PRIVATE|@|ZZZZZ|123456789/)
})
test('Webhook validation, environment locks, test failure and ntfy', async t => {
    const { admin, root } = await fixture(t, { CONFIG_TELEGRAM_BOTTOKEN: token })
    const { send, channel } = client(admin)
    const info = await channel('telegram')
    assert.ok(info.locked.includes('botToken'))
    assert.equal((await send('chats', { key: 'telegram', fields })).status, 409)
    assert.equal(
        (
            await send('channel', {
                key: 'telegram',
                fields: { chatId: fields.chatId },
                revision: info.revision,
                events: ['summary'],
                enabled: true
            })
        ).status,
        200
    )
    assert.ok(!fs.readFileSync(path.join(root, 'config.json'), 'utf8').includes(token))
    for (const url of [
        'http://127.0.0.1/',
        'https://discord.com.example.invalid/',
        'https://discord.com/api/webhooks/123456/../../internal'
    ])
        assert.equal((await send('test', { key: 'discord', fields: { url } })).status, 400)
    const discord = { key: 'discord', fields: { url: 'https://discord.com/api/webhooks/123456/' + 'A'.repeat(32) } }
    assert.deepEqual(await (await send('test', discord)).json(), { ok: false, code: 403 })
    const ntfy = { key: 'ntfy', fields: { topic: 'sample-topic', token: 'fake-test-token' } }
    assert.deepEqual(await (await send('test', ntfy)).json(), { ok: true, code: 200 })
    assert.equal((await channel('ntfy')).ready, false)
    assert.equal(
        (
            await send('channel', {
                ...ntfy,
                enabled: true,
                events: ['voucher'],
                revision: (await channel('ntfy')).revision
            })
        ).status,
        200
    )
    assert.equal((await channel('ntfy')).ready, true)
    const { history } = await (await send('deliveries')).json()
    assert.deepEqual(
        history.map(r => [r.channel, r.ok, r.code]),
        [
            ['ntfy', true, 200],
            ['discord', false, 403]
        ]
    )
})
