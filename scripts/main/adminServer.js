import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

import projectFiles from '../lib/projectFiles.cjs'
import sessionDatabase from '../lib/sessionDatabase.cjs'
import { accountIndexesFromEnv, envBool, envStrFrom, normalizeGeoLocale, normalizeLanguageCode } from '../lib/env.js'
import { collectAllAccountsRewards, collectSingleAccountRewards, getAvatarFilePath } from '../lib/rewardsCollector.js'
import { ProcessManager } from '../../dist/control-api/processManager.js'
import { createEventStream } from '../../dist/control-api/eventStream.js'
import { resolveRunCommand, resolveSessionCommand } from '../../dist/control-api/runCommand.js'
import { resolveAccountSelection } from '../../dist/control-api/accounts.js'

const { getProjectRoot, loadEnvFile, writeJsonAtomic } = projectFiles
const { getSessionDbPath, openSessionDb, closeSessionDb } = sessionDatabase

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = getProjectRoot(__dirname)

loadEnvFile(projectRoot)

const cliPortIdx = process.argv.indexOf('--port')
const cliPort = cliPortIdx >= 0 ? Number(process.argv[cliPortIdx + 1]) : undefined
const HOST = envStrFrom(process.env, 'ADMIN_HOST') ?? '127.0.0.1'
const PORT =
    Number.isSafeInteger(cliPort) && cliPort > 0 && cliPort <= 65535
        ? cliPort
        : Number(envStrFrom(process.env, 'ADMIN_PORT') ?? 3020)

const adminDir = path.join(projectRoot, 'admin')
const storeFile = path.join(projectRoot, 'config', 'admin-store.json')
const historyFile = path.join(projectRoot, 'config', 'run-history.json')
const configFile = path.join(projectRoot, 'config.json')

const LOG_BUFFER_SIZE = 2000
const { command: runCmd, args: runArgs } = resolveRunCommand({ projectRoot })

const pm = new ProcessManager({
    command: runCmd,
    args: runArgs,
    sessionCommand: resolveSessionCommand({ projectRoot }),
    cwd: projectRoot,
    stopTimeoutMs: 15000,
    logBufferSize: LOG_BUFFER_SIZE,
    historySize: 20,
    name: 'microsoft-rewards-script',
    version: '5.0.0'
})

const handleRunEventStream = createEventStream(pm, LOG_BUFFER_SIZE)

// Auto-sync live points & vouchers from Microsoft Rewards whenever a bot run finishes
pm.on('exit', () => {
    void performRewardsSync().catch(() => {
        /* ignore post-run sync errors */
    })
})

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp'
}

function readJsonSafe(filePath, fallback) {
    try {
        if (!fs.existsSync(filePath)) return fallback
        return JSON.parse(fs.readFileSync(filePath, 'utf8'))
    } catch {
        return fallback
    }
}

function loadStore() {
    const raw = readJsonSafe(storeFile, null)
    if (!raw || typeof raw !== 'object') {
        const initial = {
            vouchers: [],
            accountNotes: {},
            accountSnapshots: {}
        }
        writeJsonAtomic(storeFile, initial, { backup: false })
        return initial
    }
    const rawVouchers = Array.isArray(raw.vouchers) ? raw.vouchers : []
    const cleanVouchers = rawVouchers.filter(v => !v?.isDemo)
    const store = {
        vouchers: cleanVouchers,
        accountNotes: raw.accountNotes && typeof raw.accountNotes === 'object' ? raw.accountNotes : {},
        accountSnapshots: raw.accountSnapshots && typeof raw.accountSnapshots === 'object' ? raw.accountSnapshots : {}
    }
    if (cleanVouchers.length !== rawVouchers.length || 'initializedDemo' in raw) {
        writeJsonAtomic(storeFile, store, { backup: false })
    }
    return store
}

function saveStore(store) {
    writeJsonAtomic(storeFile, store, { backup: false })
}

function sanitizeProxyUrl(value) {
    try {
        const url = new URL(value)
        url.username = ''
        url.password = ''
        return url.toString().replace(/\/$/, '')
    } catch {
        return String(value).replace(/^(?:[^/@\s]+@|([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@)/i, '$1')
    }
}

function loadSafeEnvAccounts() {
    const freshEnv = { ...process.env }
    const envFile = path.join(projectRoot, '.env')
    if (fs.existsSync(envFile)) {
        for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
            const text = line.trim()
            if (!text || text.startsWith('#')) continue
            const sep = text.indexOf('=')
            if (sep < 1) continue
            const key = text.slice(0, sep).trim()
            let val = text.slice(sep + 1).trim()
            if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                val = val.slice(1, -1)
            }
            freshEnv[key] = val
        }
    }

    return accountIndexesFromEnv(freshEnv).map(index => {
        const email = envStrFrom(freshEnv, `ACCOUNT_${index}_EMAIL`) ?? ''
        const proxyUrl = envStrFrom(freshEnv, `ACCOUNT_${index}_PROXY_URL`)
        return {
            index,
            email,
            geoLocale: normalizeGeoLocale(envStrFrom(freshEnv, `ACCOUNT_${index}_GEO_LOCALE`) ?? 'auto'),
            langCode: normalizeLanguageCode(envStrFrom(freshEnv, `ACCOUNT_${index}_LANG_CODE`) ?? 'en'),
            hasPassword: Boolean(envStrFrom(freshEnv, `ACCOUNT_${index}_PASSWORD`)),
            hasTotp: Boolean(envStrFrom(freshEnv, `ACCOUNT_${index}_TOTP_SECRET`)),
            hasRecoveryEmail: Boolean(envStrFrom(freshEnv, `ACCOUNT_${index}_RECOVERY_EMAIL`)),
            saveFingerprint: {
                desktop: envBool(`ACCOUNT_${index}_SAVE_FINGERPRINT_DESKTOP`, true, freshEnv),
                mobile: envBool(`ACCOUNT_${index}_SAVE_FINGERPRINT_MOBILE`, true, freshEnv)
            },
            proxy: proxyUrl
                ? {
                      url: sanitizeProxyUrl(proxyUrl),
                      port: Number(envStrFrom(freshEnv, `ACCOUNT_${index}_PROXY_PORT`) ?? 0) || null
                  }
                : null
        }
    })
}

function loadSessionInsights(sessionPath = 'sessions') {
    const { dbPath, exists } = getSessionDbPath(projectRoot, sessionPath)
    if (!exists) {
        return { databaseExists: false, byEmail: new Map(), regions: new Map() }
    }

    const db = openSessionDb(dbPath, { readonly: true })
    try {
        const byEmail = new Map()
        const regions = new Map()

        const sessionRows = db
            .prepare('SELECT email, platform, storage_state, fingerprint, updated_at FROM sessions')
            .all()

        for (const row of sessionRows) {
            const key = String(row.email).toLowerCase()
            if (!byEmail.has(key)) byEmail.set(key, {})
            let cookies = 0
            if (row.storage_state) {
                try {
                    const parsed = JSON.parse(row.storage_state)
                    cookies = Array.isArray(parsed?.cookies) ? parsed.cookies.length : 0
                } catch {
                    cookies = 0
                }
            }
            const ts = Number(row.updated_at)
            byEmail.get(key)[row.platform] = {
                platform: row.platform,
                hasStorageState: Boolean(row.storage_state),
                hasFingerprint: Boolean(row.fingerprint),
                cookieCount: cookies,
                updatedAt: Number.isFinite(ts) && ts > 0 ? new Date(ts).toISOString() : null
            }
        }

        try {
            const metaRows = db.prepare('SELECT email, resolved_region, updated_at FROM account_metadata').all()
            for (const row of metaRows) {
                const ts = Number(row.updated_at)
                regions.set(String(row.email).toLowerCase(), {
                    region: row.resolved_region ?? null,
                    updatedAt: Number.isFinite(ts) && ts > 0 ? new Date(ts).toISOString() : null
                })
            }
        } catch {
            /* account_metadata may not exist yet */
        }

        return { databaseExists: true, byEmail, regions }
    } finally {
        closeSessionDb(db)
    }
}

function loadHistoryByEmail() {
    const saved = readJsonSafe(historyFile, [])
    const map = new Map()
    if (!Array.isArray(saved)) return map

    for (const entry of saved) {
        const run = entry?.run ?? entry
        if (!run || run.operation === 'session-regeneration') continue
        const when = entry?.endedAt ?? entry?.startedAt ?? null
        for (const acc of run.accounts ?? []) {
            if (!acc?.email) continue
            const key = String(acc.email).toLowerCase()
            if (!map.has(key)) map.set(key, [])
            map.get(key).push({
                when,
                balance: acc.finalPoints ?? acc.currentBalance ?? acc.live?.balance ?? null,
                collected: acc.collectedPoints ?? acc.collected ?? acc.live?.gained ?? 0,
                level: acc.level ?? null,
                lifetimeEarn: acc.lifetimeEarn ?? null,
                success: Boolean(acc.success),
                streaks: acc.streaks ?? [],
                punchCards: acc.punchCards ?? []
            })
        }
    }
    return map
}

function mergeSnapshotsIntoStore(store, snapshots) {
    let addedOrders = 0
    for (const snap of snapshots) {
        if (!snap?.email) continue
        const key = snap.email.toLowerCase()
        const prevSnap = store.accountSnapshots[key] ?? {}
        store.accountSnapshots[key] = {
            ...prevSnap,
            ...snap,
            availablePoints: snap.availablePoints ?? prevSnap.availablePoints ?? null,
            lifetimePoints: snap.lifetimePoints ?? prevSnap.lifetimePoints ?? null,
            lifetimePointsRedeemed: snap.lifetimePointsRedeemed ?? prevSnap.lifetimePointsRedeemed ?? null,
            level: snap.level ?? prevSnap.level ?? null,
            streakDays: snap.streakDays ?? prevSnap.streakDays ?? null,
            counters: snap.counters ?? prevSnap.counters ?? null,
            goal: snap.ok ? (snap.goal ?? null) : (prevSnap.goal ?? null),
            profile: snap.ok ? (snap.profile ?? prevSnap.profile ?? null) : (prevSnap.profile ?? null)
        }

        if (Array.isArray(snap.orders)) {
            for (const order of snap.orders) {
                const existingIdx = store.vouchers.findIndex(
                    v => (order.orderId && v.orderId === order.orderId) || v.id === order.id
                )
                if (existingIdx < 0) {
                    store.vouchers.push(order)
                    addedOrders++
                } else {
                    const prev = store.vouchers[existingIdx]
                    const prevIsPlaceholder =
                        !prev.code ||
                        prev.code.startsWith('ORDER-') ||
                        prev.code.startsWith('ORD-') ||
                        prev.code === 'DA-QUY-DOI' ||
                        (prev.referenceOrderID && prev.code === prev.referenceOrderID)
                    store.vouchers[existingIdx] = {
                        ...prev,
                        ...order,
                        status: prev.status ?? order.status,
                        code: order.redeemUrl || order.credentials?.length || prevIsPlaceholder ? order.code : prev.code,
                        redeemUrl: order.redeemUrl ?? prev.redeemUrl ?? null,
                        pin: order.pin ?? prev.pin ?? null,
                        credentials: order.credentials?.length ? order.credentials : (prev.credentials ?? []),
                        imageUrl: order.imageUrl ?? prev.imageUrl ?? null,
                        provider: order.provider ?? prev.provider ?? null,
                        sku: order.sku ?? prev.sku ?? null,
                        orderStatus: order.orderStatus ?? prev.orderStatus ?? null,
                        expiresAt: order.expiresAt ?? prev.expiresAt ?? null,
                        notes: order.notes || prev.notes
                    }
                }
            }
        }
    }
    return addedOrders
}

async function performRewardsSync(targetEmail = null) {
    const rawConfig = readJsonSafe(configFile, {})
    const sessionPath = typeof rawConfig.sessionPath === 'string' ? rawConfig.sessionPath : 'sessions'
    const envAccounts = loadSafeEnvAccounts()
    const emails = targetEmail
        ? envAccounts.filter(a => a.email.toLowerCase() === targetEmail.toLowerCase()).map(a => a.email)
        : envAccounts.map(a => a.email)

    const snapshots =
        emails.length === 1
            ? [await collectSingleAccountRewards(projectRoot, sessionPath, emails[0])]
            : await collectAllAccountsRewards(projectRoot, sessionPath, emails)

    const store = loadStore()
    const addedOrders = mergeSnapshotsIntoStore(store, snapshots)
    saveStore(store)
    return { snapshots, addedOrders, dashboard: buildDashboardPayload() }
}

function buildDashboardPayload() {
    const rawConfig = readJsonSafe(configFile, {})
    const sessionPath = typeof rawConfig.sessionPath === 'string' ? rawConfig.sessionPath : 'sessions'
    const envAccounts = loadSafeEnvAccounts()
    const store = loadStore()
    const sessionData = loadSessionInsights(sessionPath)
    const historyMap = loadHistoryByEmail()
    const liveStatus = pm.getStatus()

    const vouchers = [...store.vouchers].sort(
        (a, b) => new Date(b.redeemedAt || 0).getTime() - new Date(a.redeemedAt || 0).getTime()
    )

    let healthySessions = 0
    let totalPointsBalance = 0
    let totalLifetimePoints = 0

    const accounts = envAccounts.map(acc => {
        const key = acc.email.toLowerCase()
        const sess = sessionData.byEmail.get(key) ?? {}
        const regionInfo = sessionData.regions.get(key) ?? null
        const runs = historyMap.get(key) ?? []
        const latestRun = runs[0] ?? null
        const note = store.accountNotes[key] ?? {}
        const snap = store.accountSnapshots[key] ?? null
        const liveAcc = liveStatus.run?.accounts?.find(a => a.email?.toLowerCase() === key) ?? null

        const desktopOk = Boolean(sess.desktop?.hasStorageState)
        const mobileOk = Boolean(sess.mobile?.hasStorageState)
        if (desktopOk) healthySessions++
        if (mobileOk) healthySessions++

        const historyBalance =
            runs.find(r => typeof r.balance === 'number' && Number.isFinite(r.balance))?.balance ?? null
        const liveObservedBalance =
            typeof liveAcc?.live?.balance === 'number'
                ? liveAcc.live.balance
                : typeof snap?.availablePoints === 'number'
                  ? snap.availablePoints
                  : historyBalance
        const effectiveBalance =
            typeof note.manualBalance === 'number' && Number.isFinite(note.manualBalance)
                ? note.manualBalance
                : (liveObservedBalance ?? 0)
        totalPointsBalance += effectiveBalance

        const accountVouchers = vouchers.filter(v => String(v.accountEmail).toLowerCase() === key)
        const voucherPoints = accountVouchers.reduce((sum, v) => sum + (Number(v.pointsSpent) || 0), 0)
        const voucherValueVnd = accountVouchers.reduce((sum, v) => sum + (Number(v.amountVnd) || 0), 0)
        const availableCount = accountVouchers.filter(v => v.status === 'available').length

        const lifetimeEarn =
            snap?.lifetimePoints ?? latestRun?.lifetimeEarn ?? effectiveBalance + voucherPoints
        totalLifetimePoints += lifetimeEarn

        const avatarFile = getAvatarFilePath(projectRoot, acc.email)
        const hasAvatar = Boolean(avatarFile && snap?.profile?.hasAvatar !== false)

        return {
            ...acc,
            alias: note.alias || snap?.profile?.displayName || `Account #${acc.index}`,
            displayName: snap?.profile?.displayName ?? null,
            initials: snap?.profile?.initials || acc.email.slice(0, 2).toUpperCase(),
            avatarUrl: hasAvatar
                ? `/api/accounts/${encodeURIComponent(acc.email)}/avatar?v=${snap?.profile?.avatarUpdatedAt || 1}`
                : null,
            notes: note.notes || '',
            targetPoints: Number(note.targetPoints) > 0 ? Number(note.targetPoints) : (snap?.goal?.points ?? 5260),
            goalTitle: snap?.goal?.title ?? null,
            goalSku: snap?.goal?.sku ?? null,
            resolvedRegion:
                snap?.country ?? regionInfo?.region ?? (acc.geoLocale !== 'auto' ? acc.geoLocale : null),
            regionUpdatedAt: snap?.syncedAt ?? regionInfo?.updatedAt ?? null,
            sessions: {
                desktop: sess.desktop ?? null,
                mobile: sess.mobile ?? null,
                bothReady: desktopOk && mobileOk
            },
            points: {
                balance: effectiveBalance,
                observedBalance: liveObservedBalance,
                manualBalance: typeof note.manualBalance === 'number' ? note.manualBalance : null,
                totalCollected: runs.reduce((s, r) => s + (Number(r.collected) || 0), 0),
                lastCollected: latestRun?.collected ?? null,
                lifetimeEarn,
                lifetimeRedeemed: snap?.lifetimePointsRedeemed ?? voucherPoints,
                level: snap?.level ?? latestRun?.level ?? null,
                streakDays: snap?.streakDays ?? null,
                streakProtection: snap?.streakProtection ?? null,
                counters: snap?.counters ?? null,
                syncedAt: snap?.syncedAt ?? null,
                syncSource: snap?.source ?? null,
                syncError: snap?.error ?? null
            },
            runsCount: runs.length,
            lastRunAt: latestRun?.when ?? null,
            lastSuccess: latestRun ? latestRun.success : null,
            vouchersSummary: {
                total: accountVouchers.length,
                available: availableCount,
                pointsSpent: voucherPoints,
                valueVnd: voucherValueVnd
            }
        }
    })

    const totalVouchers = vouchers.length
    const availableVouchers = vouchers.filter(v => v.status === 'available').length
    const usedVouchers = vouchers.filter(v => v.status === 'used').length
    const pendingVouchers = vouchers.filter(v => v.status === 'pending').length
    const totalPointsRedeemed = vouchers.reduce((sum, v) => sum + (Number(v.pointsSpent) || 0), 0)
    const totalValueVnd = vouchers.reduce((sum, v) => sum + (Number(v.amountVnd) || 0), 0)

    const workersObj = rawConfig.workers && typeof rawConfig.workers === 'object' ? rawConfig.workers : {}
    const enabledWorkers = Object.entries(workersObj)
        .filter(([, enabled]) => enabled === true)
        .map(([name]) => name)

    return {
        serverTime: new Date().toISOString(),
        runner: liveStatus,
        summary: {
            totalAccounts: accounts.length,
            totalExpectedSessions: accounts.length * 2,
            healthySessions,
            totalPointsBalance,
            totalLifetimePoints,
            totalVouchers,
            availableVouchers,
            usedVouchers,
            pendingVouchers,
            totalPointsRedeemed,
            totalValueVnd
        },
        botConfig: {
            rewardsMode: rawConfig.rewardsMode ?? 'browser',
            headless: Boolean(rawConfig.headless),
            clusters: Number(rawConfig.clusters ?? 1),
            ensureStreakProtection: Boolean(rawConfig.ensureStreakProtection),
            enabledWorkers
        },
        accounts,
        vouchers
    }
}

function sendJson(res, status, payload) {
    const body = JSON.stringify(payload)
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
    })
    res.end(body)
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = []
        let size = 0
        req.on('data', chunk => {
            size += chunk.length
            if (size > 256 * 1024) {
                reject(new Error('Payload too large'))
                req.destroy()
                return
            }
            chunks.push(chunk)
        })
        req.on('end', () => {
            try {
                const text = Buffer.concat(chunks).toString('utf8').trim()
                resolve(text ? JSON.parse(text) : {})
            } catch {
                reject(new Error('Invalid JSON body'))
            }
        })
        req.on('error', reject)
    })
}

const VALID_STATUSES = new Set(['available', 'used', 'pending'])
const VALID_THEMES = new Set(['rose', 'emerald', 'violet', 'blue', 'amber'])

function sanitizeVoucherInput(body, existing = null) {
    const brand = String(body.brand ?? existing?.brand ?? 'Voucher').trim().slice(0, 40) || 'Voucher'
    const title = String(body.title ?? existing?.title ?? brand).trim().slice(0, 120) || brand
    const accountEmail = String(body.accountEmail ?? existing?.accountEmail ?? '').trim().slice(0, 160)
    if (!accountEmail) throw new Error('Vui lòng chọn tài khoản quy đổi.')

    const amountVnd = Math.max(0, Math.round(Number(body.amountVnd ?? existing?.amountVnd ?? 0) || 0))
    const pointsSpent = Math.max(0, Math.round(Number(body.pointsSpent ?? existing?.pointsSpent ?? 0) || 0))
    const valueLabel =
        String(body.valueLabel ?? existing?.valueLabel ?? '').trim().slice(0, 40) ||
        (amountVnd > 0 ? `${amountVnd.toLocaleString('vi-VN')}₫` : `${pointsSpent.toLocaleString('vi-VN')} pts`)
    const code = String(body.code ?? existing?.code ?? 'CHUA-NHAP-MA').trim().slice(0, 80) || 'CHUA-NHAP-MA'
    const rawStatus = String(body.status ?? existing?.status ?? 'available').toLowerCase()
    const status = VALID_STATUSES.has(rawStatus) ? rawStatus : 'available'
    const rawTheme = String(body.colorTheme ?? existing?.colorTheme ?? 'rose').toLowerCase()
    const colorTheme = VALID_THEMES.has(rawTheme) ? rawTheme : 'rose'

    const redeemedAt = body.redeemedAt
        ? new Date(body.redeemedAt).toISOString()
        : (existing?.redeemedAt ?? new Date().toISOString())
    const expiresAt =
        body.expiresAt === '' || body.expiresAt === null
            ? null
            : body.expiresAt
              ? new Date(body.expiresAt).toISOString()
              : (existing?.expiresAt ?? null)
    const notes = String(body.notes ?? existing?.notes ?? '').trim().slice(0, 240)

    return {
        id: existing?.id ?? randomUUID(),
        orderId: existing?.orderId ?? null,
        referenceOrderID: existing?.referenceOrderID ?? null,
        accountEmail,
        brand,
        title,
        valueLabel,
        amountVnd,
        pointsSpent,
        code,
        status,
        redeemedAt,
        expiresAt,
        notes,
        colorTheme,
        syncedFromMicrosoft: Boolean(existing?.syncedFromMicrosoft)
    }
}

async function handleApi(req, res, url, pathname) {
    const method = req.method ?? 'GET'

    if (method === 'GET' && pathname === '/api/run/events') {
        return handleRunEventStream(req, res, url)
    }

    if (method === 'GET' && pathname === '/api/run/status') {
        return sendJson(res, 200, {
            status: pm.getStatus(),
            points: pm.getPoints(),
            history: pm.getHistory().slice(0, 10)
        })
    }

    if (method === 'GET' && pathname === '/api/run/logs') {
        const limit = Math.min(2000, Math.max(1, Number(url.searchParams.get('limit') ?? 200) || 200))
        return sendJson(res, 200, pm.getLogs({ limit }))
    }

    if (method === 'POST' && (pathname === '/api/run/start' || pathname === '/api/run/restart')) {
        const restarting = pathname === '/api/run/restart'
        const body = await readJsonBody(req)
        const envOverrides = {}
        if (body.rewardsMode === 'browser' || body.rewardsMode === 'api') {
            envOverrides.CONFIG_REWARDS_MODE = body.rewardsMode
        }
        if (typeof body.headless === 'boolean') {
            envOverrides.CONFIG_HEADLESS = String(body.headless)
        }

        const selectionBody = {}
        if (body.accountIndex !== undefined && body.accountIndex !== null && body.accountIndex !== 'all') {
            selectionBody.accountIndex = Number(body.accountIndex)
        }

        const overrides = {
            ...(restarting ? { force: Boolean(body.force) } : {}),
            ...(Object.keys(envOverrides).length ? { env: envOverrides } : {})
        }

        try {
            const effectiveEnv = pm.validateOverrides(overrides)
            const selection = resolveAccountSelection(selectionBody, effectiveEnv)
            overrides.env = { ...(overrides.env || {}), ...selection.env }
            const info = restarting ? await pm.restart(overrides) : pm.start(overrides)
            return sendJson(res, 202, {
                ok: true,
                [restarting ? 'restarted' : 'started']: true,
                selectedAccount: selection.selectedAccount,
                status: pm.getStatus(),
                ...info
            })
        } catch (err) {
            const status = err?.code === 'ALREADY_RUNNING' ? 409 : 400
            return sendJson(res, status, { error: err instanceof Error ? err.message : 'Không thể khởi chạy bot' })
        }
    }

    if (method === 'POST' && pathname === '/api/run/stop') {
        const body = await readJsonBody(req)
        const force = Boolean(body.force)
        try {
            const stopping = pm.stop({ force })
            stopping.catch(() => {
                /* ignore async stop rejection */
            })
            return sendJson(res, 202, { ok: true, stopping: true, force, status: pm.getStatus() })
        } catch (err) {
            return sendJson(res, 409, { error: err instanceof Error ? err.message : 'Hiện không có tiến trình nào đang chạy' })
        }
    }

    if (method === 'POST' && pathname === '/api/run/regenerate-sessions') {
        const body = await readJsonBody(req)
        const selectionBody = {}
        if (body.accountIndex !== undefined && body.accountIndex !== null && body.accountIndex !== 'all') {
            selectionBody.accountIndex = Number(body.accountIndex)
        }
        const platform = ['desktop', 'mobile', 'both'].includes(body.platform) ? body.platform : 'both'
        const fresh = body.fresh !== false
        try {
            const effectiveEnv = pm.validateOverrides({})
            const selection = resolveAccountSelection(selectionBody, effectiveEnv)
            const info = pm.startSessions({
                platform,
                fresh,
                accounts: selection.accounts,
                env: selection.env
            })
            return sendJson(res, 202, {
                ok: true,
                regenerating: true,
                platform,
                fresh,
                selectedAccount: selection.selectedAccount,
                status: pm.getStatus(),
                ...info
            })
        } catch (err) {
            const status = err?.code === 'ALREADY_RUNNING' ? 409 : 400
            return sendJson(res, status, { error: err instanceof Error ? err.message : 'Không thể chạy làm mới phiên' })
        }
    }

    if (method === 'GET' && pathname === '/api/dashboard') {
        return sendJson(res, 200, buildDashboardPayload())
    }

    if (method === 'POST' && pathname === '/api/sync-rewards') {
        const body = await readJsonBody(req)
        const targetEmail = typeof body.email === 'string' && body.email.trim() ? body.email.trim() : null
        const result = await performRewardsSync(targetEmail)
        return sendJson(res, 200, {
            ok: true,
            addedOrders: result.addedOrders,
            snapshots: result.snapshots,
            dashboard: result.dashboard
        })
    }

    if (method === 'POST' && pathname === '/api/vouchers') {
        const body = await readJsonBody(req)
        const store = loadStore()
        const created = sanitizeVoucherInput(body)
        store.vouchers.unshift(created)
        saveStore(store)
        return sendJson(res, 201, { ok: true, voucher: created, dashboard: buildDashboardPayload() })
    }

    const voucherMatch = /^\/api\/vouchers\/([^/]+)$/.exec(pathname)
    if (voucherMatch) {
        const id = decodeURIComponent(voucherMatch[1])
        const store = loadStore()
        const idx = store.vouchers.findIndex(v => v.id === id)
        if (idx < 0) return sendJson(res, 404, { error: 'Không tìm thấy voucher.' })

        if (method === 'DELETE') {
            store.vouchers.splice(idx, 1)
            saveStore(store)
            return sendJson(res, 200, { ok: true, dashboard: buildDashboardPayload() })
        }

        if (method === 'PATCH') {
            const body = await readJsonBody(req)
            const updated = sanitizeVoucherInput(body, store.vouchers[idx])
            store.vouchers[idx] = updated
            saveStore(store)
            return sendJson(res, 200, { ok: true, voucher: updated, dashboard: buildDashboardPayload() })
        }
    }

    const avatarMatch = /^\/api\/accounts\/([^/]+)\/avatar$/.exec(pathname)
    if (avatarMatch && method === 'GET') {
        const email = decodeURIComponent(avatarMatch[1])
        const avatarFile = getAvatarFilePath(projectRoot, email)
        if (!avatarFile || !fs.existsSync(avatarFile)) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' })
            res.end('Avatar not found')
            return
        }
        const ext = path.extname(avatarFile).toLowerCase()
        const contentType = MIME_TYPES[ext] ?? 'image/jpeg'
        res.writeHead(200, {
            'Content-Type': contentType,
            'Cache-Control': 'public, max-age=3600'
        })
        res.end(fs.readFileSync(avatarFile))
        return
    }

    const accountMatch = /^\/api\/accounts\/([^/]+)$/.exec(pathname)
    if (accountMatch && method === 'PATCH') {
        const email = decodeURIComponent(accountMatch[1]).toLowerCase()
        const body = await readJsonBody(req)
        const store = loadStore()
        const prev = store.accountNotes[email] ?? {}

        const manualBalance =
            body.manualBalance === null || body.manualBalance === ''
                ? null
                : body.manualBalance !== undefined
                  ? Math.max(0, Math.round(Number(body.manualBalance) || 0))
                  : (prev.manualBalance ?? null)

        store.accountNotes[email] = {
            alias:
                body.alias !== undefined
                    ? String(body.alias).trim().slice(0, 50)
                    : (prev.alias ?? ''),
            manualBalance,
            targetPoints:
                body.targetPoints !== undefined
                    ? Math.max(100, Math.round(Number(body.targetPoints) || 5260))
                    : (prev.targetPoints ?? 5260),
            notes:
                body.notes !== undefined
                    ? String(body.notes).trim().slice(0, 200)
                    : (prev.notes ?? ''),
            updatedAt: new Date().toISOString()
        }
        saveStore(store)
        return sendJson(res, 200, { ok: true, dashboard: buildDashboardPayload() })
    }

    return sendJson(res, 404, { error: 'API endpoint not found.' })
}

function serveStatic(res, pathname) {
    const cleanPath = pathname === '/' ? '/index.html' : pathname
    const resolved = path.resolve(adminDir, `.${cleanPath}`)
    if (!resolved.startsWith(adminDir + path.sep) && resolved !== path.join(adminDir, 'index.html')) {
        return sendJson(res, 403, { error: 'Forbidden' })
    }
    if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
        const fallbackIndex = path.join(adminDir, 'index.html')
        if (fs.existsSync(fallbackIndex)) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
            res.end(fs.readFileSync(fallbackIndex))
            return
        }
        return sendJson(res, 404, { error: 'Not found' })
    }
    const ext = path.extname(resolved).toLowerCase()
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream'
    res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-cache' })
    res.end(fs.readFileSync(resolved))
}

const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
    const pathname = url.pathname.replace(/\/+$/, '') || '/'

    if (pathname.startsWith('/api/')) {
        void handleApi(req, res, url, pathname).catch(err => {
            sendJson(res, 400, { error: err instanceof Error ? err.message : 'Bad request' })
        })
        return
    }
    serveStatic(res, pathname)
})

server.listen(PORT, HOST, () => {
    console.log(`[ADMIN PANEL] Microsoft Rewards Admin Panel running at http://${HOST}:${PORT}`)
    void performRewardsSync()
        .then(res => {
            console.log(
                `[ADMIN PANEL] Auto-synced ${res.snapshots.length} Microsoft Rewards account(s) | ${res.dashboard.vouchers.length} real voucher(s)`
            )
        })
        .catch(() => {
            /* ignore startup sync errors */
        })
})
