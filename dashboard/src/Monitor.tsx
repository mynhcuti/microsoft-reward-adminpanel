import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import {
    AlertTriangle,
    Clock3,
    Expand,
    Minimize2,
    Pause,
    PictureInPicture2,
    Play,
    ScrollText,
    Square,
    Trash2,
    X
} from 'lucide-react'
import {
    api,
    date,
    label,
    num,
    refresh,
    status,
    type Context,
    type Log,
    type Status,
    usePrefs,
    accountName
} from './data'
import { Button, Empty, Icon, Meter, Modal } from './ui'
import Chart from './Chart'

type Live = {
    status?: Status
    logs: Log[]
    connected: boolean
    samples: { label: string; value: number }[]
    mini: boolean
}
export const live = create<Live>(() => ({ logs: [], connected: false, samples: [], mini: false }))
export function connect() {
    const es = new EventSource('/api/run/events?replay=300')
    let pending: Log[] = [],
        frame = 0,
        opened = false
    const apply = (s: Status) => {
        const previous = live.getState()
        const samples = s.runId && previous.status?.runId !== s.runId ? [] : previous.samples
        const pts = s.run?.live?.gained
        const add = s.state !== 'idle' && pts != null && samples.at(-1)?.value !== pts
        live.setState({
            status: s,
            samples: add ? [...samples, { label: date(Date.now(), 'time'), value: pts }].slice(-90) : samples
        })
    }
    for (const k of ['hello', 'status']) es.addEventListener(k, e => apply(JSON.parse(e.data)))
    es.onopen = () => {
        live.setState({ connected: true })
        if (opened) void refresh()
        opened = true
    }
    es.onerror = () => {
        live.setState({ connected: false })
        void api('run/status').catch(() => {})
    }
    es.addEventListener('reset', () => {
        pending = []
        live.setState({ logs: [], samples: [] })
        void refresh()
    })
    es.addEventListener('log', e => {
        pending.push(JSON.parse(e.data))
        // Background tabs can suspend animation frames for the whole run.
        if (pending.length > 2200) pending = pending.slice(-2000)
        if (!frame)
            frame = requestAnimationFrame(() => {
                const rows = new Map([...live.getState().logs, ...pending].map(l => [l.id, l]))
                live.setState({ logs: Array.from(rows.values()).slice(-2000) })
                pending = []
                frame = 0
            })
    })
    for (const k of ['sync', 'exit']) es.addEventListener(k, () => void refresh())
    return () => {
        es.close()
        cancelAnimationFrame(frame)
        live.setState({ logs: [], samples: [], connected: false, status: undefined, mini: false })
    }
}
function duration(s: number) {
    return [Math.floor(s / 3600), Math.floor(s / 60) % 60, Math.floor(s % 60)]
        .map(i => String(i).padStart(2, '0'))
        .join(':')
}
export function Mini({ ctx }: { ctx: Context }) {
    const s = live(v => v.status),
        { go, t } = ctx
    return (
        <div className="mini card">
            <div className="row between">
                <b>
                    {t('Theo dõi', 'Monitor')} · {status(s?.state || 'idle', t)}
                </b>
                <Icon title={t('Đóng', 'Close')} onClick={() => live.setState({ mini: false })}>
                    <X />
                </Icon>
            </div>
            <div className="row between">
                <b>{num(s?.run.live?.gained)} pts</b>
                <Button
                    onClick={() => {
                        go('runner')
                        live.setState({ mini: false })
                    }}
                >
                    {t('Chi tiết', 'Details')}
                </Button>
            </div>
        </div>
    )
}
function AccountProgress({ run, ctx }: { run: Status['run']; ctx: Context }) {
    const { d, t } = ctx
    const [selected, select] = useState('')
    const current =
        run.accounts.find(a => a.email === selected) ||
        run.accounts.find(a => a.email === run.live?.currentAccount) ||
        run.accounts.at(-1)
    if (!current || run.sessionGeneration) return null
    const a = current,
        src = a.live?.bySource ?? {},
        search = a.live?.searchByPlatform
    const desktop = Math.max(search?.desktop ?? 0, a.searchSummary?.desktop ?? 0, src.desktopSearch ?? 0)
    const mobile = Math.max(search?.mobile ?? 0, a.searchSummary?.mobile ?? 0, src.mobileSearch ?? 0)
    const app = /read-to-earn|readToEarn|daily-check-in|dailyCheckIn|app-reward|appPromotions|checkIn|^read$/
    const web =
        /daily-set|dailySet|more-promotions|morePromotions|punch|bonusPoints|url-reward|visual-search|search-on-bing/i
    const sum = (pattern: RegExp) =>
        Object.entries(src)
            .filter(([key]) => pattern.test(key))
            .reduce((total, [, value]) => total + value, 0)
    const observed = (pattern: RegExp) => a.activities?.some(item => pattern.test(item.activity))
    const value = (pattern: RegExp) => (sum(pattern) || observed(pattern) ? num(sum(pattern)) + ' pts' : '—')
    const balance = a.finalPoints ?? a.live?.balance,
        gained = a.pointsKnown === false ? null : (a.collectedPoints ?? a.live?.gained)
    const stages = [
        [t('Số dư đầu phiên', 'Opening balance'), num(a.initialPoints)],
        [t('Nhiệm vụ và thẻ thưởng', 'Tasks and punch cards'), value(web)],
        [t('Ứng dụng di động', 'Mobile app'), value(app)],
        [
            t('Tìm kiếm', 'Search'),
            desktop || mobile || observed(/^search$/) ? 'PC +' + num(desktop) + ' · Mobile +' + num(mobile) : '—'
        ],
        [
            t('Bảo vệ chuỗi ngày', 'Streak protection'),
            a.streakProtection?.enabled == null ? '—' : a.streakProtection.enabled ? t('Bật', 'On') : t('Tắt', 'Off')
        ]
    ]
    return (
        <section className="card stack">
            <div className="row between wrap">
                <h2>{t('Tiến trình tài khoản', 'Account progress')}</h2>
                <select
                    aria-label={t('Theo dõi tài khoản', 'Track account')}
                    value={selected}
                    onChange={e => select(e.target.value)}
                >
                    <option value="">
                        {t('Tự động', 'Auto')} ·{' '}
                        {label(run.live?.currentAccount || run.accounts.at(-1)!.email, d.accounts)}
                    </option>
                    {run.accounts.map(a => (
                        <option key={a.email} value={a.email}>
                            {label(a.email, d.accounts)}
                        </option>
                    ))}
                </select>
            </div>
            <div className="row between wrap">
                <b>{label(a.email, d.accounts)}</b>
                <span className="mono">
                    {num(balance)} pts · {gained != null && gained >= 0 ? '+' : ''}
                    {num(gained)} pts
                </span>
            </div>
            <div className="stage-grid">
                {stages.map(([name, detail]) => (
                    <div key={name} className="inset">
                        <small>{name}</small>
                        <b>{detail}</b>
                    </div>
                ))}
            </div>
        </section>
    )
}
function Terminal({ ctx }: { ctx: Context }) {
    const { t } = ctx,
        privacy = usePrefs(s => s.private)
    const [text, filter] = useState(''),
        [level, pick] = useState(''),
        [auto, scroll] = useState(true),
        [error, inspect] = useState<Log>()
    const rows = live(s => s.logs)
    const box = useRef<HTMLDivElement>(null)
    const describe = (r: Log) => (privacy ? '••••' : (r.title ? '[' + r.title + '] ' : '') + (r.message || r.raw || ''))
    const visible = rows
        .filter(r => (!level || r.level === level) && describe(r).toLowerCase().includes(text.toLowerCase()))
        .slice(-300)
    useEffect(() => {
        if (box.current && auto) box.current.scrollTop = box.current.scrollHeight
    }, [rows, auto, text, level])
    return (
        <section className="card terminal">
            <div className="row between wrap">
                <h2>
                    <ScrollText />
                    {t('Nhật ký trực tiếp', 'Live terminal')}{' '}
                    <span className="chip">
                        {visible.length}/{rows.length}
                    </span>
                </h2>
                <div className="row wrap">
                    <input
                        value={text}
                        placeholder={t('Tìm trong log…', 'Search log…')}
                        onChange={e => filter(e.target.value)}
                    />
                    <select value={level} aria-label={t('Mức log', 'Log level')} onChange={e => pick(e.target.value)}>
                        <option value="">{t('Tất cả', 'All')}</option>
                        {['error', 'warn', 'info', 'debug'].map(s => (
                            <option key={s}>{s}</option>
                        ))}
                    </select>
                    <Icon title={t('Tự cuộn', 'Autoscroll')} aria-pressed={auto} onClick={() => scroll(!auto)}>
                        {auto ? <Pause /> : <Play />}
                    </Icon>
                    <Icon title={t('Xóa hiển thị', 'Clear display')} onClick={() => live.setState({ logs: [] })}>
                        <Trash2 />
                    </Icon>
                </div>
            </div>
            <div className="terminal-box" ref={box} id="liveTerminalBox">
                {!visible.length ? (
                    <Empty />
                ) : (
                    visible.map(l => (
                        <button className={'u166-row ' + l.level} key={l.id} onClick={() => inspect(l)}>
                            <time>{date(l.ts || l.receivedAt, 'time')}</time>
                            <b>{l.level}</b>
                            <span>{describe(l)}</span>
                        </button>
                    ))
                )}
            </div>
            {error && (
                <Modal title={t('Chi tiết sự kiện', 'Event inspector')} close={() => inspect(undefined)}>
                    <small>
                        {date(error.ts || error.receivedAt)} · {error.platform} · {error.level}
                    </small>
                    <code>{describe(error)}</code>
                    {['warn', 'error'].includes(error.level) && (
                        <p>
                            {/timeout|network|connect/i.test(describe(error))
                                ? t('Kiểm tra kết nối và thời gian chờ.', 'Check network and timeout settings.')
                                : /login|session|auth/i.test(describe(error))
                                  ? t(
                                        'Kiểm tra phiên và xác minh đăng nhập thủ công.',
                                        'Review sessions and sign in manually.'
                                    )
                                  : t(
                                        'Đối chiếu các dòng log trước lỗi và lịch sử phiên.',
                                        'Review preceding entries and run history.'
                                    )}
                        </p>
                    )}
                </Modal>
            )}
        </section>
    )
}
export function Monitor({ ctx, focus, expand }: { ctx: Context; focus: boolean; expand: (value: boolean) => void }) {
    const { d, t, h, notify } = ctx
    const [slot, pick] = useState(() => sessionStorage.getItem('sakura-slot') || ''),
        [mode, modeSet] = useState(d.botConfig.rewardsMode),
        [headless, head] = useState(d.botConfig.headless),
        [now, clock] = useState(Date.now),
        [busy, working] = useState(false)
    const s = live(v => v.status) ?? d.runner,
        run = s.run,
        active = s.state !== 'idle'
    const samples = live(v => v.samples),
        logs = live(v => v.logs)
    const elapsed = active && s.startedAt ? Math.max(0, (now - Date.parse(s.startedAt)) / 1000) : 0
    const total = run.accountsTotal ?? d.accounts.length,
        done = run.accounts.filter(a => a.endedAt && a.success).length
    const processed = run.accounts.filter(a => a.endedAt).length
    const percentage = total ? Math.min(100, Math.round((processed * 100) / total)) : 0
    const times = h
        .filter(
            r =>
                r.status === 'completed' && r.operation === 'rewards' && r.accounts.length === total && r.start && r.end
        )
        .slice(0, 10)
        .map(r => (Date.parse(r.end) - Date.parse(r.start)) / 1000)
        .sort((a, b) => a - b)
    const middle = Math.floor(times.length / 2)
    const eta =
        times.length >= 3 && active && !run.sessionGeneration
            ? (times[middle] + times[Math.floor((times.length - 1) / 2)]) / 2 - elapsed
            : 0
    useEffect(() => {
        sessionStorage.removeItem('sakura-slot')
        if (active) {
            const id = setInterval(() => clock(Date.now()), 1000)
            return () => clearInterval(id)
        }
    }, [active])
    async function command(action: string, force = false) {
        if (
            action === 'restart' &&
            !confirm(
                t('Dừng và khởi động lại với lựa chọn hiện tại', 'Stop and restart with current selection') +
                    ' · ' +
                    (slot
                        ? accountName(d.accounts.find(a => a.index === Number(slot))!)
                        : t('Mọi tài khoản', 'All accounts')) +
                    ' · ' +
                    mode +
                    '?'
            )
        )
            return
        if (force && !confirm(t('Buộc dừng ngay phiên này?', 'Force stop this run?'))) return
        if (
            action === 'regenerate-sessions' &&
            !confirm(t('Tạo lại phiên đăng nhập đã chọn?', 'Regenerate selected sessions?'))
        )
            return
        working(true)
        try {
            const data = await api<{ status: Status }>(
                'run/' + action,
                'POST',
                action === 'stop'
                    ? { force, runId: s.runId }
                    : {
                          runId: s.runId,
                          accountIndex: slot ? Number(slot) : null,
                          rewardsMode: mode,
                          headless,
                          platform: 'both',
                          fresh: true
                      }
            )
            live.setState({ status: data.status })
        } catch (e) {
            notify((e as Error).message)
        } finally {
            working(false)
        }
    }
    const milestones = logs
        .filter(
            l => l.data?.kind || l.level === 'error' || l.level === 'warn' || /^(RUN-|ACCOUNT-|SESSION-)/.test(l.title)
        )
        .slice(-6)
        .reverse()
    const privacy = usePrefs(v => v.private)
    return (
        <div className="stack">
            <div className="toolbar">
                {!active && !d.readOnly && (
                    <>
                        <select
                            value={slot}
                            aria-label={t('Tài khoản', 'Accounts')}
                            onChange={e => pick(e.target.value)}
                        >
                            <option value="">{t('Mọi tài khoản', 'All accounts')}</option>
                            {d.accounts.map(a => (
                                <option value={a.index} key={a.index}>
                                    {accountName(a)}
                                </option>
                            ))}
                        </select>
                        <select value={mode} aria-label={t('Chế độ', 'Mode')} onChange={e => modeSet(e.target.value)}>
                            <option value="api">API</option>
                            <option value="browser">Browser</option>
                        </select>
                        <label className="row">
                            <input type="checkbox" checked={headless} onChange={e => head(e.target.checked)} />
                            Headless
                        </label>
                        <Button disabled={busy || !d.accounts.length} onClick={() => command('regenerate-sessions')}>
                            {t('Tạo lại phiên', 'Regenerate')}
                        </Button>
                        <Button
                            id="btnStartBot"
                            disabled={busy || !d.accounts.length}
                            variant="primary"
                            onClick={() => command('start')}
                        >
                            <Play />
                            {t('Bắt đầu', 'Start')}
                        </Button>
                    </>
                )}
                {active && !d.readOnly && (
                    <>
                        {!run.sessionGeneration && (
                            <Button
                                disabled={
                                    busy ||
                                    s.state !== 'running' ||
                                    (!!slot && !d.accounts.some(a => a.index === Number(slot)))
                                }
                                onClick={() => command('restart')}
                            >
                                {t('Khởi động lại', 'Restart')}
                            </Button>
                        )}
                        <Button disabled={busy} onClick={() => command('stop')}>
                            <Square />
                            {t('Dừng', 'Stop')}
                        </Button>
                        <Button variant="danger" disabled={busy} onClick={() => command('stop', true)}>
                            {t('Buộc dừng', 'Force stop')}
                        </Button>
                    </>
                )}
                <Icon title={t('Thu nhỏ', 'Mini monitor')} onClick={() => live.setState({ mini: true })}>
                    <PictureInPicture2 />
                </Icon>
                <Icon title={t('Tập trung', 'Focus mode')} onClick={() => expand(!focus)}>
                    {focus ? <Minimize2 /> : <Expand />}
                </Icon>
            </div>
            <section className="card stack">
                <div className="row between wrap">
                    <h2>
                        <span className={'dot ' + (active ? 'active' : '')} />
                        {status(active ? s.state : s.lastExit?.status || 'idle', t)} · {done}/{total}{' '}
                        {t('thành công', 'successful')}
                    </h2>
                    <span className="row mono">
                        <Clock3 size={16} />
                        {duration(elapsed)} {eta > 0 && ' · ETA ≈ ' + duration(eta)}
                    </span>
                </div>
                <Meter value={percentage} />
                <small>
                    {percentage}% {t('đã xử lý', 'processed')} · {s.runId ?? status(s.lastExit?.status || 'idle', t)} ·
                    PID {s.pid ?? '—'}
                </small>
                {run.accounts.map(a => (
                    <div className="row between wrap" key={a.email}>
                        <b>{label(a.email, d.accounts)}</b>
                        <small>
                            {status(a.status || (a.endedAt ? (a.success ? 'completed' : 'failed') : 'running'), t)}
                        </small>
                        <span className="mono">
                            {num(a.pointsKnown === false ? null : (a.collectedPoints ?? a.live?.gained))} pts
                        </span>
                    </div>
                ))}
                {run.sessionGeneration?.steps.map((step, i) => (
                    <small key={i}>
                        {label(step.email, d.accounts)} · {step.platform} · {status(step.status, t)}
                    </small>
                ))}
            </section>
            <AccountProgress run={run} ctx={ctx} key={s.runId} />
            <div className="duo panels">
                <section className="card">
                    <h2>{t('Dòng sự kiện', 'Event timeline')}</h2>
                    {!milestones.length ? (
                        <Empty />
                    ) : (
                        milestones.map(l => (
                            <div className="timeline" key={l.id}>
                                <time>{date(l.ts || l.receivedAt, 'time')}</time>
                                {l.level === 'error' ? <AlertTriangle size={15} /> : <span className="dot active" />}
                                <b>{privacy ? l.level : l.data?.activity || l.title || l.data?.kind || l.level}</b>
                            </div>
                        ))
                    )}
                </section>
                <section className="card">
                    <h2>
                        {t('Điểm phiên này', 'Run points')} · {num(run.live?.gained ?? run.collected)} pts
                    </h2>
                    <Chart points={samples} title="pts" height={180} />
                </section>
            </div>
            <Terminal ctx={ctx} />
        </div>
    )
}
