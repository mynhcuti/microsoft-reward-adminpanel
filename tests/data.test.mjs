import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {
    createStore,
    patchVoucher,
    publicVoucher,
    findVoucher,
    mergeSnapshotsIntoStore
} from '../scripts/lib/adminStore.js'
import { createSyncQueue } from '../scripts/lib/adminSync.js'
import { acquireRun } from '../scripts/lib/exclusive.cjs'
import { sanitizeLogMessage, sanitizeLogData } from '../scripts/lib/logging.cjs'
const email = 'demo@example.invalid'
const order = {
    id: 'v',
    orderId: 'a',
    accountEmail: email,
    status: 'available',
    code: 'PRIVATE',
    pin: 'PRIVATE',
    redeemUrl: 'https://example.invalid/PRIVATE',
    credentials: [{ value: 'PRIVATE' }],
    provider: 'Shop',
    sku: 'S',
    imageUrl: 'abc',
    orderStatus: 'sent'
}
function fixture(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rewards-'))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    const file = path.join(dir, 'admin-store.json')
    return { dir, file, ...createStore(file) }
}

test('no write on read, status-only change preserves metadata and backup', t => {
    const { load, update, file } = fixture(t)
    assert.deepEqual(load().vouchers, [])
    assert.equal(fs.existsSync(file), false)
    update(s => s.vouchers.push({ ...order }))
    update(s => patchVoucher(findVoucher(s, 'v', '0'), { status: 'used' }))
    assert.deepEqual(createStore(file).load().vouchers[0], { ...order, status: 'used', revision: 1 })
    assert.deepEqual(createStore(file + '.bak').load().vouchers, [order])
    assert.throws(() => update(s => patchVoucher(findVoucher(s, 'v', '0'), { status: 'available' })), { status: 409 })
    assert.throws(() => update(s => patchVoucher(s.vouchers[0], { orderId: 'bad' })), { status: 400 })
    assert.doesNotMatch(JSON.stringify(publicVoucher(order)), /PRIVATE/)
})
for (const content of ['{', 'null', '{}', '[]', '{"vouchers":[{}],"accountSnapshots":{},"accountNotes":{}}']) {
    test('invalid store is never overwritten ' + content, t => {
        const { file, load, update } = fixture(t)
        fs.writeFileSync(file, content)
        assert.throws(load, { status: 503 })
        assert.throws(() => update(() => {}), { status: 503 })
        assert.equal(fs.readFileSync(file, 'utf8'), content)
        assert.equal(fs.existsSync(file + '.bak'), false)
    })
}
test('read errors do not seed defaults', t => {
    const { file, load } = fixture(t)
    fs.mkdirSync(file)
    assert.throws(load, { status: 503 })
})
test('orders are scoped by account and a late sync cannot replace newer data', t => {
    const store = fixture(t).load()
    const a = { email, orders: [order], syncedAt: '2026-01-01', availablePoints: 0, ok: true }
    assert.equal(mergeSnapshotsIntoStore(store, [a, a]), 1)
    mergeSnapshotsIntoStore(store, [{ ...a, email: 'second@example.invalid' }])
    assert.equal(store.vouchers.length, 2)
    assert.notEqual(store.vouchers[0].id, store.vouchers[1].id)
    patchVoucher(store.vouchers[0], { status: 'used' })
    mergeSnapshotsIntoStore(store, [
        { ...a, orders: [{ ...order, code: 'ORD-unknown' }] },
        { email, ok: false, syncedAt: '2026-01-03' },
        { ...a, availablePoints: 88, syncedAt: '2026-01-02' }
    ])
    const snap = store.accountSnapshots[email]
    assert.equal(snap.lastAttemptAt, '2026-01-03')
    assert.equal(snap.lastSuccessAt, '2026-01-01')
    assert.equal(snap.availablePoints, 0)
    assert.equal(store.vouchers[0].code, 'PRIVATE')
    assert.equal(store.vouchers[0].status, 'used')
})
test('one writer per project, lock can be acquired after release', t => {
    const { dir } = fixture(t)
    const unlock = acquireRun(dir, 'a')
    try {
        assert.throws(() => acquireRun(dir, 'b'), { code: 'ALREADY_RUNNING', runId: 'a' })
    } finally {
        unlock()
    }
    acquireRun(dir, 'b')()
})
test('coalesced collection and partial failure notify after commit', async () => {
    const events = []
    const queue = createSyncQueue({
        collect: async key => {
            events.push('collect')
            if (key === 'bad') throw Error()
            return { ok: true }
        },
        commit: () => {
            events.push('commit')
            return 1
        },
        notify: () => events.push('notify')
    })
    const [a, b] = await Promise.all([queue([email, 'bad']), queue([email])])
    assert.deepEqual(a, { addedOrders: 2, failed: 1 })
    assert.equal(b.failed, 0)
    assert.equal(events.filter(s => s === 'collect').length, 2)
    assert.ok(events.indexOf('commit') < events.indexOf('notify'))
})
test('sensitive log fields are masked', () => {
    assert.doesNotMatch(
        sanitizeLogMessage('PIN=PRIVATE voucher_code=PRIVATE ADMIN_TOKEN=PRIVATE redeemUrl=https://invalid/PRIVATE'),
        /PRIVATE/
    )
    assert.doesNotMatch(
        JSON.stringify(sanitizeLogData({ credentials: [{ value: 'PRIVATE' }], pin: 'PRIVATE' })),
        /PRIVATE/
    )
})

import { backupProject } from '../scripts/main/backup.js'
import { DatabaseSync } from 'node:sqlite'
test('a private backup restores voucher fields and committed SQLite WAL rows', async t => {
    const { dir } = fixture(t)
    const store = createStore(path.join(dir, 'config', 'admin-store.json'))
    store.update(s => s.vouchers.push(order))
    const sessions = path.join(dir, 'sessions')
    fs.mkdirSync(sessions)
    const db = new DatabaseSync(path.join(sessions, 'sessions.db'))
    try {
        db.exec("PRAGMA journal_mode=WAL;CREATE TABLE records(name TEXT);INSERT INTO records VALUES ('sample')")
        const copy = await backupProject(dir, sessions)
        assert.ok(fs.existsSync(path.join(copy, 'COMPLETE')))
        assert.deepEqual(createStore(path.join(copy, 'admin-store.json')).load().vouchers, [order])
        const restore = new DatabaseSync(path.join(copy, 'sessions.db'), { readOnly: true })
        try {
            assert.equal(restore.prepare('SELECT name FROM records').get().name, 'sample')
        } finally {
            restore.close()
        }
    } finally {
        db.close()
    }
})

import { AccountState } from '../dist/core/AccountState.js'
import { resolveConfigOverrides } from '../dist/config/ConfigEnvOverrides.js'
import { describeExecutionPlan } from '../dist/config/ExecutionPlan.js'
for (const mode of ['browser', 'api']) {
    test('effective config and warning cancellation in ' + mode, () => {
        const config = resolveConfigOverrides({}, { CONFIG_REWARDS_MODE: mode })
        assert.equal(describeExecutionPlan(config).mode, mode)
        const state = new AccountState()
        state.observe(
            {
                dashboard: {
                    userStatus: { availablePoints: 0 },
                    userWarnings: [{ name: 'Fraud_UserWarning_BotScore_UX' }]
                }
            },
            config
        )
        assert.equal(state.initialBalance, 0)
        assert.equal(state.signal.aborted, true)
        state.reset()
        assert.equal(state.signal.aborted, false)
        assert.equal(state.initialBalance, null)
    })
}
