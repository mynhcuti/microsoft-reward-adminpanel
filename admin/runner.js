import { state } from './state.js'
import { esc, formatNumber } from './format.js'
import { apiRequest } from './client.js'
export function createRunner({ toastController, loadDashboard }) {
    const logs = []
    let warnErrorOnly = false
    let autoScroll = true
    let currentRunId = null
    let activeStage = 'idle'
    let elapsedTimer = null
    let startedAtMs = null

    function formatElapsed(ms) {
        const totalSec = Math.max(0, Math.floor(ms / 1000))
        const m = String(Math.floor(totalSec / 60)).padStart(2, '0')
        const s = String(totalSec % 60).padStart(2, '0')
        return `${m}:${s}`
    }

    function updatePipelineSteps(stageMap, fillRatio) {
        const list = document.getElementById('u454StepList')
        const trackFill = document.getElementById('u454TrackFill')
        if (!list || !trackFill) return

        Array.from(list.querySelectorAll('.u454-s')).forEach(li => {
            const stepKey = li.dataset.step
            const info = stageMap[stepKey]
            if (info) {
                li.dataset.s = info.state
                const metaEl = li.querySelector('.u454-m')
                if (metaEl && info.meta) metaEl.textContent = info.meta
            }
        })
        trackFill.style.setProperty('--u454-p', Math.max(0, Math.min(1, fillRatio)).toFixed(3))
    }

    function extractAccountLivePoints(acc) {
        if (!acc) return { desktop: 0, mobile: 0, activities: 0, app: 0, nonSearch: 0 }
        const src = acc.live?.bySource ?? {}
        const sbp = acc.live?.searchByPlatform ?? null
        const summary = acc.searchSummary ?? null

        let desktop = Number(sbp?.desktop ?? src.desktopSearch ?? 0)
        let mobile = Number(sbp?.mobile ?? src.mobileSearch ?? 0)

        if (summary) {
            if (typeof summary.desktop === 'number') desktop = Math.max(desktop, summary.desktop)
            if (typeof summary.mobile === 'number') mobile = Math.max(mobile, summary.mobile)
        }

        if (desktop === 0 && mobile === 0) {
            const list = acc.completion?.completed ?? acc.activities ?? []
            for (const item of list) {
                if (item.activity === 'search' && typeof item.pointsGained === 'number' && item.pointsGained > 0) {
                    const plat = String(item.platform || '').toLowerCase()
                    if (plat === 'mobile') mobile += item.pointsGained
                    else desktop += item.pointsGained
                }
            }
        }

        const activities =
            Number(src['daily-set'] || src.dailySet || 0) +
            Number(src['more-promotions'] || src.morePromotions || 0) +
            Number(src['punchcard-child'] || src.punchcard || src.punchCards || 0) +
            Number(src.doClaimBonusPoints || src.claimBonus || src.claimBonusPoints || 0) +
            Number(src['url-reward'] || src.urlReward || 0) +
            Number(src['visual-search'] || src.visualSearch || 0) +
            Number(src['search-on-bing'] || src.searchOnBing || 0)

        const app =
            Number(src['read-to-earn'] || src.read || src.readToEarn || 0) +
            Number(src['daily-check-in'] || src.checkIn || src.dailyCheckIn || 0) +
            Number(src['app-reward'] || src.appReward || src.appPromotions || 0)

        let nonSearch = 0
        for (const [k, v] of Object.entries(src)) {
            if (
                k !== 'search' &&
                k !== 'desktopSearch' &&
                k !== 'mobileSearch' &&
                k !== 'bonus-search' &&
                k !== 'bonus'
            ) {
                nonSearch += Number(v || 0)
            }
        }
        nonSearch = Math.max(nonSearch, activities + app)

        return { desktop, mobile, activities, app, nonSearch }
    }

    function derivePipelineFromStatusAndLogs(statusObj) {
        const procState = statusObj?.state ?? 'idle'
        const run = statusObj?.run
        const curEmail = run?.live?.currentAccount ?? run?.accounts?.at(-1)?.email ?? null
        const curAcc = run?.accounts?.find(a => a.email === curEmail) ?? run?.accounts?.at(-1) ?? null

        if (procState === 'idle' && (!run?.runId || run?.status !== 'completed')) {
            return {
                fill: 0,

                steps: {
                    init: { state: 'wait', meta: 'Chờ' },
                    activities: { state: 'wait', meta: 'Chờ' },
                    app: { state: 'wait', meta: 'Chờ' },
                    search: { state: 'wait', meta: 'Chờ' },
                    finish: { state: 'wait', meta: 'Chờ' }
                }
            }
        }

        const pts = extractAccountLivePoints(curAcc)
        const deskPts = pts.desktop
        const mobPts = pts.mobile
        const actPts = pts.activities
        const appPts = pts.app

        if (procState === 'idle' && run?.finished) {
            return {
                fill: 1,

                steps: {
                    init: { state: 'done', meta: 'Hoàn tất' },
                    activities: { state: 'done', meta: actPts > 0 ? `+${actPts} pts` : 'Hoàn tất' },
                    app: { state: 'done', meta: appPts > 0 ? `+${appPts} pts` : 'Hoàn tất' },
                    search: { state: 'done', meta: `PC +${deskPts} · Mob +${mobPts}` },
                    finish: { state: 'done', meta: `Kết thúc (${run.status || 'done'})` }
                }
            }
        }

        const steps = {
            init: { state: 'run', meta: 'Đang mở phiên...' },
            activities: { state: 'wait', meta: 'Chờ' },
            app: { state: 'wait', meta: 'Chờ' },
            search: { state: 'wait', meta: 'Chờ' },
            finish: { state: 'wait', meta: 'Chờ' }
        }
        let fill = 0.1

        if (activeStage === 'activities' || actPts > 0) {
            steps.init = { state: 'done', meta: 'Đã xác thực' }
            steps.activities = { state: 'run', meta: actPts > 0 ? `+${actPts} pts` : 'Đang xử lý...' }
            fill = 0.3
        }
        if (activeStage === 'app' || appPts > 0) {
            steps.init = { state: 'done', meta: 'Đã xác thực' }
            steps.activities = { state: 'done', meta: actPts > 0 ? `+${actPts} pts` : 'Đã quét' }
            steps.app = { state: 'run', meta: appPts > 0 ? `+${appPts} pts` : 'Đang gọi API...' }
            fill = 0.55
        }
        if (activeStage === 'search' || deskPts > 0 || mobPts > 0) {
            steps.init = { state: 'done', meta: 'Đã xác thực' }
            steps.activities = { state: 'done', meta: actPts > 0 ? `+${actPts} pts` : 'Đã xong' }
            steps.app = { state: 'done', meta: appPts > 0 ? `+${appPts} pts` : 'Đã xong' }
            steps.search = {
                state: 'run',
                meta: `PC +${deskPts} · Mob +${mobPts}`
            }
            fill = 0.8
        }
        if (activeStage === 'finish') {
            steps.init = { state: 'done', meta: 'Đã xác thực' }
            steps.activities = { state: 'done', meta: `+${actPts} pts` }
            steps.app = { state: 'done', meta: `+${appPts} pts` }
            steps.search = { state: 'done', meta: `PC +${deskPts} · Mob +${mobPts}` }
            steps.finish = { state: 'run', meta: 'Đang đối soát...' }
            fill = 0.95
        }

        return { fill, steps }
    }

    function applyStatus(statusObj) {
        if (!statusObj) return
        if (statusObj.runId && statusObj.runId !== currentRunId) {
            currentRunId = statusObj.runId
            activeStage = 'init'
        }
        const procState = statusObj.state ?? 'idle'
        const isActive = procState === 'starting' || procState === 'running' || procState === 'stopping'
        const run = statusObj.run

        // Update nav badge & floating banner
        const navBadge = document.getElementById('navRunnerBadge')
        if (navBadge) {
            navBadge.textContent = procState.toUpperCase()
            navBadge.style.background = isActive ? 'color-mix(in srgb, var(--status-ok) 22%, transparent)' : ''
            navBadge.style.color = isActive ? 'var(--status-ok)' : ''
        }

        const banner = document.getElementById('globalRunnerBanner')
        if (banner) {
            banner.hidden = !isActive
            if (isActive) {
                const curAcc = run?.live?.currentAccount ?? 'Đang chuẩn bị tài khoản...'
                const gained = run?.live?.gained ?? run?.collected
                document.getElementById('bannerRunTitle').textContent =
                    statusObj.operation === 'session-regeneration'
                        ? 'Đang chạy làm mới phiên đăng nhập (Regenerate Sessions)...'
                        : `Bot đang chạy (${procState.toUpperCase()}) · Tài khoản: ${curAcc}`
                document.getElementById('bannerRunSub').textContent =
                    `PID: ${statusObj.pid ?? '—'} · Điểm phiên này: ${formatNumber(gained)} pts`
            }
        }

        // Start/Stop button visibility
        const btnStart = document.getElementById('btnStartBot')
        const btnStartLbl = document.getElementById('btnStartBotLabel')
        const btnRegen = document.getElementById('btnRegenSessions')
        const btnStop = document.getElementById('btnStopBot')
        const btnForce = document.getElementById('btnForceStopBot')

        if (btnStart) {
            btnStart.dataset.s = isActive ? 'busy' : 'idle'
            btnStart.disabled = isActive
            btnStartLbl.textContent = isActive ? `Đang chạy (${procState})...` : 'Bắt đầu chạy Script'
        }
        if (btnRegen) btnRegen.disabled = isActive
        if (btnStop) btnStop.hidden = !isActive
        if (btnForce) btnForce.hidden = !isActive

        // Elapsed timer
        if (isActive && statusObj.startedAt) {
            startedAtMs = new Date(statusObj.startedAt).getTime()
            if (!elapsedTimer) {
                elapsedTimer = setInterval(() => {
                    const badge = document.getElementById('u454TimerBadge')
                    if (badge && startedAtMs) badge.textContent = formatElapsed(Date.now() - startedAtMs)
                }, 1000)
            }
        } else if (!isActive && elapsedTimer) {
            clearInterval(elapsedTimer)
            elapsedTimer = null
        }

        // #083 Progress card
        const card083 = document.getElementById('runnerProgressCard')
        const pill083 = document.getElementById('u083StatePill')
        const fill083 = document.getElementById('u083FillBar')
        const pipeline = derivePipelineFromStatusAndLogs(statusObj)
        const completed = run?.accounts?.filter(a => a.endedAt && a.success === true).length ?? 0
        const total = run?.accountsTotal ?? state.dashboard?.accounts?.length ?? 0
        const progress = total ? Math.round((100 * completed) / total) : 0

        if (card083 && pill083 && fill083) {
            const isQueued = procState === 'starting' || Boolean(run?.pendingDelay)
            card083.classList.toggle('is-idle', procState === 'idle' && !run?.finished)
            card083.classList.toggle('is-queued', isQueued)
            card083.classList.toggle('is-done', procState === 'idle' && run?.status === 'completed')

            pill083.textContent = (isActive ? procState : (statusObj.lastExit?.status ?? procState)).toUpperCase()
            pill083.style.setProperty(
                '--c',
                isActive ? 'var(--ux-mint)' : run?.finished ? 'var(--ux-accent)' : 'var(--ux-ink-3)'
            )
            fill083.style.setProperty('--p', (progress / 100).toFixed(2))

            if (run?.pendingDelay) {
                document.getElementById('u083Title').textContent =
                    `Đang tạm nghỉ ${run.pendingDelay.seconds}s trước khi chuyển sang ${run.pendingDelay.nextEmail || 'tác vụ tiếp theo'}`
            } else if (isActive) {
                document.getElementById('u083Title').textContent =
                    `Đang thực thi: ${run?.live?.currentAccount || 'Khởi tạo trình duyệt & ngữ cảnh...'}`
            } else if (run?.finished) {
                document.getElementById('u083Title').textContent =
                    `Phiên chạy đã kết thúc (${(run.status || 'completed').toUpperCase()})`
            } else {
                document.getElementById('u083Title').textContent = 'Hệ thống đang ở trạng thái chờ (Idle)'
            }

            document.getElementById('u083Subtitle').textContent =
                `Tài khoản thành công: ${completed}/${total} · Run ID: ${run?.runId ?? '—'}`
            document.getElementById('u083MetaLeft').textContent = isActive
                ? 'Đang truyền phát sự kiện trực tiếp từ tiến trình con'
                : 'Sẵn sàng khởi chạy'
            document.getElementById('u083MetaRight').textContent = `${progress}%`
        }

        // #454 Steps
        document.getElementById('u454ActiveAccount').textContent =
            run?.live?.currentAccount || (run?.finished ? 'Đã kết thúc · ' + run.status : 'Chờ khởi chạy tài khoản...')
        updatePipelineSteps(pipeline.steps, pipeline.fill)

        // #098 Live Points
        const liveBal = run?.live?.currentBalance ?? state.dashboard?.summary?.totalPointsBalance ?? 0
        const liveGain = run?.live?.gained ?? run?.collected
        document.getElementById('liveCurrentBalance').textContent = formatNumber(liveBal)
        document.getElementById('livePointsGained').textContent =
            liveGain == null ? 'Chưa chốt điểm' : `+${formatNumber(liveGain)} pts phiên này`
        document.getElementById('livePidText').textContent = `PID: ${statusObj.pid ?? '—'}`

        let totalDesk = 0
        let totalMob = 0
        let totalAct = 0
        for (const acc of run?.accounts ?? []) {
            const pts = extractAccountLivePoints(acc)
            totalDesk += pts.desktop
            totalMob += pts.mobile
            totalAct += pts.nonSearch
        }
        document.getElementById('liveSrcDesktop').textContent = `+${formatNumber(totalDesk)} pts`
        document.getElementById('liveSrcMobile').textContent = `+${formatNumber(totalMob)} pts`
        document.getElementById('liveSrcActivities').textContent = `+${formatNumber(totalAct)} pts`

        if (statusObj.lastExit) {
            document.getElementById('liveLastExitText').textContent =
                `Kết quả gần nhất: ${(statusObj.lastExit.status || 'exit').toUpperCase()} (Code ${statusObj.lastExit.code ?? 0})`
        }
    }

    function detectStageFromLog(entry) {
        const data = entry.data
        if (data?.kind === 'activity') {
            const name = String(data.activity).toLowerCase()
            activeStage = name.includes('search')
                ? 'search'
                : /check-in|read-to-earn|app-reward/.test(name)
                  ? 'app'
                  : 'activities'
            return
        }
        if (data?.kind === 'run' || data?.kind === 'account') {
            activeStage = 'finish'
            return
        }
        if (data?.kind === 'session') {
            activeStage = 'init'
            return
        }

        const title = String(entry.title || '').toUpperCase()
        if (title.includes('LOGIN') || title.includes('SESSION') || title.includes('ACCOUNT-START')) {
            activeStage = 'init'
        } else if (
            title.includes('DAILY-SET') ||
            title.includes('PROMOTION') ||
            title.includes('PUNCHCARD') ||
            title.includes('URL-REWARD') ||
            title.includes('CLAIM')
        ) {
            activeStage = 'activities'
        } else if (title.includes('READ-TO-EARN') || title.includes('CHECK-IN') || title.includes('APP')) {
            activeStage = 'app'
        } else if (title.includes('SEARCH') || title.includes('VISUAL-SEARCH')) {
            activeStage = 'search'
        } else if (title.includes('STREAK') || title.includes('ACCOUNT-END') || title.includes('RUN-END')) {
            activeStage = 'finish'
        }
    }

    function renderTerminalLogs() {
        const box = document.getElementById('liveTerminalBox')
        const countEl = document.getElementById('u166LogCount')
        if (!box) return

        const filtered = warnErrorOnly ? logs.filter(l => l.level === 'warn' || l.level === 'error') : logs

        if (countEl) countEl.textContent = `${filtered.length} / ${logs.length} dòng log`

        if (!filtered.length) {
            box.innerHTML =
                '<div style="color:#64748B;padding:12px 0">Chưa có dòng log nào. Nhấn "Bắt đầu chạy Script" để xem luồng log thời gian thực...</div>'
            return
        }

        const visible = filtered.slice(-300)
        const wanted = new Set(visible.map(l => String(l.id)))
        // Retain existing rows across SSE bursts. A filter change can insert older rows.
        for (const el of Array.from(box.children)) if (!wanted.has(el.dataset.id)) el.remove()
        const last = Number(box.lastElementChild?.dataset.id ?? 0)
        const rows = visible
            .filter(l => l.id > last)
            .map(l => {
                const time = l.ts
                    ? l.ts.slice(11, 19)
                    : new Date(l.receivedAt || Date.now()).toLocaleTimeString('vi-VN')
                const lvl = (l.level || 'info').toLowerCase()
                const plat = l.platform || 'MAIN'
                const msg = l.title ? `[${l.title}] ${l.message || ''}` : l.message || l.raw || ''
                return `<div class="u166-row" data-id="${esc(l.id)}"><time>${esc(time)}</time><span class="u166-lvl ${esc(lvl)}">${esc(lvl.toUpperCase())}</span><span class="u166-plat">[${esc(plat)}]</span><span class="u166-msg">${esc(msg)}</span></div>`
            })
            .join('')
        if (rows) box.insertAdjacentHTML('beforeend', rows)

        if (autoScroll) {
            box.scrollTop = box.scrollHeight
        }
    }

    let frame = 0
    function scheduleRender() {
        if (!frame)
            frame = requestAnimationFrame(() => {
                frame = 0
                renderTerminalLogs()
            })
    }
    function connectEventStream() {
        const badge = document.getElementById('streamState')

        const es = new EventSource('/api/run/events?replay=150')

        let connected = false
        es.onopen = () => {
            badge.textContent = 'Đang kết nối trực tiếp'
            if (connected) void loadDashboard(false)
            connected = true
        }
        es.onerror = async () => {
            badge.textContent = 'Mất kết nối · Đang thử lại'
            try {
                await apiRequest('/api/run/status')
            } catch {
                if (document.getElementById('adminLogin').open) es.close()
            }
        }
        es.addEventListener('sync', () => void loadDashboard(false))
        es.addEventListener('reset', () => {
            logs.length = 0
            document.getElementById('liveTerminalBox').replaceChildren()
            activeStage = 'idle'
            scheduleRender()
            void loadDashboard(false)
        })
        es.addEventListener('hello', e => {
            try {
                const status = JSON.parse(e.data)
                applyStatus(status)
            } catch {
                /* ignore */
            }
        })

        es.addEventListener('status', e => {
            try {
                const status = JSON.parse(e.data)
                applyStatus(status)
            } catch {
                /* ignore */
            }
        })

        es.addEventListener('log', e => {
            try {
                const entry = JSON.parse(e.data)
                if (!logs.some(x => x.id === entry.id)) {
                    logs.push(entry)
                    if (logs.length > 600) logs.shift()
                }
                detectStageFromLog(entry)
                scheduleRender()
            } catch {
                /* ignore */
            }
        })

        es.addEventListener('exit', e => {
            try {
                const exitInfo = JSON.parse(e.data)
                activeStage = 'idle'
                toastController.push(
                    exitInfo.status === 'completed' ? 'ok' : 'info',
                    `Phiên chạy kết thúc (${(exitInfo.status || 'done').toUpperCase()})`,
                    'Dữ liệu sẽ cập nhật khi đồng bộ hoàn tất.'
                )
                void loadDashboard(false)
            } catch {
                /* ignore */
            }
        })
    }

    async function startRun(explicitAccountIndex = null) {
        const accSelect = document.getElementById('runAccountSelect')
        const modeSelect = document.getElementById('runModeSelect')
        const headlessSelect = document.getElementById('runHeadlessSelect')

        const accountIndex =
            explicitAccountIndex !== null
                ? explicitAccountIndex
                : accSelect.value === 'all'
                  ? null
                  : Number(accSelect.value)
        const rewardsMode = modeSelect.value
        const headless = headlessSelect.value === 'true'

        activeStage = 'init'
        try {
            const res = await apiRequest('/api/run/start', {
                method: 'POST',
                body: JSON.stringify({ accountIndex, rewardsMode, headless })
            })
            applyStatus(res.status)
            toastController.push(
                'ok',
                'Đã khởi chạy Microsoft Rewards Script',
                accountIndex
                    ? `Đang chạy Slot #${accountIndex} (${rewardsMode})`
                    : `Đang chạy tất cả tài khoản (${rewardsMode})`
            )
        } catch (err) {
            toastController.push('err', 'Không thể khởi chạy bot', err instanceof Error ? err.message : 'Lỗi')
        }
    }

    async function stopRun(force = false) {
        try {
            const res = await apiRequest('/api/run/stop', {
                method: 'POST',
                body: JSON.stringify({ force, runId: currentRunId ?? undefined })
            })
            applyStatus(res.status)
            toastController.push(
                'info',
                force ? 'Đã buộc dừng tiến trình' : 'Đang dừng bot an toàn...',
                'Vui lòng chờ tiến trình đóng'
            )
        } catch (err) {
            toastController.push('err', 'Không thể dừng bot', err instanceof Error ? err.message : 'Lỗi')
        }
    }

    async function regenerateSessions(explicitAccountIndex = null) {
        const accSelect = document.getElementById('runAccountSelect')
        const accountIndex =
            explicitAccountIndex !== null
                ? explicitAccountIndex
                : accSelect.value === 'all'
                  ? null
                  : Number(accSelect.value)
        activeStage = 'init'
        try {
            const res = await apiRequest('/api/run/regenerate-sessions', {
                method: 'POST',
                body: JSON.stringify({ accountIndex, platform: 'both', fresh: true })
            })
            applyStatus(res.status)
            toastController.push(
                'info',
                'Đang chạy Làm mới Phiên đăng nhập',
                'Theo dõi log bên dưới để xem trạng thái đăng nhập'
            )
        } catch (err) {
            toastController.push('err', 'Lỗi làm mới phiên', err instanceof Error ? err.message : 'Lỗi')
        }
    }

    function bindRunnerControls() {
        document.getElementById('btnStartBot')?.addEventListener('click', () => void startRun(null))
        document.getElementById('btnRegenSessions')?.addEventListener('click', () => void regenerateSessions(null))
        document.getElementById('btnStopBot')?.addEventListener('click', () => void stopRun(false))
        document.getElementById('btnForceStopBot')?.addEventListener('click', () => void stopRun(true))
        document.getElementById('btnBannerStop')?.addEventListener('click', () => void stopRun(false))

        const filterBtn = document.getElementById('btnFilterWarnError')
        filterBtn?.addEventListener('click', () => {
            document.getElementById('liveTerminalBox').replaceChildren()
            warnErrorOnly = !warnErrorOnly
            filterBtn.setAttribute('aria-pressed', String(warnErrorOnly))
            renderTerminalLogs()
        })

        const scrollBtn = document.getElementById('btnToggleAutoScroll')
        scrollBtn?.addEventListener('click', () => {
            autoScroll = !autoScroll
            scrollBtn.setAttribute('aria-pressed', String(autoScroll))
            scrollBtn.textContent = `Tự động cuộn: ${autoScroll ? 'BẬT' : 'TẮT'}`
        })

        document.getElementById('btnClearTerminal')?.addEventListener('click', () => {
            logs.length = 0
            renderTerminalLogs()
        })
    }

    bindRunnerControls()
    renderTerminalLogs()
    connectEventStream()

    return { applyStatus, startRun, stopRun, regenerateSessions }
}
