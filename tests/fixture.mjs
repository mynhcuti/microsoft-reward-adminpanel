import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import net from 'node:net'
import assert from 'node:assert/strict'

async function port() {
    const s = net.createServer()
    s.listen(0, '127.0.0.1')
    await once(s, 'listening')
    const number = s.address().port
    await new Promise(resolve => s.close(resolve))
    return number
}
export async function fixture(t, options = {}) {
    const parent = path.resolve('.dev')
    fs.mkdirSync(parent, { recursive: true })
    const root = fs.mkdtempSync(path.join(parent, 'fixture-'))
    const children = []
    t.after(async () => {
        for (const child of children)
            if (child.exitCode == null && child.signalCode == null) {
                const closed = once(child, 'close')
                child.kill()
                await closed
            }
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 })
    })
    for (const p of ['dist', 'admin', 'scripts', 'package.json']) fs.cpSync(p, path.join(root, p), { recursive: true })
    fs.mkdirSync(path.join(root, 'config'))
    const email = 'test@example.invalid'
    const file = path.join(root, 'config', 'admin-store.json')
    fs.writeFileSync(
        file,
        JSON.stringify({
            accountSnapshots: {},
            accountNotes: {},
            vouchers: [
                {
                    id: 'test',
                    brand: 'Sample',
                    title: 'Test',
                    status: 'available',
                    accountEmail: email,
                    code: 'PRIVATE',
                    pin: 'PRIVATE',
                    credentials: [{ value: 'PRIVATE' }],
                    redeemUrl: 'https://example.invalid/PRIVATE'
                }
            ]
        })
    )
    fs.writeFileSync(path.join(root, 'config.json'), '{}')
    fs.writeFileSync(path.join(root, 'fake.cjs'), 'setTimeout(()=>process.exit(0),2200)')
    const adminPort = await port(),
        apiPort = await port()
    const admin = 'http://127.0.0.1:' + adminPort
    const api = 'http://127.0.0.1:' + apiPort
    const env = {
        ...Object.fromEntries(
            Object.entries(process.env).filter(([k]) =>
                /^(systemroot|windir|temp|tmp|path|home|userprofile|localappdata)$/i.test(k)
            )
        ),
        ACCOUNT_1_EMAIL: email,
        ADMIN_PORT: String(adminPort),
        API_PORT: String(apiPort),
        ADMIN_TOKEN: 'test-admin',
        API_TOKEN: 'test-api',
        API_RUN_COMMAND: process.execPath,
        API_RUN_ARGS: 'fake.cjs',
        CONFIG_REWARDS_MODE: 'api',
        ...options
    }
    const child = spawn(
        process.execPath,
        ['--require', path.resolve('tests/notification-mock.cjs'), 'scripts/main/combined.js'],
        {
            cwd: root,
            env,
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe']
        }
    )
    children.push(child)
    let output = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => (output += chunk))
    for (let i = 0; i < 160; i++) {
        if (output.includes('__API_READY__') && output.includes('[ADMIN] http'))
            return { admin, api, file, email, root }
        if (child.exitCode !== null) break
        await new Promise(resolve => setTimeout(resolve, 100))
    }
    assert.fail('Fixture launch failed ' + output)
}
