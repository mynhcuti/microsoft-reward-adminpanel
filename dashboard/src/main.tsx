import { createRoot } from 'react-dom/client'
import { useEffect, useLayoutEffect, useState } from 'react'
import { useQuery, QueryClientProvider } from '@tanstack/react-query'
import { AnimatePresence, motion, MotionConfig } from 'motion/react'
import {
    LayoutDashboard,
    Users,
    Ticket,
    Radio,
    ChartNoAxesCombined,
    History as HistoryIcon,
    Bell,
    Settings as SettingsIcon,
    PanelLeft,
    Search,
    Eye,
    EyeOff,
    Moon,
    Sun,
    LogOut,
    RefreshCw,
    ChevronRight,
    ArrowRight,
    ShieldCheck,
    X,
    Menu,
    Command,
    WifiOff,
    Flower2
} from 'lucide-react'
import {
    type Dashboard,
    type Run,
    type Page,
    type Context,
    query,
    api,
    refresh,
    trans,
    usePrefs,
    set,
    useInbox,
    alerts,
    accountName
} from './data'
import { Icon, Button, Modal } from './ui'
import { Overview } from './Overview'
import { Accounts } from './Accounts'
import { Vault } from './Vault'
import { Monitor, Mini, connect, live } from './Monitor'
import { Analytics, History, Notifications } from './Insights'
import { Settings } from './Settings'
import '@fontsource-variable/inter'
import '@fontsource/jetbrains-mono/latin-400.css'
import './style.css'

const routes = [
    ['overview', LayoutDashboard, 'Tổng quan', 'Overview'],
    ['accounts', Users, 'Tài khoản', 'Accounts'],
    ['vouchers', Ticket, 'Kho voucher', 'Voucher vault'],
    ['runner', Radio, 'Theo dõi trực tiếp', 'Live monitor'],
    ['analytics', ChartNoAxesCombined, 'Phân tích', 'Analytics'],
    ['history', HistoryIcon, 'Lịch sử', 'History'],
    ['notifications', Bell, 'Thông báo', 'Notifications'],
    ['settings', SettingsIcon, 'Cài đặt', 'Settings']
] as const
const pageFromHash = (): Page => routes.find(r => r[0] === location.hash.slice(1))?.[0] ?? 'overview'
const logo = (
    <div className="brand">
        <img src="/sakura.svg" alt="" />
        <div>
            Rewards <strong>OS</strong>
            <small>SAKURA EDITION</small>
        </div>
    </div>
)
type InstallEvent = Event & { prompt: () => Promise<void> }
let installer: InstallEvent | undefined
window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault()
    installer = e as InstallEvent
    window.dispatchEvent(new Event('installable'))
})
function Login({ done }: { done: () => void }) {
    const t = trans(usePrefs(s => s.lang))
    const [error, err] = useState(''),
        [show, toggle] = useState(false),
        [busy, working] = useState(false)
    return (
        <main className="login">
            <div className="login-panel">
                <section>
                    {logo}
                    <div>
                        <h1>{t('Chào mừng trở lại', 'Welcome back')}</h1>
                        <p>{t('Đăng nhập để mở bảng điều khiển Rewards.', 'Sign in to your Rewards dashboard.')}</p>
                    </div>
                    <form
                        className="stack"
                        id="loginForm"
                        onSubmit={async e => {
                            e.preventDefault()
                            working(true)
                            try {
                                await api('login', 'POST', {
                                    token: String(new FormData(e.currentTarget).get('token')).trim()
                                })
                                done()
                            } catch {
                                err(
                                    t(
                                        'Không đăng nhập được. Hãy kiểm tra mã và kết nối.',
                                        'Check your access token and connection.'
                                    )
                                )
                                working(false)
                            }
                        }}
                    >
                        <label htmlFor="accessToken">{t('Mã đăng nhập Admin', 'Admin access token')}</label>
                        <div className="pass">
                            <input
                                autoFocus
                                required
                                name="token"
                                id="accessToken"
                                autoComplete="current-password"
                                type={show ? 'text' : 'password'}
                                placeholder={t('Nhập mã đăng nhập', 'Enter access token')}
                            />
                            <Icon title={t('Ẩn hoặc hiện mã', 'Show or hide token')} onClick={() => toggle(!show)}>
                                {show ? <EyeOff /> : <Eye />}
                            </Icon>
                        </div>
                        {error && <p role="alert">{error}</p>}
                        <Button type="submit" variant="primary" disabled={busy}>
                            {busy ? '…' : t('Đăng nhập', 'Sign in')}
                            <ArrowRight />
                        </Button>
                    </form>
                    <div className="row hint">
                        <ShieldCheck />
                        <small>
                            {t('Dùng ADMIN_TOKEN hoặc mã trong tệp ', 'Use ADMIN_TOKEN or the key in ')}
                            <code>config/admin-token</code>
                            {t(' trên máy chủ.', ' on the server.')}
                        </small>
                    </div>
                    <button
                        className="link"
                        onClick={() => set({ lang: usePrefs.getState().lang === 'vi' ? 'en' : 'vi' })}
                    >
                        Tiếng Việt / English
                    </button>
                </section>
                <div className="login-art"></div>
            </div>
        </main>
    )
}
function Shell({ d, h, logout, failed }: { d: Dashboard; h: Run[]; logout: () => void; failed: boolean }) {
    const prefs = usePrefs(),
        t = trans(prefs.lang)
    const [selection, advance] = useState(0)
    const [page, navigate] = useState(pageFromHash),
        [drawer, open] = useState(false),
        [palette, command] = useState(false),
        [focus, expand] = useState(false),
        [q, search] = useState(''),
        [busy, work] = useState(false),
        [toast, message] = useState<{ text: string; undo?: () => void }>(),
        [installable, install] = useState(!!installer)
    const read = useInbox(s => s.read),
        connected = live(s => s.connected),
        mini = live(s => s.mini),
        running = live(s => s.status?.state ?? d.runner.state) !== 'idle'
    const unread = alerts(d, h, t).filter(a => !read.includes(a.id)).length
    function notify(text: string, undo?: () => void) {
        message({ text, undo })
    }
    function go(next: Page) {
        if (next === page) advance(n => n + 1)
        location.hash = next
        navigate(next)
        expand(false)
        open(false)
        command(false)
        search('')
        scrollTo(0, 0)
    }
    useEffect(() => {
        if (!toast) return
        const timer = setTimeout(() => message(undefined), toast.undo ? 12500 : 4000)
        return () => clearTimeout(timer)
    }, [toast])
    useEffect(() => connect(), [])
    useEffect(() => {
        const hash = () => {
            navigate(pageFromHash())
            expand(false)
        }
        const key = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                expand(false)
                open(false)
            }
            if (!(e.ctrlKey || e.metaKey)) return
            const k = e.key.toLowerCase()
            if (k === 'k') {
                e.preventDefault()
                command(v => !v)
                search('')
            }
            if (k === 'b') {
                e.preventDefault()
                if (innerWidth <= 900) open(v => !v)
                else set(p => ({ compact: !p.compact }))
            }
            if (k === 'p' && e.shiftKey) {
                e.preventDefault()
                set(p => ({ private: !p.private }))
                command(false)
            }
        }
        const mark = () => install(true)
        window.addEventListener('installable', mark)
        window.addEventListener('keydown', key)
        window.addEventListener('hashchange', hash)
        return () => {
            window.removeEventListener('installable', mark)
            window.removeEventListener('keydown', key)
            window.removeEventListener('hashchange', hash)
        }
    }, [])
    const sync = async (email?: string) => {
        if (busy) return
        work(true)
        try {
            if (d.readOnly) {
                await refresh()
                notify(t('Đã tải lại', 'Reloaded'))
                return
            }
            const result = await api<{ failed: number }>('sync-rewards', 'POST', email ? { email } : {})
            await refresh()
            notify(
                result.failed
                    ? t('Đồng bộ chưa đủ · ', 'Incomplete sync · ') + result.failed
                    : t('Đồng bộ hoàn tất', 'Sync complete')
            )
        } catch (e) {
            notify((e as Error).message)
        } finally {
            work(false)
        }
    }
    const ctx: Context = { t, d, h, go, notify, sync, busy }
    const active = routes.find(r => r[0] === page)!
    const name = t(active[2], active[3])
    const tooltip = t('Chế độ riêng tư', 'Privacy mode')
    const buttons = routes.map(([key, I, vi, en], i) => (
        <div key={key}>
            {[0, 3, 6].includes(i) && (
                <div className="group-name">
                    {i === 0
                        ? t('Không gian', 'Workspace')
                        : i === 3
                          ? t('Hoạt động', 'Activity')
                          : t('Hệ thống', 'System')}
                </div>
            )}
            <button
                data-tab={key}
                title={t(vi, en)}
                aria-current={page === key ? 'page' : undefined}
                onClick={() => go(key)}
            >
                <I />
                <span>{t(vi, en)}</span>
                {key === 'runner' && running && <i className="dot active" />}
                {key === 'notifications' && unread > 0 && <em>{Math.min(99, unread)}</em>}
            </button>
        </div>
    ))
    const cycle = () =>
        set({
            theme:
                ({ dark: 'light', light: 'amoled', amoled: 'sakura', sakura: 'dark' } as Record<string, string>)[
                    prefs.theme
                ] ?? 'dark'
        })
    const paletteItems = routes
        .map(([key, I, vi, en]) => ({ key, I, title: t(vi, en), run: () => go(key), match: vi + ' ' + en }))
        .filter(r => r.match.toLowerCase().includes(q.trim().toLowerCase()))
    return (
        <div
            className={
                'shell' + (drawer ? ' drawer' : '') + (prefs.compact ? ' compact' : '') + (focus ? ' focus' : '')
            }
        >
            {drawer && <button className="shade" onClick={() => open(false)} aria-label={t('Đóng', 'Close')} />}
            <aside>
                {logo}
                <nav>{buttons}</nav>
                <div className="foot">
                    <div className="server">
                        <div className="row">
                            <span className={'dot ' + (connected ? 'active' : '')} />
                            <b>{connected ? t('Đã kết nối', 'Connected') : t('Đang kết nối', 'Connecting')}</b>
                        </div>
                        <small>{d.readOnly ? t('Chỉ đọc', 'Read only') : 'Admin'} · v6.0.0</small>
                    </div>
                    <div className="row profile">
                        <span className="admin-avatar">
                            <Flower2 />
                        </span>
                        <div>
                            <b>Admin</b>
                            <small>Rewards OS</small>
                        </div>
                        <Icon id="adminLogout" title={t('Đăng xuất', 'Sign out')} onClick={logout}>
                            <LogOut />
                        </Icon>
                    </div>
                </div>
            </aside>
            <div className="workspace">
                <header>
                    <div className="row">
                        <Icon
                            title={t('Thanh bên', 'Sidebar')}
                            onClick={() => (innerWidth <= 900 ? open(!drawer) : set({ compact: !prefs.compact }))}
                        >
                            <Menu className="mobile" />
                            <PanelLeft className="desktop" />
                        </Icon>
                        <small className="crumb">Dashboard</small>
                        <ChevronRight className="crumb" size={14} />
                        <b className="crumb">{name}</b>
                        <img className="mobile" width="27" src="/sakura.svg" alt="Rewards OS" />
                    </div>
                    <div className="row top-actions">
                        <button
                            className="search-box row"
                            onClick={() => {
                                search('')
                                command(true)
                            }}
                            aria-label={t('Tìm kiếm', 'Search')}
                        >
                            <Search size={16} />
                            <span>{t('Tìm nhanh…', 'Quick search…')}</span>
                            <kbd>Ctrl K</kbd>
                        </button>
                        <Icon
                            title={tooltip}
                            aria-pressed={prefs.private}
                            onClick={() => set({ private: !prefs.private })}
                        >
                            {prefs.private ? <EyeOff /> : <Eye />}
                        </Icon>
                        <Icon title={t('Đổi giao diện', 'Change theme')} onClick={cycle}>
                            {prefs.theme === 'light' ? <Sun /> : <Moon />}
                        </Icon>
                        <Icon title={t('Thông báo', 'Notifications')} onClick={() => go('notifications')}>
                            <Bell />
                            {unread > 0 && <i className="bell-dot" />}
                        </Icon>
                    </div>
                </header>
                <main>
                    <div className="heading row between wrap">
                        <h1>{name}</h1>
                        <div className="row wrap">
                            {running && page !== 'runner' && (
                                <Button onClick={() => go('runner')}>
                                    <span className="dot active" />
                                    {t('Đang chạy', 'Running')}
                                </Button>
                            )}
                            {page !== 'runner' && (
                                <Button variant="primary" disabled={busy || running} onClick={() => sync()}>
                                    <RefreshCw className={busy ? 'spin' : ''} />
                                    {busy
                                        ? t('Đang đồng bộ', 'Syncing')
                                        : d.readOnly
                                          ? t('Tải lại', 'Reload')
                                          : t('Đồng bộ', 'Sync now')}
                                </Button>
                            )}
                        </div>
                    </div>
                    {failed && (
                        <div className="notice">
                            <WifiOff />
                            {t('Không tải được lịch sử.', 'History unavailable.')}
                            <button onClick={() => refresh()}>{t('Thử lại', 'Retry')}</button>
                        </div>
                    )}
                    {prefs.private && (
                        <div className="notice">
                            <EyeOff />
                            {t('Đã ẩn định danh, mã quà và nội dung log.', 'Identities, codes and logs are hidden.')}
                        </div>
                    )}
                    <motion.div
                        key={page + selection + String(prefs.private)}
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.16 }}
                    >
                        {page === 'overview' ? (
                            <Overview ctx={ctx} />
                        ) : page === 'accounts' ? (
                            <Accounts ctx={ctx} />
                        ) : page === 'vouchers' ? (
                            <Vault ctx={ctx} />
                        ) : page === 'runner' ? (
                            <Monitor ctx={ctx} focus={focus} expand={expand} />
                        ) : page === 'analytics' ? (
                            <Analytics ctx={ctx} />
                        ) : page === 'history' ? (
                            <History ctx={ctx} />
                        ) : page === 'notifications' ? (
                            <Notifications ctx={ctx} />
                        ) : (
                            <Settings
                                ctx={ctx}
                                install={
                                    installable
                                        ? async () => {
                                              await installer?.prompt()
                                              installer = undefined
                                              install(false)
                                          }
                                        : undefined
                                }
                            />
                        )}
                    </motion.div>
                </main>
            </div>
            {mini && <Mini ctx={ctx} />}
            {palette && (
                <Modal title={t('Tìm nhanh', 'Quick search')} close={() => command(false)}>
                    <input
                        autoFocus
                        placeholder={t('Tìm trang, tài khoản hoặc voucher', 'Find pages, accounts or vouchers')}
                        value={q}
                        onChange={e => search(e.target.value)}
                        onKeyDown={e => {
                            if (e.key === 'Enter') paletteItems[0]?.run()
                        }}
                    />
                    {paletteItems.map(({ key, I, title, run }) => (
                        <button className="row option" onClick={run} key={key}>
                            <I size={18} />
                            {title}
                        </button>
                    ))}
                    {q &&
                        d.accounts
                            .filter(a => accountName(a).toLowerCase().includes(q.toLowerCase()))
                            .slice(0, 5)
                            .map(a => (
                                <button
                                    className="row option"
                                    key={a.index}
                                    onClick={() => {
                                        sessionStorage.setItem('find-account', String(a.index))
                                        go('accounts')
                                    }}
                                >
                                    <Users size={16} />
                                    {accountName(a)}
                                </button>
                            ))}
                    {q &&
                        d.vouchers
                            .filter(v => v.brand?.toLowerCase().includes(q.toLowerCase()))
                            .slice(0, 5)
                            .map(v => (
                                <button
                                    key={v.id}
                                    className="row option"
                                    onClick={() => {
                                        sessionStorage.setItem('find-voucher', v.brand)
                                        go('vouchers')
                                    }}
                                >
                                    <Ticket size={16} />
                                    {v.title}
                                </button>
                            ))}
                    <button
                        className="row option"
                        onClick={() => {
                            set({ private: !prefs.private })
                            command(false)
                        }}
                    >
                        <Command size={16} />
                        {tooltip}
                        <kbd>Ctrl Shift P</kbd>
                    </button>
                </Modal>
            )}
            <AnimatePresence>
                {toast && (
                    <motion.div
                        className="toast row"
                        initial={{ y: 12, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ opacity: 0 }}
                        role="status"
                    >
                        {toast.text}
                        {toast.undo && (
                            <Button
                                onClick={() => {
                                    toast.undo?.()
                                    message(undefined)
                                }}
                            >
                                {t('Hoàn tác', 'Undo')}
                            </Button>
                        )}
                        <Icon title="OK" onClick={() => message(undefined)}>
                            <X />
                        </Icon>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    )
}
function App() {
    const prefs = usePrefs(),
        t = trans(prefs.lang),
        [auth, authorize] = useState(true)
    useLayoutEffect(() => {
        document.documentElement.lang = prefs.lang
        document.documentElement.dataset.theme = prefs.theme
        document.documentElement.style.setProperty('--custom', prefs.accent || '')
    }, [prefs.lang, prefs.theme, prefs.accent])
    function clear() {
        authorize(false)
        query.clear()
    }
    useEffect(() => {
        window.addEventListener('unauthorized', clear)
        return () => window.removeEventListener('unauthorized', clear)
    }, [])
    const data = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dashboard>('dashboard'), enabled: auth })
    const history = useQuery({
        queryKey: ['insights'],
        queryFn: () => api<{ history: Run[] }>('insights'),
        enabled: auth && !!data.data
    })
    if (!auth)
        return (
            <Login
                done={() => {
                    query.clear()
                    authorize(true)
                }}
            />
        )
    if (data.error && !data.data)
        return (
            <main className="login">
                <div className="card stack">
                    <h2>Rewards OS</h2>
                    <p>{data.error.message}</p>
                    <Button onClick={() => data.refetch()}>{t('Thử lại', 'Retry')}</Button>
                </div>
            </main>
        )
    if (!data.data)
        return (
            <main className="skeleton">
                {Array.from({ length: 6 }, (_, i) => (
                    <div className="card" key={i} />
                ))}
            </main>
        )
    return (
        <Shell
            d={data.data}
            h={history.data?.history ?? []}
            failed={history.isError}
            logout={async () => {
                try {
                    await api('logout', 'POST', {})
                } finally {
                    clear()
                }
            }}
        />
    )
}
createRoot(document.getElementById('root')!).render(
    <QueryClientProvider client={query}>
        <MotionConfig reducedMotion="user">
            <App />
        </MotionConfig>
    </QueryClientProvider>
)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
