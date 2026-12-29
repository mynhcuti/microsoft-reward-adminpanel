import { dashboardRoutes } from '../lib/dashboard.js'
import { createAdminAccess } from '../lib/adminAccess.js'
import { createSyncQueue } from '../lib/adminSync.js'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {
    createStore,
    createVoucher,
    findVoucher,
    patchVoucher,
    publicVoucher,
    mergeSnapshotsIntoStore,
    problem
} from '../lib/adminStore.js'
import { readJsonObject as readJsonBody } from '../../dist/control-api/http.js'
import { resolveConfigOverrides } from '../../dist/config/ConfigEnvOverrides.js'
import { fileURLToPath } from 'node:url'

import projectFiles from '../lib/projectFiles.cjs'
import sessionDatabase from '../lib/sessionDatabase.cjs'
import { accountIndexesFromEnv, envBool, envStrFrom, normalizeGeoLocale, normalizeLanguageCode } from '../lib/env.js'
import { collectSingleAccountRewards, getAvatarFilePath } from '../lib/rewardsCollector.js'
import { ProcessManager } from '../../dist/control-api/processManager.js'
import { createEventStream } from '../../dist/control-api/eventStream.js'
import { resolveRunCommand, resolveSessionCommand } from '../../dist/control-api/runCommand.js'
import { resolveAccountSelection } from '../../dist/control-api/accounts.js'

const { getProjectRoot, loadEnvFile, resolveProjectFile } = projectFiles
const { getSessionDbPath, openSessionDb, closeSessionDb } = sessionDatabase

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = getProjectRoot(__dirname)

export function startAdmin(sharedManager = null) {
    loadEnvFile(projectRoot)
    const cliPortIdx = sharedManager ? -1 : process.argv.indexOf('--port')
    const cliPort = cliPortIdx >= 0 ? Number(process.argv[cliPortIdx + 1]) : undefined
    const HOST = envStrFrom(process.env, 'ADMIN_HOST') ?? '127.0.0.1'
    const PORT =
        Number.isSafeInteger(cliPort) && cliPort > 0 && cliPort <= 65535
            ? cliPort
            : Number(envStrFrom(process.env, 'ADMIN_PORT') ?? 3020)

    const classic = envBool('ADMIN_CLASSIC', false)
    const adminDir = classic ? path.join(projectRoot, 'admin') : path.join(projectRoot, 'dist', 'admin')
    if (!fs.existsSync(path.join(adminDir, 'index.html')))
        throw new Error('Run npm run build:ui before starting Admin.')
    const storeFile = path.join(projectRoot, 'config', 'admin-store.json')
    const historyFile = path.join(projectRoot, 'config', 'run-history.json')
    function effectiveConfig() {
        const file = resolveProjectFile('config.json', projectRoot)
        try {
            return resolveConfigOverrides(file ? JSON.parse(fs.readFileSync(file, 'utf8')) : {})
        } catch {
            throw problem(503, 'Cấu hình không hợp lệ. Kiểm tra config.json và các biến môi trường.')
        }
    }

    const LOG_BUFFER_SIZE = 2000
    const { command: runCmd, args: runArgs } = resolveRunCommand({ projectRoot })

    if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('Invalid ADMIN_PORT')
    const readOnly = envBool('ADMIN_READ_ONLY', false)
    const authorize = createAdminAccess({
        root: projectRoot,
        host: HOST,
        port: PORT,
        token: envStrFrom(process.env, 'ADMIN_TOKEN'),
        origin: envStrFrom(process.env, 'ADMIN_ORIGIN'),
        readOnly
    })
    const pm =
        sharedManager ??
        new ProcessManager({
            command: runCmd,
            args: runArgs,
            sessionCommand: resolveSessionCommand({ projectRoot }),
            cwd: projectRoot,
            stopTimeoutMs: 15000,
            logBufferSize: LOG_BUFFER_SIZE,
            historySize: 20,
            name: 'microsoft-rewards-script',
            version: JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8')).version
        })

    const handleRunEventStream = createEventStream(pm, LOG_BUFFER_SIZE)

    function autoSync() {
        if (!readOnly && !pm.getStatus().shuttingDown)
            void performRewardsSync().catch(() => console.warn('[ADMIN] Đồng bộ thất bại. Kiểm tra kho và cấu hình.'))
    }
    pm.on('exit', autoSync)

    const MIME_TYPES = {
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.woff2': 'font/woff2',
        '.webmanifest': 'application/manifest+json',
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

    const storage = createStore(storeFile)
    const extras = dashboardRoutes({
        root: projectRoot,
        pm,
        storage,
        effectiveConfig,
        readOnly,
        accounts: loadSafeEnvAccounts
    })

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
        const freshEnv = process.env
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

    const sync = createSyncQueue({
        collect: email => collectSingleAccountRewards(projectRoot, effectiveConfig().sessionPath ?? 'sessions', email),
        commit: snapshot => storage.update(store => mergeSnapshotsIntoStore(store, [snapshot])),
        notify: result => pm.emit('sync', result)
    })
    async function performRewardsSync(targetEmail = null) {
        storage.load()
        effectiveConfig()
        const emails = loadSafeEnvAccounts()
            .map(a => a.email)
            .filter(email => !targetEmail || email.toLowerCase() === targetEmail.toLowerCase())
        if (targetEmail && !emails.length) throw problem(404, 'Không tìm thấy tài khoản.')
        return sync(emails)
    }

    function buildDashboardPayload() {
        const rawConfig = effectiveConfig()
        const sessionPath = typeof rawConfig.sessionPath === 'string' ? rawConfig.sessionPath : 'sessions'
        const envAccounts = loadSafeEnvAccounts()
        const store = storage.load()
        const sessionData = loadSessionInsights(sessionPath)
        const historyMap = loadHistoryByEmail()
        const liveStatus = pm.getStatus()

        const vouchers = store.vouchers
            .filter(v => !v.isDemo)
            .sort((a, b) => new Date(b.redeemedAt || 0).getTime() - new Date(a.redeemedAt || 0).getTime())

        let healthySessions = 0
        let totalPointsBalance = 0
        let totalLifetimePoints = 0

        const vouchersByEmail = new Map()
        for (const voucher of vouchers) {
            const key = voucher.accountEmail.toLowerCase()
            if (!vouchersByEmail.has(key)) vouchersByEmail.set(key, [])
            vouchersByEmail.get(key).push(voucher)
        }
        const accounts = envAccounts.map(acc => {
            const key = acc.email.toLowerCase()
            const sess = sessionData.byEmail.get(key) ?? {}
            const regionInfo = sessionData.regions.get(key) ?? null
            const runs = historyMap.get(key) ?? []
            const latestRun = runs[0] ?? null
            const note = store.accountNotes[key] ?? {}
            const snap = store.accountSnapshots[key] ?? null
            const liveAcc =
                liveStatus.state === 'idle'
                    ? null
                    : (liveStatus.run?.accounts?.find(a => a.email?.toLowerCase() === key) ?? null)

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
                    : liveObservedBalance
            totalPointsBalance += effectiveBalance ?? 0

            const accountVouchers = vouchersByEmail.get(key) ?? []
            const voucherPoints = accountVouchers.reduce((sum, v) => sum + (Number(v.pointsSpent) || 0), 0)
            const voucherValueVnd = accountVouchers.reduce((sum, v) => sum + (Number(v.amountVnd) || 0), 0)
            const availableCount = accountVouchers.filter(v => v.status === 'available').length

            const lifetimeEarn =
                snap?.lifetimePoints ??
                latestRun?.lifetimeEarn ??
                (effectiveBalance == null ? null : effectiveBalance + voucherPoints)
            totalLifetimePoints += lifetimeEarn ?? 0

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
                    syncedAt: snap?.lastSuccessAt ?? (snap?.ok ? snap.syncedAt : null),
                    lastAttemptAt: snap?.lastAttemptAt ?? snap?.syncedAt ?? null,
                    stale: snap?.ok === false || !!snap?.partial,
                    estimated:
                        snap?.estimated === true || (snap?.lifetimePoints == null && latestRun?.lifetimeEarn == null),
                    balanceSource:
                        note.manualBalance != null
                            ? 'manual'
                            : liveAcc?.live?.balance != null
                              ? 'live'
                              : snap?.availablePoints != null
                                ? 'sync'
                                : historyBalance != null
                                  ? 'history'
                                  : 'unknown',
                    syncSource: snap?.source ?? null,
                    syncError: snap?.error ? 'Đồng bộ chưa thành công' : null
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
            readOnly,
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
            vouchers: vouchers.map(publicVoucher)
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

    async function handleApi(req, res, url, pathname) {
        const method = req.method ?? 'GET'
        if (pathname === '/api/insights' || pathname === '/api/manage' || pathname.startsWith('/api/manage/'))
            return extras.route(req, res, pathname)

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
            if (restarting && body.runId && pm.getStatus().runId !== body.runId)
                return sendJson(res, 409, { error: 'Run changed' })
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
                return sendJson(res, status, {
                    runId: err?.runId ?? pm.getStatus().runId,
                    error: 'Không thể khởi chạy bot'
                })
            }
        }

        if (method === 'POST' && pathname === '/api/run/stop') {
            const body = await readJsonBody(req)
            const force = Boolean(body.force)
            try {
                const stopping = pm.stop({ force, runId: body.runId })
                stopping.catch(() => {
                    /* ignore async stop rejection */
                })
                return sendJson(res, 202, { ok: true, stopping: true, force, status: pm.getStatus() })
            } catch (err) {
                return sendJson(res, 409, {
                    runId: err?.runId ?? pm.getStatus().runId,
                    error: 'Hiện không có tiến trình nào đang chạy'
                })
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
                return sendJson(res, status, {
                    runId: err?.runId ?? pm.getStatus().runId,
                    error: 'Không thể chạy làm mới phiên'
                })
            }
        }

        if (method === 'GET' && pathname === '/api/dashboard') {
            return sendJson(res, 200, buildDashboardPayload())
        }

        if (method === 'POST' && pathname === '/api/sync-rewards') {
            if (pm.getStatus().state !== 'idle')
                throw problem(409, 'Vui lòng đợi phiên chạy kết thúc trước khi đồng bộ.')
            const body = await readJsonBody(req)
            const targetEmail = typeof body.email === 'string' && body.email.trim() ? body.email.trim() : null
            const result = await performRewardsSync(targetEmail)
            return sendJson(res, 200, {
                ok: true,
                addedOrders: result.addedOrders,
                failed: result.failed,
                dashboard: buildDashboardPayload()
            })
        }

        if (method === 'POST' && pathname === '/api/vouchers') {
            const created = createVoucher(await readJsonBody(req))
            if (!loadSafeEnvAccounts().some(a => a.email === created.accountEmail))
                throw problem(400, 'Tài khoản không hợp lệ.')
            storage.update(store => {
                store.vouchers.unshift(created)
            })
            return sendJson(res, 201, { ok: true, voucher: publicVoucher(created), dashboard: buildDashboardPayload() })
        }
        const voucherMatch = /^\/api\/vouchers\/([^/]+)(\/reveal)?$/.exec(pathname)
        if (voucherMatch) {
            const id = decodeURIComponent(voucherMatch[1])
            if (voucherMatch[2] && method === 'POST') {
                const { code, redeemUrl, pin, credentials } = findVoucher(storage.load(), id)
                return sendJson(res, 200, { code, redeemUrl, pin, credentials })
            }
            if (!voucherMatch[2] && ['PATCH', 'DELETE'].includes(method)) {
                const revision = req.headers['if-match']
                if (!revision) throw problem(428, 'Thiếu phiên bản voucher. Vui lòng tải lại.')
                const body = method === 'PATCH' ? await readJsonBody(req) : null
                let removed
                const voucher = storage.update(store => {
                    const item = findVoucher(store, id, revision)
                    if (body) return patchVoucher(item, body)
                    removed = store.vouchers.splice(store.vouchers.indexOf(item), 1)[0]
                })
                return sendJson(res, 200, {
                    ok: true,
                    voucher,
                    undo: removed ? extras.removed(removed) : undefined,
                    dashboard: buildDashboardPayload()
                })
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
                'Cache-Control': 'private, no-store'
            })
            res.end(fs.readFileSync(avatarFile))
            return
        }

        const accountMatch = /^\/api\/accounts\/([^/]+)$/.exec(pathname)
        if (accountMatch && method === 'PATCH') {
            const email = decodeURIComponent(accountMatch[1]).toLowerCase()
            const body = await readJsonBody(req)
            if (!loadSafeEnvAccounts().some(a => a.email.toLowerCase() === email))
                throw problem(404, 'Không tìm thấy tài khoản.')
            storage.update(store => {
                const prev = store.accountNotes[email] ?? {}

                const manualBalance =
                    body.manualBalance === null || body.manualBalance === ''
                        ? null
                        : body.manualBalance !== undefined
                          ? Math.max(0, Math.round(Number(body.manualBalance) || 0))
                          : (prev.manualBalance ?? null)

                store.accountNotes[email] = {
                    alias: body.alias !== undefined ? String(body.alias).trim().slice(0, 50) : (prev.alias ?? ''),
                    manualBalance,
                    targetPoints:
                        body.targetPoints !== undefined
                            ? Math.max(100, Math.round(Number(body.targetPoints) || 5260))
                            : (prev.targetPoints ?? 5260),
                    notes: body.notes !== undefined ? String(body.notes).trim().slice(0, 200) : (prev.notes ?? ''),
                    updatedAt: new Date().toISOString()
                }
            })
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
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('X-Content-Type-Options', 'nosniff')
        res.setHeader('Referrer-Policy', 'no-referrer')
        res.setHeader(
            'Content-Security-Policy',
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
        )
        void dispatch(req, res).catch(error => {
            if (res.headersSent) return res.destroy()
            const status =
                error.status ??
                { BAD_JSON: 400, BAD_REQUEST: 400, BODY_TOO_LARGE: 413, BODY_TIMEOUT: 408 }[error.code] ??
                (error instanceof URIError ? 400 : 500)
            sendJson(res, status, {
                error:
                    error.publicMessage ??
                    (status === 409
                        ? 'Dữ liệu đang được cập nhật. Hãy tải lại.'
                        : status >= 500
                          ? 'Không thể xử lý yêu cầu. Kiểm tra kho dữ liệu và cấu hình.'
                          : 'Yêu cầu không hợp lệ.')
            })
        })
    })
    async function dispatch(req, res) {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const pathname = url.pathname.replace(/\/+$/, '') || '/'
        url.pathname = pathname
        if (!(await authorize(req, res, url))) return
        if (pathname.startsWith('/api/')) return handleApi(req, res, url, pathname)
        serveStatic(res, pathname)
    }
    server.requestTimeout = 60000
    server.headersTimeout = 30000
    server.listen(PORT, HOST, () => {
        console.log('[ADMIN] http://' + HOST + ':' + PORT)
        if (envBool('ADMIN_SYNC_ON_START', false)) autoSync()
    })
    server.once('close', () => {
        extras.dispose()
        pm.off('exit', autoSync)
    })
    if (!sharedManager) {
        let stopping = false
        const stop = async () => {
            if (stopping) return
            stopping = true
            pm.beginShutdown()
            server.close()
            server.closeAllConnections()
            if (pm.getStatus().state !== 'idle') await pm.stop({ force: false })
        }
        process.on('SIGINT', () => void stop())
        process.on('SIGTERM', () => void stop())
    }
    return server
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) startAdmin()
