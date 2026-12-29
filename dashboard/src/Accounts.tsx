import { useState, useMemo, useEffect } from 'react'
import {
    useReactTable,
    getCoreRowModel,
    getSortedRowModel,
    flexRender,
    type ColumnDef,
    type SortingState
} from '@tanstack/react-table'
import {
    ArrowUpDown,
    Check,
    CircleAlert,
    Flame,
    LayoutGrid,
    List,
    Monitor,
    Smartphone,
    RefreshCw,
    Pencil,
    Radio,
    Image,
    RotateCw
} from 'lucide-react'
import {
    type Context,
    type Account,
    date,
    num,
    api,
    refresh,
    usePrefs,
    set,
    series,
    accountName,
    type Status
} from './data'
import { Button, Icon, Identity, Meter, Modal, Empty, Labeled } from './ui'
import Chart from './Chart'
export function Spark({ values }: { values: number[] }) {
    if (values.length < 2) return <small>—</small>
    const min = Math.min(...values),
        max = Math.max(...values)
    return (
        <svg width="84" height="30" viewBox="0 0 84 30">
            <polyline
                fill="none"
                stroke="var(--accent)"
                strokeWidth={2}
                strokeLinejoin="round"
                points={values
                    .map(
                        (v, i) => 2 + (80 * i) / (values.length - 1) + ',' + (26 - (22 * (v - min)) / (max - min || 1))
                    )
                    .join(' ')}
            />
        </svg>
    )
}
function State({ a, t }: { a: Account; t: Context['t'] }) {
    const ok = a.sessions.bothReady && !a.points.stale
    return (
        <span className={'badge ' + (ok ? 'good' : 'warn')}>
            {ok ? <Check /> : <CircleAlert />}
            {a.points.stale
                ? t('Dữ liệu cũ', 'Stale')
                : ok
                  ? t('Đã lưu 2 phiên', 'Both saved')
                  : t('Thiếu phiên', 'Missing session')}
        </span>
    )
}
function Detail({ a, ctx, close }: { a: Account; ctx: Context; close: () => void }) {
    const { t, d, h, go, notify, sync, busy } = ctx,
        p = usePrefs(),
        [edit, toggle] = useState(false)
    const name = accountName(a)
    const [error, err] = useState('')
    const [working, work] = useState(false)
    async function regen() {
        if (!confirm(t('Tạo lại phiên đăng nhập cho ', 'Regenerate sign-in sessions for ') + name + '?')) return
        try {
            work(true)
            await api<{ status: Status }>('run/regenerate-sessions', 'POST', {
                accountIndex: a.index,
                platform: 'both',
                fresh: true
            })
            close()
            go('runner')
        } catch (e) {
            err((e as Error).message)
        } finally {
            work(false)
        }
    }
    const source: Record<string, string> = {
        manual: t('Nhập tay', 'Manual'),
        live: t('Trực tiếp', 'Live'),
        history: t('Lịch sử', 'History'),
        sync: t('Đồng bộ', 'Sync')
    }
    return (
        <Modal
            title={edit ? t('Chỉnh sửa tài khoản', 'Edit account') : t('Chi tiết tài khoản', 'Account details')}
            close={close}
        >
            <Identity a={a} />
            {edit ? (
                <form
                    className="stack"
                    onSubmit={async e => {
                        e.preventDefault()
                        const input = Object.fromEntries(new FormData(e.currentTarget))
                        work(true)
                        try {
                            await api('accounts/' + encodeURIComponent(a.email), 'PATCH', input)
                            await refresh()
                            notify(t('Đã cập nhật tài khoản', 'Account updated'))
                            close()
                        } catch (e) {
                            err((e as Error).message)
                        } finally {
                            work(false)
                        }
                    }}
                >
                    <Labeled title={t('Tên hiển thị', 'Display name')}>
                        <input name="alias" defaultValue={a.alias} maxLength={50} />
                    </Labeled>
                    <Labeled title={t('Điểm mục tiêu', 'Goal points')}>
                        <input name="targetPoints" required min="100" type="number" defaultValue={a.targetPoints} />
                    </Labeled>
                    <Labeled title={t('Điểm nhập tay · bỏ trống để đồng bộ', 'Manual points · clear to resume sync')}>
                        <input name="manualBalance" type="number" min="0" defaultValue={a.points.manualBalance ?? ''} />
                    </Labeled>
                    <Labeled title={t('Ghi chú', 'Notes')}>
                        <textarea name="notes" defaultValue={a.notes} maxLength={200} />
                    </Labeled>
                    <Button type="submit" disabled={working} variant="primary">
                        {t('Lưu thay đổi', 'Save changes')}
                    </Button>
                </form>
            ) : (
                <>
                    <div className="row between">
                        <h3>{num(a.points.balance)} pts</h3>
                        <State a={a} t={t} />
                    </div>
                    <Meter value={(100 * (a.points.balance ?? 0)) / a.targetPoints} />
                    <small>
                        {t('Mục tiêu', 'Goal')} · {num(a.targetPoints)} pts · {source[a.points.balanceSource] ?? '—'}
                    </small>
                    <div className="row wrap">
                        <Monitor size={16} /> {a.sessions.desktop?.hasStorageState ? t('Đã lưu', 'Saved') : '—'}{' '}
                        <Smartphone size={16} /> {a.sessions.mobile?.hasStorageState ? t('Đã lưu', 'Saved') : '—'}{' '}
                        <Flame size={16} />
                        {num(a.points.streakDays)} · {a.resolvedRegion || '—'}
                    </div>
                    <small>
                        {t('Đồng bộ thành công', 'Last sync')} · {date(a.points.syncedAt)}
                        <br />
                        {t('Lần thử', 'Last attempt')} · {date(a.points.lastAttemptAt)}
                    </small>
                    <Chart title={t('Điểm kiếm được', 'Points earned')} points={series(h, 30, a.email)} height={152} />
                    {!p.private && a.notes && <p>{a.notes}</p>}
                    <div className="row wrap">
                        <Image size={16} />
                        {t('Ảnh bìa', 'Cover')}
                        {['violet', 'rose', 'teal', 'blue'].map(c => (
                            <button
                                key={c}
                                className={'swatch ' + c}
                                aria-label={c}
                                aria-pressed={p.covers[a.index] === c}
                                onClick={() => set({ covers: { ...p.covers, [a.index]: c } })}
                            />
                        ))}
                    </div>
                    {!d.readOnly && (
                        <div className="row wrap">
                            {!p.private && (
                                <Button onClick={() => toggle(true)}>
                                    <Pencil />
                                    {t('Sửa', 'Edit')}
                                </Button>
                            )}
                            <Button disabled={busy || working} onClick={() => sync(a.email)}>
                                <RefreshCw />
                                {t('Đồng bộ', 'Sync')}
                            </Button>
                            <Button disabled={working || busy} onClick={regen}>
                                <RotateCw />
                                {t('Tạo lại phiên', 'Regenerate')}
                            </Button>
                            <Button
                                variant="primary"
                                onClick={() => {
                                    sessionStorage.setItem('sakura-slot', String(a.index))
                                    close()
                                    go('runner')
                                }}
                            >
                                <Radio />
                                {t('Theo dõi', 'Monitor')}
                            </Button>
                        </div>
                    )}
                </>
            )}
            {error && <p role="alert">{error}</p>}
        </Modal>
    )
}
export function Accounts({ ctx, mini = false }: { ctx: Context; mini?: boolean }) {
    const { d, t, h } = ctx,
        prefs = usePrefs()
    const [q, search] = useState(''),
        [grid, view] = useState(!mini),
        [filter, select] = useState('all'),
        [index, detail] = useState(() => (mini ? 0 : Number(sessionStorage.getItem('find-account'))))
    const [sorting, sort] = useState<SortingState>([])
    const data = useMemo(
        () =>
            d.accounts.filter(
                a =>
                    (filter === 'all' || (filter === 'ready') === (a.sessions.bothReady && !a.points.stale)) &&
                    ((prefs.private ? '' : a.email) + ' ' + accountName(a)).toLowerCase().includes(q.toLowerCase())
            ),
        [d, filter, q, prefs]
    )
    const cols: ColumnDef<Account>[] = [
        { header: t('Tài khoản', 'Account'), accessorFn: accountName, cell: i => <Identity a={i.row.original} /> },
        {
            header: t('Số dư', 'Balance'),
            accessorFn: a => a.points.balance,
            cell: i => (
                <b>
                    {num(i.row.original.points.balance)} <small className="inline">pts</small>
                </b>
            )
        },
        {
            header: t('Chuỗi ngày', 'Streak'),
            accessorFn: a => a.points.streakDays,
            cell: i => (
                <span className="row flame">
                    <Flame size={15} />
                    {num(i.row.original.points.streakDays)}
                </span>
            )
        },
        {
            header: t('Trạng thái', 'Status'),
            accessorFn: a => a.sessions.bothReady,
            cell: i => <State a={i.row.original} t={t} />
        }
    ]
    const table = useReactTable({
        data,
        columns: cols,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
        onSortingChange: sort,
        state: { sorting }
    })
    useEffect(() => {
        if (!mini) sessionStorage.removeItem('find-account')
    }, [mini])
    const current = d.accounts.find(a => a.index === index)
    return (
        <>
            {!mini && (
                <div className="toolbar">
                    <input
                        placeholder={t('Tìm tài khoản…', 'Search accounts…')}
                        value={q}
                        onChange={e => search(e.target.value)}
                    />
                    <select value={filter} onChange={e => select(e.target.value)}>
                        <option value="all">{t('Tất cả trạng thái', 'All statuses')}</option>
                        <option value="ready">{t('Đủ phiên', 'Ready')}</option>
                        <option value="check">{t('Cần chú ý', 'Needs attention')}</option>
                    </select>
                    <select
                        value={sorting[0]?.id || ''}
                        onChange={e => sort(e.target.value ? [{ id: e.target.value, desc: true }] : [])}
                    >
                        <option value="">{t('Sắp xếp', 'Sort')}</option>
                        {table.getAllColumns().map(c => (
                            <option key={c.id} value={c.id}>
                                {String(c.columnDef.header)} ↓
                            </option>
                        ))}
                    </select>
                    <Icon title={t('Đổi bố cục', 'Switch layout')} onClick={() => view(!grid)}>
                        {grid ? <List /> : <LayoutGrid />}
                    </Icon>
                </div>
            )}
            {!data.length ? (
                <Empty />
            ) : grid ? (
                <div className="cards">
                    {table.getRowModel().rows.map(({ original: a }) => (
                        <button className="card account" key={a.index} onClick={() => detail(a.index)}>
                            <div
                                className={
                                    'cover ' +
                                    (prefs.covers[a.index] || ['violet', 'rose', 'teal', 'blue'][(a.index - 1) % 4])
                                }
                            >
                                <span>
                                    {a.resolvedRegion ?? '—'} · Lv. {a.points.level ?? '—'}
                                </span>
                            </div>
                            <Identity a={a} />
                            <div className="row between">
                                <h2>{num(a.points.balance)} pts</h2>
                                <Spark
                                    values={series(h, 30, a.email, 'balance').flatMap(p =>
                                        p.value == null ? [] : [p.value]
                                    )}
                                />
                            </div>
                            <Meter value={((a.points.balance ?? 0) * 100) / a.targetPoints} />
                            <small>
                                {a.goalTitle ?? t('Mục tiêu', 'Goal')} · {num(a.targetPoints)} pts
                            </small>
                            <div className="row between">
                                <State a={a} t={t} />
                                <span className="row flame">
                                    <Flame size={16} />
                                    {num(a.points.streakDays)}
                                </span>
                            </div>
                        </button>
                    ))}
                </div>
            ) : (
                <div className={mini ? 'scroll' : 'scroll card'}>
                    <table>
                        <thead>
                            {table.getHeaderGroups().map(group => (
                                <tr key={group.id}>
                                    {group.headers.map(header => (
                                        <th key={header.id}>
                                            <button className="row" onClick={header.column.getToggleSortingHandler()}>
                                                {String(header.column.columnDef.header)}
                                                {!mini && <ArrowUpDown size={13} />}
                                            </button>
                                        </th>
                                    ))}
                                </tr>
                            ))}
                        </thead>
                        <tbody>
                            {table
                                .getRowModel()
                                .rows.slice(0, mini ? 4 : undefined)
                                .map(r => (
                                    <tr
                                        key={r.id}
                                        tabIndex={0}
                                        onClick={() => detail(r.original.index)}
                                        onKeyDown={e => {
                                            if (e.key === 'Enter') detail(r.original.index)
                                        }}
                                    >
                                        {r.getVisibleCells().map(c => (
                                            <td key={c.id}>{flexRender(c.column.columnDef.cell, c.getContext())}</td>
                                        ))}
                                    </tr>
                                ))}
                        </tbody>
                    </table>
                </div>
            )}
            {current && <Detail key={String(prefs.private)} ctx={ctx} a={current} close={() => detail(0)} />}
        </>
    )
}
