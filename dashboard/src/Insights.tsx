import { useState } from 'react'
import { CheckCheck, ChevronRight, Calendar, Search } from 'lucide-react'
import {
    type Context,
    type Run,
    num,
    date,
    money,
    label,
    status,
    alerts,
    series,
    useInbox,
    voucherState,
    period,
    day,
    accountName
} from './data'
import { HistoryList, Range } from './Overview'
import Chart from './Chart'
import { Button, Empty, Modal, Download } from './ui'

function exportRuns(ctx: Context, rows: Run[], kind: string) {
    const { t, d, notify } = ctx
    const data = [
        [
            t('Bắt đầu', 'Start'),
            t('Kết thúc', 'End'),
            t('Trạng thái', 'Status'),
            t('Tài khoản', 'Account'),
            t('Điểm nhận', 'Earned'),
            t('Số dư', 'Balance')
        ],
        ...rows.flatMap(r =>
            r.accounts.length
                ? r.accounts.map(a => [
                      date(r.start),
                      date(r.end),
                      status(a.status || r.status, t),
                      label(a.email, d.accounts),
                      a.points ?? '—',
                      a.balance ?? '—'
                  ])
                : [[date(r.start), date(r.end), status(r.status, t), '—', r.points ?? '—', '—']]
        )
    ]
    import('./reports').then(({ report }) => report(kind, data, t('Lịch sử', 'History'))).catch(e => notify(e.message))
}
export function History({ ctx }: { ctx: Context }) {
    const { h, d, t } = ctx,
        [query, search] = useState(''),
        [type, filter] = useState(''),
        [chosen, show] = useState<Run>(),
        [limit, more] = useState(30)
    const rows = h.filter(
        r =>
            (!type || type === r.status) &&
            [r.id, date(r.end), ...r.accounts.map(a => label(a.email, d.accounts))]
                .join(' ')
                .toLowerCase()
                .includes(query.toLowerCase())
    )
    return (
        <>
            <div className="toolbar">
                <Search size={16} />
                <input
                    value={query}
                    placeholder={t('Tên, ngày hoặc mã phiên', 'Name, date or run ID')}
                    onChange={e => search(e.target.value)}
                />
                <select value={type} onChange={e => filter(e.target.value)}>
                    <option value="">{t('Tất cả trạng thái', 'All statuses')}</option>
                    {Array.from(new Set(h.map(r => r.status))).map(k => (
                        <option value={k} key={k}>
                            {status(k, t)}
                        </option>
                    ))}
                </select>
                <Download save={kind => exportRuns(ctx, rows, kind)} />
            </div>
            <section className="card">
                <HistoryList ctx={ctx} rows={rows.slice(0, limit)} show={show} />
                {rows.length > limit && <Button onClick={() => more(limit + 30)}>{t('Xem thêm', 'Load more')}</Button>}
            </section>
            {chosen && (
                <Modal title={t('Chi tiết phiên', 'Run details')} close={() => show(undefined)}>
                    <small>{chosen.id}</small>
                    <p>
                        {date(chosen.start)} → {date(chosen.end)}
                    </p>
                    {chosen.accounts.map(a => (
                        <div key={a.email} className="stack inset">
                            <div className="row between">
                                <b>{label(a.email, d.accounts)}</b>
                                <span>{status(a.status || chosen.status, t)}</span>
                            </div>
                            <small>
                                {num(a.points)} pts · {t('Số dư', 'Balance')} {num(a.balance)} · {num(a.duration)} s
                            </small>
                            {Object.entries(a.sources).map(([k, v]) => (
                                <div className="row between" key={k}>
                                    {k}
                                    <b>{num(v)}</b>
                                </div>
                            ))}
                        </div>
                    ))}
                </Modal>
            )}
        </>
    )
}
export function Analytics({ ctx }: { ctx: Context }) {
    const { t, d, h } = ctx,
        [n, range] = useState(30),
        [email, select] = useState('')
    const days = period(n),
        current = h.filter(r => r.end && days.includes(day(r.end)) && r.operation !== 'session-regeneration')
    const runs = email
        ? current
              .map(r => ({ ...r, accounts: r.accounts.filter(a => a.email === email) }))
              .filter(r => r.accounts.length)
        : current
    const sources: Record<string, number> = {}
    for (const r of runs)
        for (const a of r.accounts)
            for (const [key, value] of Object.entries(a.sources)) sources[key] = (sources[key] ?? 0) + value
    const perAccount = d.accounts
        .filter(a => !email || a.email === email)
        .map(a => {
            const values = current.flatMap(r =>
                r.accounts.filter(i => i.email === a.email && i.points != null).map(i => i.points!)
            )
            return { label: accountName(a), value: values.length ? values.reduce((a, b) => a + b, 0) : null }
        })
    const points = series(current, n, email),
        vouchers = d.vouchers.filter(
            v => (!email || v.accountEmail === email) && v.redeemedAt && days.includes(day(v.redeemedAt))
        )
    const peak = Math.max(1, ...points.map(p => p.value ?? 0))
    return (
        <>
            <div className="toolbar">
                <Range n={n} t={t} change={range} />
                <select value={email} onChange={e => select(e.target.value)}>
                    <option value="">{t('Tất cả tài khoản', 'All accounts')}</option>
                    {d.accounts.map(a => (
                        <option key={a.index} value={a.email}>
                            {accountName(a)}
                        </option>
                    ))}
                </select>
                <Download save={kind => exportRuns(ctx, runs, kind)} />
            </div>
            <div className="duo panels">
                <section className="card">
                    <h2>{t('Số dư cuối phiên', 'Closing balance')}</h2>
                    <Chart title={t('Số dư', 'Balance')} points={series(current, n, email, 'balance')} />
                    <small>
                        {t(
                            'Theo tài khoản có dữ liệu trong phiên gần nhất mỗi ngày.',
                            'Accounts observed in the last recorded run of each day.'
                        )}
                    </small>
                </section>
                <section className="card">
                    <h2>{t('Điểm theo tài khoản', 'Points by account')}</h2>
                    <Chart type="bar" title="pts" points={perAccount} />
                </section>
                <section className="card">
                    <h2>{t('Nguồn điểm', 'Point sources')}</h2>
                    <Chart
                        type="pie"
                        title="pts"
                        points={Object.entries(sources).map(([label, value]) => ({ label, value }))}
                    />
                </section>
                <section className="card">
                    <h2>{t('Giá trị voucher', 'Voucher value')}</h2>
                    {['available', 'used', 'pending', 'expired'].map(s => {
                        const group = vouchers.filter(v => voucherState(v) === s)
                        return (
                            <div key={s} className="health row between">
                                {status(s, t)} · {group.length}
                                <b>{money(group.reduce((sum, v) => sum + v.amountVnd, 0))}</b>
                            </div>
                        )
                    })}
                </section>
                <section className="card">
                    <h2>
                        <Calendar />
                        {t('Lịch hoạt động', 'Activity calendar')}
                    </h2>
                    <div className="calendar">
                        {points.map(p => (
                            <span
                                key={p.key}
                                title={p.key + ' · ' + num(p.value) + ' pts'}
                                style={{
                                    background:
                                        p.value == null
                                            ? 'var(--raised)'
                                            : 'color-mix(in srgb,var(--accent) ' +
                                              (22 + (78 * p.value) / peak) +
                                              '%,var(--raised))'
                                }}
                            >
                                {p.key.slice(-2)}
                            </span>
                        ))}
                    </div>
                    <small>
                        {points[0].label} → {points.at(-1)?.label} ·{' '}
                        {t('Ô trống là ngày chưa ghi nhận.', 'Muted cells indicate missing data.')}
                    </small>
                </section>
                <section className="card">
                    <h2>{t('Chuỗi ngày đã đồng bộ', 'Synced streak')}</h2>
                    {d.accounts
                        .filter(a => !email || a.email === email)
                        .map(a => (
                            <div className="stack" key={a.index}>
                                <div className="row between">
                                    <b>{accountName(a)}</b>
                                    {num(a.points.streakDays)} {t('ngày', 'days')}
                                </div>
                                {a.points.streakDays != null && a.points.syncedAt && (
                                    <div className="calendar">
                                        {days.slice(-14).map(k => {
                                            const diff = (Date.parse(day(a.points.syncedAt!)) - Date.parse(k)) / 864e5
                                            return (
                                                <span
                                                    key={k}
                                                    title={k}
                                                    className={diff >= 0 && diff < a.points.streakDays! ? 'hit' : ''}
                                                >
                                                    {k.slice(8)}
                                                </span>
                                            )
                                        })}
                                    </div>
                                )}
                            </div>
                        ))}
                    <small>
                        {t('Tính lùi từ lần đồng bộ thành công.', 'Counted back from the last successful sync.')}
                    </small>
                </section>
            </div>
        </>
    )
}
export function Notifications({ ctx }: { ctx: Context }) {
    const { t, d, h, go } = ctx,
        read = useInbox(s => s.read),
        [unread, filter] = useState(false)
    const items = alerts(d, h, t),
        visible = items.filter(a => !unread || !read.includes(a.id))
    return (
        <>
            <div className="toolbar">
                <label className="row">
                    <input type="checkbox" checked={unread} onChange={e => filter(e.target.checked)} />
                    {t('Chưa đọc', 'Unread')}
                </label>
                <Button onClick={() => useInbox.setState({ read: items.map(a => a.id) })}>
                    <CheckCheck />
                    {t('Đọc tất cả', 'Mark all read')}
                </Button>
            </div>
            <section className="card">
                {!visible.length && <Empty />}
                {visible.map(a => (
                    <button
                        key={a.id}
                        className="record"
                        onClick={() => {
                            useInbox.setState({ read: [...new Set([...read, a.id])].slice(-2000) })
                            go(a.page)
                        }}
                    >
                        <span className={'dot ' + (!read.includes(a.id) ? 'active' : '')} />
                        <div>
                            <b>{a.title}</b>
                            <small>{a.body}</small>
                        </div>
                        <small>{date(a.at)}</small>
                        <ChevronRight size={16} />
                    </button>
                ))}
            </section>
        </>
    )
}
