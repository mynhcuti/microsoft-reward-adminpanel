import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
    Bell,
    Send,
    MessagesSquare,
    Radio,
    SlidersHorizontal,
    History,
    RefreshCw,
    CheckCircle2,
    XCircle,
    Search,
    ShieldCheck
} from 'lucide-react'
import { type Context, api, date, usePrefs } from './data'
import { Button, Icon, Labeled, Modal } from './ui'

type Key = 'telegram' | 'discord' | 'ntfy'
type EventName = 'summary' | 'session' | 'voucher' | 'logs'
export type Channel = {
    key: Key
    enabled: boolean
    ready: boolean
    configured: string[]
    locked: string[]
    custom: boolean
    events: EventName[]
    revision: string
}
type Receipt = { id: number; channel: Key; event: EventName | 'test'; at: number; ok: boolean; code: number }
const names = { telegram: 'Telegram', discord: 'Discord', ntfy: 'ntfy' }
const icons = { telegram: Send, discord: MessagesSquare, ntfy: Radio }
const choices: EventName[] = ['summary', 'session', 'voucher', 'logs']
function eventLabels(t: Context['t']) {
    return {
        summary: t('Tổng điểm cuối phiên', 'Run summary'),
        session: t('Phiên đăng nhập cần kiểm tra', 'Sign-in needs attention'),
        voucher: t('Voucher sắp hết hạn', 'Expiring vouchers'),
        logs: t('Nhật ký theo bộ lọc', 'Filtered logs'),
        test: t('Gửi thử', 'Test message')
    }
}
function Edit({
    ctx,
    channel: c,
    close,
    reload,
    refreshHistory
}: {
    ctx: Context
    channel: Channel
    close: () => void
    reload: () => void
    refreshHistory: () => void
}) {
    const { t, notify } = ctx
    const key = c.key,
        labels = eventLabels(t),
        locked = (field: string) => c.locked.includes(field)
    const [enabled, enable] = useState(c.enabled),
        [events, choose] = useState(c.events)
    const [fields, update] = useState<Record<string, string>>({}),
        [clearToken, clear] = useState(false)
    const [chats, discover] = useState<{ id: string; type: string }[]>([]),
        [busy, work] = useState('')
    const [result, message] = useState<{ ok: boolean; text: string }>()
    const body = { key, fields, clearToken, enabled, events, revision: c.revision }
    function setField(field: string, value: string) {
        update(f => ({ ...f, [field]: value }))
        if (field === 'botToken') discover([])
        message(undefined)
    }
    function input(field: string, name: string, secret = true, example = '') {
        return (
            <Labeled title={name + (locked(field) ? ' · .env' : '')}>
                <input
                    type={secret ? 'password' : 'text'}
                    autoComplete={secret ? 'new-password' : 'off'}
                    spellCheck={false}
                    name={field}
                    maxLength={1024}
                    disabled={locked(field) || !!busy || (field === 'token' && clearToken)}
                    placeholder={
                        c.configured.includes(field)
                            ? t('Đã lưu · để trống để giữ nguyên', 'Saved · leave blank to keep')
                            : example
                    }
                    value={fields[field] ?? ''}
                    onChange={e => setField(field, e.target.value)}
                />
            </Labeled>
        )
    }
    async function submit(action: 'channel' | 'chats' | 'test') {
        if (busy) return
        work(action)
        message(undefined)
        try {
            if (action === 'chats') {
                const response = await api<{ chats: { id: string; type: string }[] }>('manage/chats', 'POST', {
                    key,
                    fields: { botToken: fields.botToken }
                })
                discover(response.chats)
                if (response.chats.length === 1) setField('chatId', response.chats[0].id)
                if (!response.chats.length)
                    message({
                        ok: false,
                        text: t(
                            'Chưa thấy tin nhắn. Hãy gửi /start cho bot rồi thử lại.',
                            'No recent chats. Send /start to the bot and retry.'
                        )
                    })
                else
                    message({
                        ok: true,
                        text:
                            response.chats.length === 1
                                ? t('Đã điền Chat ID. Kiểm tra trước khi lưu.', 'Chat ID filled. Review before saving.')
                                : t('Chọn cuộc trò chuyện bên dưới.', 'Choose a chat below.')
                    })
            } else if (action === 'test') {
                const r = await api<{ ok: boolean; code: number }>('manage/test', 'POST', body)
                message({
                    ok: r.ok,
                    text: r.ok
                        ? t('Dịch vụ đã nhận tin nhắn thử.', 'Test message accepted.')
                        : t(
                              'Gửi thất bại. Kiểm tra kết nối và thông tin kênh.',
                              'Delivery failed. Check connection and credentials.'
                          ) + (r.code ? ' HTTP ' + r.code : '')
                })
                refreshHistory()
            } else {
                await api('manage/channel', 'POST', body)
                reload()
                close()
                notify(t('Đã lưu kênh ', 'Saved ') + names[key])
            }
        } catch (e) {
            message({ ok: false, text: (e as Error).message })
            if (action === 'channel') reload()
        } finally {
            work('')
        }
    }
    return (
        <Modal title={names[key]} close={close}>
            <form
                className="stack"
                autoComplete="off"
                onSubmit={e => {
                    e.preventDefault()
                    void submit('channel')
                }}
            >
                <label className="row between">
                    <b>{t('Bật thông báo', 'Enable notifications')}</b>
                    <input
                        type="checkbox"
                        name="enabled"
                        checked={enabled}
                        disabled={locked('enabled') || !!busy}
                        onChange={e => enable(e.target.checked)}
                    />
                </label>
                {key === 'telegram' ? (
                    <>
                        <small>
                            {t(
                                'Tạo bot với @BotFather rồi gửi /start cho bot từ cuộc trò chuyện muốn nhận tin.',
                                'Create a bot with @BotFather and send it /start from your chat.'
                            )}
                        </small>
                        {input('botToken', 'Bot Token', true, '123456789:…')}
                        {input('chatId', 'Chat ID', false, '123456789')}
                        {!locked('chatId') && (
                            <Button disabled={!!busy} onClick={() => submit('chats')}>
                                <Search />
                                {busy === 'chats' ? '…' : t('Tìm Chat ID', 'Find Chat ID')}
                            </Button>
                        )}
                        {chats.length > 1 && (
                            <Labeled title={t('Cuộc trò chuyện gần đây', 'Recent chats')}>
                                <select value={fields.chatId ?? ''} onChange={e => setField('chatId', e.target.value)}>
                                    <option value="">—</option>
                                    {chats.map(chat => (
                                        <option key={chat.id} value={chat.id}>
                                            {chat.type} · {chat.id}
                                        </option>
                                    ))}
                                </select>
                            </Labeled>
                        )}
                    </>
                ) : key === 'discord' ? (
                    <>
                        <small>
                            {t(
                                'Sao chép URL webhook trong Cài đặt máy chủ → Tích hợp → Webhooks của Discord.',
                                'Copy the webhook URL from Discord Server Settings → Integrations → Webhooks.'
                            )}
                        </small>
                        {input('url', 'Webhook URL', true, 'https://discord.com/api/webhooks/…')}
                    </>
                ) : (
                    <>
                        <small>
                            {c.custom
                                ? t(
                                      'Dùng máy chủ ntfy riêng đã đặt trên máy chủ Admin.',
                                      'Using the custom ntfy host configured on the server.'
                                  )
                                : t(
                                      'Đăng ký cùng topic trên ntfy.sh. Dùng tên dài, ngẫu nhiên và giữ kín.',
                                      'Subscribe to the same topic on ntfy.sh. Keep its long random name private.'
                                  )}
                        </small>
                        {input('topic', 'Topic', true, t('Tên topic', 'Topic name'))}
                        {input('token', t('Token truy cập (tùy chọn)', 'Access token (optional)'))}
                        {c.configured.includes('token') && !locked('token') && (
                            <label className="row">
                                <input
                                    type="checkbox"
                                    checked={clearToken}
                                    disabled={!!busy}
                                    onChange={e => {
                                        clear(e.target.checked)
                                        setField('token', '')
                                    }}
                                />
                                {t('Xóa token đã lưu', 'Clear saved token')}
                            </label>
                        )}
                    </>
                )}
                <div className="inset stack">
                    <b>{t('Sự kiện nhận qua kênh này', 'Events for this channel')}</b>
                    {choices.map(e => (
                        <label className="row" key={e}>
                            <input
                                name={e}
                                type="checkbox"
                                disabled={!!busy}
                                checked={events.includes(e)}
                                onChange={v =>
                                    choose(v.target.checked ? [...events, e] : events.filter(item => item !== e))
                                }
                            />
                            {labels[e]}
                        </label>
                    ))}
                    {events.includes('logs') && (
                        <small className="channel-warning">
                            {t(
                                'Log có thể chứa email tài khoản và tạo nhiều tin nhắn.',
                                'Logs may include account emails and generate many messages.'
                            )}
                        </small>
                    )}
                </div>
                <small>
                    {t(
                        'Gửi thử dùng thông tin đang nhập, kể cả khi kênh đang tắt. Lưu kênh sẽ ghi vào config.json trên máy chủ.',
                        'Tests use the form values even if disabled. Saving writes to config.json on the server.'
                    )}
                </small>
                {!!c.locked.length && (
                    <small className="row">
                        <ShieldCheck size={16} />
                        {t(
                            'Các mục bị khóa do biến môi trường quản lý.',
                            'Locked fields are managed by environment variables.'
                        )}
                    </small>
                )}
                {result && (
                    <div className={'channel-response ' + (result.ok ? '' : 'failed')} role="status">
                        {result.text}
                    </div>
                )}
                <div className="row between wrap">
                    <Button disabled={!!busy} onClick={() => submit('test')}>
                        <Send />
                        {busy === 'test' ? '…' : t('Gửi thông báo thử', 'Send test')}
                    </Button>
                    <Button type="submit" disabled={!!busy || (enabled && !events.length)} variant="primary">
                        {busy === 'channel' ? '…' : t('Lưu kênh', 'Save channel')}
                    </Button>
                </div>
            </form>
        </Modal>
    )
}
export function Channels({ ctx, channels, reload }: { ctx: Context; channels: Channel[]; reload: () => void }) {
    const { d, t } = ctx,
        privacy = usePrefs(s => s.private),
        [active, open] = useState<Channel>(),
        [expanded, show] = useState(false)
    const labels = eventLabels(t)
    const history = useQuery({
        queryKey: ['deliveries'],
        queryFn: () => api<{ history: Receipt[] }>('manage/deliveries'),
        refetchInterval: expanded ? 15000 : false
    })
    const rows = history.data?.history ?? []
    return (
        <section className="card stack">
            <div className="row between wrap">
                <h2>
                    <Bell />
                    {t('Kênh thông báo', 'Notification channels')}
                </h2>
                <span className="chip">
                    {channels.filter(c => c.ready && c.enabled).length} / {channels.length} {t('đang bật', 'enabled')}
                </span>
            </div>
            <small>
                {t(
                    'Chọn kênh và sự kiện cho các phiên chạy qua Admin. Cảnh báo voucher được kiểm tra sau đồng bộ và mỗi giờ.',
                    'Choose events for Admin runs. Voucher expiry is checked after sync and hourly.'
                )}
            </small>
            <div className="channel-grid">
                {channels.map(c => {
                    const I = icons[c.key]
                    return (
                        <div className="inset stack" key={c.key} data-channel={c.key}>
                            <div className="row between wrap">
                                <b className="row">
                                    <I size={18} />
                                    {names[c.key]}
                                </b>
                                <span className={'badge ' + (c.enabled && c.ready ? 'good' : '')}>
                                    {!c.ready
                                        ? t('Chưa cấu hình', 'Not configured')
                                        : c.enabled
                                          ? t('Đang bật', 'Enabled')
                                          : t('Đang tắt', 'Disabled')}
                                </span>
                            </div>
                            <small>
                                {c.ready
                                    ? c.events.map(e => labels[e]).join(' · ') || '—'
                                    : {
                                          telegram: 'Bot Token · Chat ID',
                                          discord: 'Webhook URL',
                                          ntfy: 'Topic · Token'
                                      }[c.key]}
                            </small>
                            <Button disabled={d.readOnly || privacy} onClick={() => open(c)}>
                                <SlidersHorizontal />
                                {t('Cấu hình', 'Configure')}
                            </Button>
                        </div>
                    )
                })}
            </div>
            <div className="row between wrap">
                <Button onClick={() => show(!expanded)} aria-expanded={expanded}>
                    <History />
                    {t('Lịch sử gửi', 'Delivery history')} · {rows.length}
                </Button>
                <Icon title={t('Tải lại lịch sử', 'Refresh history')} onClick={() => history.refetch()}>
                    <RefreshCw />
                </Icon>
            </div>
            {history.isError && (
                <small role="alert">{t('Không thể đọc lịch sử gửi.', 'Could not load delivery history.')}</small>
            )}
            {expanded && (
                <div className="channel-history">
                    {!rows.length && <small>{t('Chưa có lượt gửi nào.', 'No deliveries yet.')}</small>}
                    {rows.map(r => (
                        <div className="row between wrap" key={r.id}>
                            <div>
                                <b>
                                    {names[r.channel]} · {labels[r.event]}
                                </b>
                                <small>{date(r.at)}</small>
                            </div>
                            <span className={'badge ' + (r.ok ? 'good' : 'warn')}>
                                {r.ok ? <CheckCircle2 /> : <XCircle />}
                                {r.ok ? t('Đã gửi', 'Sent') : t('Thất bại', 'Failed')}
                                {r.code ? ' · ' + r.code : ''}
                            </span>
                        </div>
                    ))}
                </div>
            )}
            {active && !privacy && !d.readOnly && (
                <Edit
                    ctx={ctx}
                    channel={active}
                    close={() => open(undefined)}
                    reload={reload}
                    refreshHistory={() => history.refetch()}
                />
            )}
        </section>
    )
}
