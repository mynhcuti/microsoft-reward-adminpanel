import { Channels, type Channel } from './Channels'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ShieldCheck, HardDrive, Palette, RotateCcw, Download } from 'lucide-react'
import { type Context, defaults, set, usePrefs, api, refresh, date } from './data'
import { Labeled, Button, Modal } from './ui'
type Manage = { backups: { id: string; date: string }[]; channels: Channel[] }
type Access = { sessions: number; local: boolean; expires: number }
export function Settings({ ctx, install }: { ctx: Context; install?: () => void }) {
    const { d, t, notify } = ctx,
        prefs = usePrefs(),
        [draft, update] = useState({ ...prefs }),
        [busy, working] = useState(false),
        [preview, review] = useState(false)
    const management = useQuery({ queryKey: ['manage'], queryFn: () => api<Manage>('manage') })
    const access = useQuery({ queryKey: ['access'], queryFn: () => api<Access>('access') })
    const data = management.data,
        info = access.data
    async function action(path: string, body: unknown = {}) {
        working(true)
        try {
            await api(path, 'POST', body)
            await Promise.all([management.refetch(), access.refetch(), refresh()])
            notify(t('Đã cập nhật', 'Updated'))
            return true
        } catch (e) {
            notify((e as Error).message)
            return false
        } finally {
            working(false)
        }
    }
    const names = {
        theme: t('Giao diện', 'Theme'),
        lang: t('Ngôn ngữ', 'Language'),
        zone: t('Múi giờ', 'Time zone'),
        currency: t('Tiền tệ', 'Currency'),
        rate: t('Tỷ giá', 'Exchange rate'),
        accent: t('Màu nhấn', 'Accent')
    }
    const keys = Object.keys(names) as (keyof typeof names)[]
    const valid = draft.currency === 'VND' || (Number.isFinite(draft.rate) && draft.rate > 0)
    return (
        <div className="stack">
            <div className="duo panels">
                <section className="card stack">
                    <h2>
                        <Palette />
                        {t('Cá nhân hóa', 'Appearance')}
                    </h2>
                    <Labeled title={names.theme}>
                        <select value={draft.theme} onChange={e => update({ ...draft, theme: e.target.value })}>
                            {['dark', 'light', 'amoled', 'sakura'].map(v => (
                                <option key={v}>{v}</option>
                            ))}
                        </select>
                    </Labeled>
                    <div className="row">
                        {names.accent}
                        <input
                            type="color"
                            value={draft.accent || '#9985ff'}
                            onChange={e => update({ ...draft, accent: e.target.value })}
                        />
                        <IconReset reset={() => update({ ...draft, accent: '' })} />
                    </div>
                    <div className="duo">
                        <Labeled title={names.lang}>
                            <select value={draft.lang} onChange={e => update({ ...draft, lang: e.target.value })}>
                                <option value="vi">Tiếng Việt</option>
                                <option value="en">English</option>
                            </select>
                        </Labeled>
                        <Labeled title={names.currency}>
                            <select
                                value={draft.currency}
                                onChange={e => update({ ...draft, currency: e.target.value, rate: 0 })}
                            >
                                {['VND', 'USD', 'EUR', 'JPY'].map(v => (
                                    <option key={v}>{v}</option>
                                ))}
                            </select>
                        </Labeled>
                    </div>
                    {draft.currency !== 'VND' && (
                        <Labeled title={'1 ' + draft.currency + ' = ? VND'}>
                            <input
                                type="number"
                                min="0.01"
                                step="any"
                                value={draft.rate || ''}
                                onChange={e => update({ ...draft, rate: Number(e.target.value) })}
                            />
                        </Labeled>
                    )}
                    <Labeled title={names.zone}>
                        <select value={draft.zone} onChange={e => update({ ...draft, zone: e.target.value })}>
                            {Array.from(
                                new Set(['Asia/Ho_Chi_Minh', 'UTC', ...Intl.supportedValuesOf('timeZone')])
                            ).map(v => (
                                <option key={v}>{v}</option>
                            ))}
                        </select>
                    </Labeled>
                    <div className="row wrap">
                        <Button onClick={() => update({ ...defaults })}>
                            <RotateCcw />
                            {t('Mặc định', 'Defaults')}
                        </Button>
                        <Button disabled={!valid} variant="primary" onClick={() => review(true)}>
                            {t('Xem trước và lưu', 'Review & save')}
                        </Button>
                    </div>
                    {install && (
                        <Button onClick={install}>
                            <Download />
                            {t('Cài ứng dụng', 'Install app')}
                        </Button>
                    )}
                </section>
                <section className="card stack">
                    <h2>
                        <ShieldCheck />
                        {t('Quyền truy cập', 'Access')}
                    </h2>
                    {info && (
                        <>
                            <b>
                                {info.local ? 'Local' : 'Remote'} · {d.readOnly ? t('Chỉ đọc', 'Read only') : 'Admin'}
                            </b>
                            <p>
                                {t('Phiên Admin', 'Admin sessions')} · {info.sessions}
                            </p>
                            <small>
                                {t('Hết hạn', 'Expires')} · {date(info.expires)}
                            </small>
                            <Button
                                disabled={busy || d.readOnly || info.sessions < 2}
                                onClick={() => {
                                    if (confirm(t('Đăng xuất các phiên Admin khác?', 'Sign out other Admin sessions?')))
                                        void action('revoke')
                                }}
                            >
                                {t('Đăng xuất các phiên khác', 'Revoke other sessions')}
                            </Button>
                        </>
                    )}
                    <hr />
                    <small>
                        {t(
                            'Chế độ riêng tư ẩn thông tin tài khoản và khóa phần cấu hình kênh khi chia sẻ màn hình.',
                            'Privacy mode hides account information and locks channel setup when sharing your screen.'
                        )}
                    </small>
                    {(management.isError || access.isError) && (
                        <p role="alert">{t('Không lấy được cấu hình', 'Could not read configuration')}</p>
                    )}
                </section>
            </div>
            {data &&
                (data.channels.every(c => Array.isArray(c.events)) ? (
                    <Channels ctx={ctx} channels={data.channels} reload={() => management.refetch()} />
                ) : (
                    <section className="card stack">
                        <h2>{t('Kênh thông báo', 'Notification channels')}</h2>
                        <p role="status">
                            {t(
                                'Máy chủ Admin đang chạy bản cũ. Khi phiên chạy kết thúc, hãy khởi động lại Admin rồi tải lại trang để cấu hình kênh.',
                                'The Admin server is running an earlier version. Once the current run ends, restart Admin and reload this page to manage channels.'
                            )}
                        </p>
                    </section>
                ))}
            <section className="card stack">
                <div className="row between wrap">
                    <h2>
                        <HardDrive />
                        {t('Sao lưu và phục hồi', 'Backup & recovery')}
                    </h2>
                    <Button disabled={d.readOnly || busy} onClick={() => action('manage/backup')}>
                        {t('Tạo bản sao lưu', 'Create backup')}
                    </Button>
                </div>
                <small>
                    {t(
                        'Bản sao nằm trong config/backups trên máy chủ. Khôi phục chỉ thay voucher, ghi chú và dữ liệu điểm. Hệ thống sao lưu hiện trạng trước khi thay thế.',
                        'Backups stay under config/backups. Restore replaces vouchers, notes and point snapshots after a safety backup.'
                    )}
                </small>
                {!data?.backups.length && <small>{t('Chưa có bản sao kho Admin', 'No Admin store backup yet')}</small>}
                {data?.backups.map(b => (
                    <div className="row between" key={b.id}>
                        {date(b.date)}
                        <Button
                            disabled={d.readOnly || busy}
                            onClick={() => {
                                if (
                                    confirm(
                                        t(
                                            'Thay dữ liệu Admin bằng bản sao ngày ',
                                            'Replace Admin data with backup from '
                                        ) +
                                            date(b.date) +
                                            '?'
                                    )
                                )
                                    void action('manage/restore', { id: b.id })
                            }}
                        >
                            {t('Khôi phục', 'Restore')}
                        </Button>
                    </div>
                ))}
            </section>
            {preview && (
                <Modal title={t('Xác nhận thay đổi', 'Review changes')} close={() => review(false)}>
                    {keys.map(key => (
                        <div className="row between" key={key}>
                            <small>{names[key]}</small>
                            <b>
                                {prefs[key] !== draft[key] && String(prefs[key] || '—') + ' → '}
                                {String(draft[key] || '—')}
                            </b>
                        </div>
                    ))}
                    <Button
                        variant="primary"
                        disabled={busy}
                        onClick={async () => {
                            set(Object.fromEntries(keys.map(k => [k, draft[k]])))
                            review(false)
                            notify(t('Đã lưu cài đặt', 'Settings saved'))
                        }}
                    >
                        {t('Lưu thay đổi', 'Save changes')}
                    </Button>
                </Modal>
            )}
        </div>
    )
}
function IconReset({ reset }: { reset: () => void }) {
    return (
        <Button aria-label="Reset" onClick={reset}>
            <RotateCcw />
        </Button>
    )
}
