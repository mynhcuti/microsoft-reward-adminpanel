import { useEffect, useState, useCallback } from 'react'
import { Check, Copy, Download, ExternalLink, Eye, Gift, List, Plus, Ticket, Trash2, LayoutGrid } from 'lucide-react'
import { motion } from 'motion/react'
import {
    type Voucher,
    type Context,
    api,
    date,
    money,
    num,
    label,
    status,
    voucherState,
    refresh,
    usePrefs,
    accountName
} from './data'
import { Modal, Labeled, Empty, Button, Icon } from './ui'
type Secret = { credentials?: { label: string; value: string }[]; code?: string; pin?: string; redeemUrl?: string }
function Reveal({ id, ctx, close }: { id: string; ctx: Context; close: () => void }) {
    const { t, notify } = ctx
    const [details, show] = useState<Secret>(),
        [error, err] = useState('')
    useEffect(() => {
        let live = true
        api<Secret>('vouchers/' + encodeURIComponent(id) + '/reveal', 'POST', {})
            .then(d => {
                if (live) show(d)
            })
            .catch(e => err(e.message))
        const hide = () => {
                if (document.hidden) close()
            },
            timer = setTimeout(close, 60000)
        document.addEventListener('visibilitychange', hide)
        return () => {
            live = false
            clearTimeout(timer)
            document.removeEventListener('visibilitychange', hide)
        }
    }, [id, close])
    const values = new Map<string, string>()
    for (const c of details?.credentials ?? []) if (c.value) values.set(c.value, c.label)
    if (details?.code) values.set(details.code, t('Mã quà', 'Gift code'))
    if (details?.pin) values.set(details.pin, 'PIN')
    if (details?.redeemUrl) values.set(details.redeemUrl, t('Liên kết', 'Link'))
    return (
        <Modal title={t('Thông tin đổi quà', 'Redemption details')} close={close}>
            <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                id="voucherSecret"
                className="stack"
            >
                {error ||
                    (!details
                        ? '…'
                        : !values.size
                          ? t('Chưa có mã', 'No code yet')
                          : Array.from(values, ([value, name]) => (
                                <div key={value}>
                                    <small>{name}</small>
                                    <div className="row between">
                                        <code>{value}</code>
                                        <Icon
                                            title={t('Sao chép', 'Copy')}
                                            onClick={async () => {
                                                try {
                                                    await navigator.clipboard.writeText(value)
                                                    notify(t('Đã sao chép', 'Copied'))
                                                } catch {
                                                    notify(t('Không thể sao chép', 'Cannot copy'))
                                                }
                                            }}
                                        >
                                            <Copy />
                                        </Icon>
                                        {/^https:\/\//i.test(value) && (
                                            <a href={value} target="_blank" rel="noreferrer">
                                                <ExternalLink size={18} />
                                            </a>
                                        )}
                                    </div>
                                </div>
                            )))}
            </motion.div>
            <small>{t('Tự ẩn sau 60 giây hoặc khi chuyển tab.', 'Hides in 60 seconds or when switching tabs.')}</small>
        </Modal>
    )
}
export function Vault({ ctx, mini = false }: { ctx: Context; mini?: boolean }) {
    const { t, d, notify } = ctx,
        p = usePrefs()
    const [q, search] = useState(() => (mini ? '' : sessionStorage.getItem('find-voucher') || '')),
        [filter, select] = useState('all'),
        [acc, account] = useState(''),
        [page, turn] = useState(0),
        [grid, display] = useState(true),
        [reveal, open] = useState(''),
        [adding, add] = useState(false),
        [busy, working] = useState(false),
        [error, err] = useState('')
    useEffect(() => {
        if (!mini) sessionStorage.removeItem('find-voucher')
    }, [mini])
    const hide = useCallback(() => open(''), [])
    const filtered = d.vouchers.filter(
        v =>
            (!acc || v.accountEmail === acc) &&
            (filter === 'all' || voucherState(v) === filter) &&
            [v.brand, v.title, v.valueLabel, label(v.accountEmail, d.accounts)]
                .join(' ')
                .toLowerCase()
                .includes(q.toLowerCase())
    )
    const pages = Math.ceil(filtered.length / 36),
        current = Math.min(page, Math.max(0, pages - 1))
    const shown = mini ? filtered.slice(0, 3) : filtered.slice(current * 36, current * 36 + 36)
    const write = async (v: Voucher, remove = false) => {
        if (remove && !confirm(t('Xóa voucher này?', 'Delete this voucher?'))) return
        working(true)
        try {
            const result = await api<{ undo?: string }>(
                'vouchers/' + encodeURIComponent(v.id),
                remove ? 'DELETE' : 'PATCH',
                remove ? undefined : { status: v.status === 'used' ? 'available' : 'used' },
                v.revision
            )
            await refresh()
            notify(
                remove ? t('Đã xóa voucher', 'Voucher deleted') : t('Đã cập nhật', 'Updated'),
                result.undo
                    ? async () => {
                          try {
                              await api('manage/undo', 'POST', { key: result.undo })
                              await refresh()
                              notify(t('Đã khôi phục', 'Restored'))
                          } catch (e) {
                              notify((e as Error).message)
                          }
                      }
                    : undefined
            )
        } catch (e) {
            notify((e as Error).message)
            await refresh()
        } finally {
            working(false)
        }
    }
    const locked = d.readOnly || p.private
    return (
        <>
            {!mini && (
                <div className="toolbar">
                    <input
                        placeholder={t('Tìm thương hiệu…', 'Find a brand…')}
                        value={q}
                        onChange={e => {
                            turn(0)
                            search(e.target.value)
                        }}
                    />
                    <select
                        value={filter}
                        onChange={e => {
                            turn(0)
                            select(e.target.value)
                        }}
                    >
                        <option value="all">{t('Tất cả trạng thái', 'All statuses')}</option>
                        {['available', 'used', 'pending', 'expired'].map(s => (
                            <option key={s} value={s}>
                                {status(s, t)}
                            </option>
                        ))}
                    </select>
                    <select
                        value={acc}
                        onChange={e => {
                            turn(0)
                            account(e.target.value)
                        }}
                    >
                        <option value="">{t('Mọi tài khoản', 'All accounts')}</option>
                        {d.accounts.map(a => (
                            <option key={a.index} value={a.email}>
                                {accountName(a)}
                            </option>
                        ))}
                    </select>
                    <Icon title={t('Đổi bố cục', 'Change layout')} onClick={() => display(!grid)}>
                        {grid ? <List /> : <LayoutGrid />}
                    </Icon>
                    {!p.private && (
                        <Icon
                            title={t('Xuất JSON đã ẩn mã', 'Export masked JSON')}
                            onClick={() => {
                                const a = document.createElement('a')
                                a.href = URL.createObjectURL(
                                    new Blob([JSON.stringify(filtered, null, 2)], { type: 'application/json' })
                                )
                                a.download = 'vouchers.json'
                                a.click()
                                setTimeout(() => URL.revokeObjectURL(a.href), 10000)
                            }}
                        >
                            <Download />
                        </Icon>
                    )}
                    {!locked && (
                        <Button
                            variant="primary"
                            disabled={!d.accounts.length}
                            onClick={() => {
                                add(true)
                                err('')
                            }}
                        >
                            <Plus />
                            {t('Thêm voucher', 'Add voucher')}
                        </Button>
                    )}
                </div>
            )}
            {!mini && pages > 1 && (
                <div className="voucher-pages row">
                    <Button disabled={!current} onClick={() => turn(current - 1)}>
                        ←
                    </Button>
                    {current + 1} / {pages}
                    <Button disabled={current + 1 >= pages} onClick={() => turn(current + 1)}>
                        →
                    </Button>
                </div>
            )}
            <div
                id={mini ? 'recentVouchersGrid' : 'vouchersVaultContainer'}
                className={mini ? 'recent' : grid ? 'cards' : 'stack'}
            >
                {!shown.length && <Empty>{t('Chưa có voucher phù hợp', 'No matching vouchers')}</Empty>}
                {shown.map((v, i) => {
                    const s = voucherState(v),
                        soon = v.expiresAt && s === 'available' && Date.parse(v.expiresAt) - Date.now() < 7 * 864e5
                    const color = v.colorTheme || ['violet', 'teal', 'rose', 'blue'][i % 4]
                    return (
                        <article
                            key={v.id}
                            className={
                                'u298 ' +
                                (mini ? 'ticket-mini' : grid ? 'ticket card' : 'ticket-row card') +
                                (s === 'used' ? ' is-used-voucher' : '')
                            }
                        >
                            <div className={'ticket-head ' + color}>
                                <span className="gift">{mini ? <Gift /> : <Ticket />}</span>
                                <div className="clip">
                                    <b>{v.brand || v.title}</b>
                                    <small>
                                        {v.valueLabel || money(v.amountVnd)}
                                        {!mini && ' · ' + num(v.pointsSpent) + ' pts'}
                                    </small>
                                </div>
                                {!mini && <span className={'badge ' + (soon ? 'warn' : '')}>{status(s, t)}</span>}
                            </div>
                            {!mini && (
                                <div className="ticket-info">
                                    <b>{v.title}</b>
                                    <small>
                                        {label(v.accountEmail, d.accounts)} · {date(v.redeemedAt, 'date')}
                                    </small>
                                    <small className={soon ? 'flame' : ''}>
                                        {v.expiresAt
                                            ? t('Hết hạn ', 'Expires ') + date(v.expiresAt, 'date')
                                            : t('Chưa có ngày hết hạn', 'No expiry recorded')}
                                    </small>
                                </div>
                            )}
                            <div className="row actions">
                                {!locked ? (
                                    <>
                                        <Icon
                                            disabled={busy}
                                            title={t('Mở mã', 'Reveal code')}
                                            data-reveal={v.id}
                                            onClick={() => open(v.id)}
                                        >
                                            <Eye />
                                        </Icon>
                                        <Icon
                                            title={
                                                s === 'used' ? t('Chưa dùng', 'Mark unused') : t('Đã dùng', 'Mark used')
                                            }
                                            data-toggle-status={v.id}
                                            disabled={busy}
                                            onClick={() => write(v)}
                                        >
                                            <Check />
                                        </Icon>
                                        {!mini && (
                                            <Icon
                                                disabled={busy}
                                                title={t('Xóa', 'Delete')}
                                                onClick={() => write(v, true)}
                                            >
                                                <Trash2 />
                                            </Icon>
                                        )}
                                    </>
                                ) : (
                                    mini && <small>{status(s, t)}</small>
                                )}
                            </div>
                        </article>
                    )
                })}
            </div>
            {reveal && !locked && <Reveal id={reveal} ctx={ctx} close={hide} />}
            {adding && !locked && (
                <Modal title={t('Thêm voucher', 'Add voucher')} close={() => add(false)}>
                    <form
                        className="stack"
                        onSubmit={async e => {
                            e.preventDefault()
                            const body = Object.fromEntries(new FormData(e.currentTarget))
                            working(true)
                            try {
                                await api('vouchers', 'POST', {
                                    ...body,
                                    amountVnd: Number(body.amountVnd),
                                    pointsSpent: Number(body.pointsSpent),
                                    expiresAt: body.expiresAt ? body.expiresAt + 'T23:59:59' : null
                                })
                                add(false)
                                await refresh()
                                notify(t('Đã thêm', 'Added'))
                            } catch (e) {
                                err((e as Error).message)
                            } finally {
                                working(false)
                            }
                        }}
                    >
                        <Labeled title={t('Tài khoản', 'Account')}>
                            <select name="accountEmail">
                                {d.accounts.map(a => (
                                    <option key={a.index} value={a.email}>
                                        {a.alias}
                                    </option>
                                ))}
                            </select>
                        </Labeled>
                        <Labeled title={t('Thương hiệu', 'Brand')}>
                            <input required name="brand" maxLength={40} />
                        </Labeled>
                        <Labeled title={t('Tên voucher', 'Title')}>
                            <input required name="title" maxLength={120} />
                        </Labeled>
                        <div className="duo">
                            <Labeled title="VND">
                                <input name="amountVnd" min={0} required type="number" />
                            </Labeled>
                            <Labeled title={t('Điểm đổi', 'Spent points')}>
                                <input name="pointsSpent" min={0} required type="number" />
                            </Labeled>
                        </div>
                        <Labeled title={t('Mã voucher', 'Code')}>
                            <input type="password" autoComplete="off" name="code" required />
                        </Labeled>
                        <div className="duo">
                            <Labeled title={t('Hết hạn', 'Expiry')}>
                                <input type="date" name="expiresAt" />
                            </Labeled>
                            <Labeled title={t('Trạng thái', 'Status')}>
                                <select name="status">
                                    {['available', 'used', 'pending'].map(s => (
                                        <option value={s} key={s}>
                                            {status(s, t)}
                                        </option>
                                    ))}
                                </select>
                            </Labeled>
                        </div>
                        <Labeled title={t('Màu thẻ', 'Card color')}>
                            <select name="colorTheme">
                                {['violet', 'emerald', 'rose', 'blue', 'amber'].map(c => (
                                    <option key={c}>{c}</option>
                                ))}
                            </select>
                        </Labeled>
                        {error && <p role="alert">{error}</p>}
                        <Button type="submit" disabled={busy} variant="primary">
                            {t('Lưu', 'Save')}
                        </Button>
                    </form>
                </Modal>
            )}
        </>
    )
}
