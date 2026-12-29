import { useState, type ReactNode } from 'react'
import {
    ArrowDown,
    ArrowUp,
    Columns2,
    Coins,
    Gift,
    Goal,
    GripVertical,
    LayoutDashboard,
    Monitor,
    Radio,
    Smartphone,
    Ticket,
    Users,
    Activity,
    History,
    ArrowUpRight,
    Clock3
} from 'lucide-react'
import {
    type Context,
    type Run,
    accountName,
    date,
    day,
    money,
    num,
    series,
    set,
    status,
    usePrefs,
    voucherState,
    defaults
} from './data'
import { Icon, Button, Choice, Count, Empty, More, Meter } from './ui'
import Chart from './Chart'
import { Accounts } from './Accounts'
import { Vault } from './Vault'
export function HistoryList({ ctx, rows, show }: { ctx: Context; rows: Run[]; show?: (r: Run) => void }) {
    const { t } = ctx
    return (
        <div>
            {rows.length === 0 && <Empty />}
            {rows.map(r => (
                <button key={r.id} className="record" onClick={() => (show ? show(r) : ctx.go('history'))}>
                    <span className={'tile ' + (r.status === 'completed' ? 'mint' : 'lav')}>
                        <History />
                    </span>
                    <div>
                        <b>
                            {r.operation === 'session-regeneration'
                                ? t('Phiên đăng nhập', 'Session refresh')
                                : t('Phiên Rewards', 'Rewards run')}
                        </b>
                        <small>{date(r.end)}</small>
                    </div>
                    <span className={'badge ' + (r.status === 'completed' ? 'good' : 'warn')}>
                        {status(r.status, t)}
                    </span>
                    <b>{num(r.points)} pts</b>
                    <ArrowUpRight size={16} />
                </button>
            ))}
        </div>
    )
}
export function Range({ n, change, t }: { n: number; change: (v: number) => void; t: Context['t'] }) {
    return (
        <Choice
            value={String(n)}
            options={[7, 30, 90].map(i => [String(i), i + t('N', 'D')])}
            change={s => change(Number(s))}
        />
    )
}
export function Overview({ ctx }: { ctx: Context }) {
    const { t, d, h, go } = ctx,
        p = usePrefs()
    const [editing, edit] = useState(false),
        [range, choose] = useState(7),
        [slot, target] = useState(0),
        [field, metric] = useState<'balance' | 'points'>('points')
    const goal = d.accounts[slot] ?? d.accounts[0],
        pct = goal ? Math.min(100, Math.floor(((goal.points.balance ?? 0) / goal.targetPoints) * 100)) : 0
    const trend = series(h, range, undefined, field)
    const summary = d.summary,
        ready = d.accounts.filter(a => a.sessions.bothReady && !a.points.stale).length
    const delta = series(h, 2),
        today = delta[1].value,
        prior = delta[0].value
    const current = d.accounts.some(a => a.points.balance != null) ? summary.totalPointsBalance : null
    const widgets: Record<string, [string, ReactNode]> = {
        metrics: [
            t('Chỉ số', 'Metrics'),
            <div className="metrics">
                {[
                    {
                        title: t('Tổng số điểm', 'Total balance'),
                        icon: Coins,
                        color: 'lav',
                        v: <Count value={current} />,
                        sub:
                            today != null
                                ? '+' + num(today) + t(' điểm hôm nay', ' points today')
                                : t('Số dư hiện tại', 'Current balance')
                    },
                    {
                        title: t('Điểm hôm nay', 'Today’s points'),
                        icon: Activity,
                        color: 'mint',
                        v: <Count value={today} />,
                        sub:
                            today != null && prior != null
                                ? (today > prior ? '+' : '') +
                                  num(today - prior) +
                                  t(' so với hôm qua', ' vs yesterday')
                                : t('Theo lịch sử phiên', 'From recorded runs')
                    },
                    {
                        title: t('Tài khoản', 'Accounts'),
                        icon: Users,
                        color: 'sky',
                        v: <Count value={d.accounts.length} />,
                        sub:
                            ready +
                            t(' đủ phiên · ', ' ready · ') +
                            (d.accounts.length - ready) +
                            t(' cần chú ý', ' need attention')
                    },
                    {
                        title: t('Giá trị voucher', 'Voucher value'),
                        icon: Ticket,
                        color: 'peach',
                        v: money(summary.totalValueVnd),
                        sub:
                            d.vouchers.filter(v => voucherState(v) === 'available').length +
                            t(' voucher chưa dùng', ' available vouchers')
                    }
                ].map(({ title, icon: I, color, v, sub }) => (
                    <div className="card metric" key={title}>
                        <div className="row between">
                            <span>{title}</span>
                            <span className={'tile ' + color}>
                                <I />
                            </span>
                        </div>
                        <strong>{v}</strong>
                        <small>{sub}</small>
                    </div>
                ))}
            </div>
        ],
        trend: [
            t('Biến động điểm', 'Points trend'),
            <>
                <div className="row between wrap">
                    <h2>{t('Biến động điểm', 'Points trend')}</h2>
                    <Range n={range} t={t} change={choose} />
                </div>
                <div className="row between wrap chart-key">
                    <select
                        aria-label={t('Loại biểu đồ', 'Chart metric')}
                        value={field}
                        onChange={e => metric(e.target.value as typeof field)}
                    >
                        <option value="points">{t('Điểm kiếm được', 'Points earned')}</option>
                        <option value="balance">{t('Số dư cuối phiên', 'Closing balance')}</option>
                    </select>
                    <small>
                        {trend.filter(x => x.value != null).length} / {range} {t('ngày có dữ liệu', 'days recorded')}
                    </small>
                </div>
                <Chart title={t('Điểm', 'Points')} points={trend} height={207} />
            </>
        ],
        goal: [
            t('Mục tiêu đổi quà', 'Reward goal'),
            <>
                <div className="row between">
                    <h2>
                        <Goal />
                        {t('Mục tiêu đổi quà', 'Reward goal')}
                    </h2>
                    {goal && (
                        <select
                            value={slot}
                            onChange={e => target(Number(e.target.value))}
                            aria-label={t('Chọn tài khoản', 'Choose account')}
                        >
                            {d.accounts.map((a, i) => (
                                <option value={i} key={a.index}>
                                    {accountName(a)}
                                </option>
                            ))}
                        </select>
                    )}
                </div>
                <div className="landscape" aria-hidden="true" />
                {goal ? (
                    <div className="goal-info">
                        <div className="row between">
                            <b>{goal.goalTitle || t('Mốc điểm tiếp theo', 'Next milestone')}</b>
                            <b>{goal.points.balance == null ? '—' : pct + '%'}</b>
                        </div>
                        <Meter value={pct} />
                        <div className="row between">
                            <small>
                                {num(goal.points.balance)} / {num(goal.targetPoints)} pts
                            </small>
                            <button className="link" onClick={() => go('accounts')}>
                                {t('Chi tiết', 'Details')} ↗
                            </button>
                        </div>
                    </div>
                ) : (
                    <small>{t('Chưa có tài khoản', 'No accounts yet')}</small>
                )}
            </>
        ],
        list: [
            t('Tài khoản', 'Accounts'),
            <>
                <div className="row between section-title">
                    <h2>
                        {t('Tài khoản', 'Accounts')} <span className="chip">{d.accounts.length}</span>
                    </h2>
                    <More onClick={() => go('accounts')} />
                </div>
                <Accounts ctx={ctx} mini />
            </>
        ],
        tickets: [
            t('Voucher gần đây', 'Recent vouchers'),
            <>
                <div className="row between section-title">
                    <h2>
                        <Gift />
                        {t('Voucher gần đây', 'Recent vouchers')}
                    </h2>
                    <More onClick={() => go('vouchers')} />
                </div>
                <Vault ctx={ctx} mini />
            </>
        ],
        activity: [
            t('Hoạt động gần đây', 'Recent activity'),
            <>
                <div className="row between section-title">
                    <h2>
                        <Clock3 />
                        {t('Hoạt động gần đây', 'Recent activity')}
                    </h2>
                    <More onClick={() => go('history')} />
                </div>
                <HistoryList ctx={ctx} rows={h.slice(0, 4)} />
            </>
        ],
        health: [
            t('Hệ thống', 'System health'),
            <>
                <div className="row between section-title">
                    <h2>
                        <Radio />
                        {t('Hệ thống', 'System health')}
                    </h2>
                    <More onClick={() => go('runner')} />
                </div>
                {(['desktop', 'mobile'] as const).map((k, i) => (
                    <div key={k} className="health row between">
                        {i ? <Smartphone /> : <Monitor />}
                        {i ? 'Mobile' : 'Desktop'}
                        <b>
                            {d.accounts.filter(a => a.sessions[k]?.hasStorageState).length} / {d.accounts.length}{' '}
                            {t('đã lưu', 'saved')}
                        </b>
                    </div>
                ))}
                <div className="health row between">
                    <Activity />
                    {t('Phiên gần nhất', 'Last run')}
                    <b>{date(h[0]?.end)}</b>
                </div>
                <div className="health row between">
                    <Ticket />
                    {t('Sắp hết hạn · 7 ngày', 'Expiring · 7 days')}
                    <b>
                        {
                            d.vouchers.filter(
                                v =>
                                    v.status === 'available' &&
                                    v.expiresAt &&
                                    Date.parse(v.expiresAt) > Date.now() &&
                                    Date.parse(v.expiresAt) < Date.now() + 7 * 864e5
                            ).length
                        }
                    </b>
                </div>
            </>
        ]
    }
    const toggle = (arr: string[], k: string) => (arr.includes(k) ? arr.filter(id => id !== k) : [...arr, k])
    const move = (from: string, to: string) => {
        if (!p.widgets.includes(from) || !to) return
        const w = p.widgets.filter(k => k !== from)
        w.splice(p.widgets.indexOf(to), 0, from)
        set({ widgets: w })
    }
    return (
        <>
            <div className="row between wrap viewline">
                <small>
                    {t('Dữ liệu ngày', 'Data for')} {date(day() + 'T12:00:00', 'date')} · {t('Tải lúc', 'Loaded at')}{' '}
                    {date(d.serverTime, 'time')}
                </small>
                <Button variant="ghost" onClick={() => edit(!editing)}>
                    <LayoutDashboard />
                    {editing ? t('Hoàn tất', 'Done') : t('Tùy chỉnh', 'Customize')}
                </Button>
            </div>
            {editing && (
                <div className="card toolbar">
                    {p.widgets.map(k => (
                        <label className="row" key={k}>
                            <input
                                type="checkbox"
                                checked={!p.hidden.includes(k)}
                                onChange={() => set({ hidden: toggle(p.hidden, k) })}
                            />
                            {widgets[k][0]}
                        </label>
                    ))}
                    <Button onClick={() => set({ widgets: defaults.widgets, wide: [], hidden: [] })}>
                        {t('Mặc định', 'Reset')}
                    </Button>
                </div>
            )}
            <div className="bento">
                {p.widgets
                    .filter(k => !p.hidden.includes(k))
                    .map((k, i, ids) => (
                        <section
                            key={k}
                            className={
                                'widget ' +
                                (k === 'health' ? 'system' : k) +
                                (k === 'metrics' ? '' : ' card') +
                                (p.wide.includes(k) ? ' wide' : '')
                            }
                            draggable={editing}
                            onDragStart={e => e.dataTransfer.setData('text/plain', k)}
                            onDragOver={e => editing && e.preventDefault()}
                            onDrop={e => {
                                if (editing) {
                                    e.preventDefault()
                                    move(e.dataTransfer.getData('text/plain'), k)
                                }
                            }}
                        >
                            {editing && (
                                <div className="row controls">
                                    <GripVertical size={18} />
                                    {widgets[k][0]}
                                    <Icon title={t('Lên', 'Up')} disabled={!i} onClick={() => move(k, ids[i - 1])}>
                                        <ArrowUp />
                                    </Icon>
                                    <Icon
                                        title={t('Xuống', 'Down')}
                                        disabled={i === ids.length - 1}
                                        onClick={() => move(k, ids[i + 1])}
                                    >
                                        <ArrowDown />
                                    </Icon>
                                    {k !== 'metrics' && (
                                        <Icon
                                            title={t('Đổi chiều rộng', 'Resize')}
                                            onClick={() => set({ wide: toggle(p.wide, k) })}
                                        >
                                            <Columns2 />
                                        </Icon>
                                    )}
                                </div>
                            )}
                            {widgets[k][1]}
                        </section>
                    ))}
            </div>
        </>
    )
}
