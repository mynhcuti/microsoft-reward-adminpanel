import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { QueryClient } from '@tanstack/react-query'
export type Account = {
    email: string
    index: number
    alias: string
    initials: string
    avatarUrl?: string
    notes: string
    targetPoints: number
    goalTitle?: string
    resolvedRegion?: string
    sessions: { desktop?: { hasStorageState: boolean }; mobile?: { hasStorageState: boolean }; bothReady: boolean }
    points: {
        balance: number | null
        manualBalance: number | null
        lifetimeEarn: number | null
        level?: number
        streakDays?: number
        syncedAt?: string
        lastAttemptAt?: string
        stale: boolean
        balanceSource: string
    }
    lastRunAt?: string
    lastSuccess?: boolean
}
export type Voucher = {
    id: string
    brand: string
    title: string
    valueLabel: string
    status: string
    amountVnd: number
    pointsSpent: number
    accountEmail: string
    revision: number
    redeemedAt: string
    expiresAt?: string
    colorTheme: string
}
export type Run = {
    id: string
    start: string
    end: string
    status: string
    operation: string
    points: number | null
    accounts: {
        email: string
        status: string
        success: boolean
        duration: number | null
        points: number | null
        balance: number | null
        sources: Record<string, number>
    }[]
}
export type Status = {
    state: string
    pid?: number
    runId?: string
    startedAt?: string
    lastExit?: { status: string; at: string }
    run: {
        accountsTotal?: number
        live?: { currentAccount?: string; currentBalance?: number; gained?: number }
        accounts: {
            email: string
            status: string
            endedAt?: string
            success?: boolean
            pointsKnown?: boolean
            initialPoints?: number
            finalPoints?: number
            collectedPoints?: number
            activities?: { activity: string }[]
            streakProtection?: { enabled?: boolean }
            searchSummary?: { desktop?: number; mobile?: number }
            live?: {
                balance?: number
                gained?: number
                bySource?: Record<string, number>
                searchByPlatform?: { desktop?: number; mobile?: number }
            }
        }[]
        status: string
        collected?: number
        sessionGeneration?: { steps: { email: string; platform: string; status: string }[] }
    }
}
export type Dashboard = {
    readOnly: boolean
    serverTime: string
    runner: Status
    accounts: Account[]
    vouchers: Voucher[]
    botConfig: { headless: boolean; rewardsMode: string; clusters: number; enabledWorkers: string[] }
    summary: {
        totalPointsBalance: number
        totalValueVnd: number
        healthySessions: number
        totalExpectedSessions: number
    }
}
export type Log = {
    id: number
    ts: string
    receivedAt: string
    level: string
    title: string
    message: string
    raw?: string
    platform: string
    data?: { kind: string; activity?: string; currentBalance?: number }
}
export type Lang = (vi: string, en: string) => string
export type Page =
    'overview' | 'accounts' | 'vouchers' | 'runner' | 'analytics' | 'history' | 'notifications' | 'settings'
export type Prefs = {
    theme: string
    lang: string
    zone: string
    currency: string
    rate: number
    private: boolean
    compact: boolean
    widgets: string[]
    hidden: string[]
    wide: string[]
    covers: Record<string, string>
    accent: string
}
export const defaults: Prefs = {
    theme: 'dark',
    lang: 'vi',
    zone: 'Asia/Ho_Chi_Minh',
    currency: 'VND',
    rate: 0,
    private: false,
    compact: false,
    widgets: ['metrics', 'trend', 'goal', 'list', 'tickets', 'activity', 'health'],
    hidden: [],
    wide: [],
    covers: {},
    accent: ''
}
export const usePrefs = create<Prefs>()(persist(() => defaults, { name: 'sakura-ui-v6' }))
export const set = usePrefs.setState
export const useInbox = create<{ read: string[] }>()(
    persist(() => ({ read: [] as string[] }), { name: 'sakura-inbox-v6' })
)
export function trans(lang: string): Lang {
    return (vi, en) => (lang === 'vi' ? vi : en)
}
export const local = () => (usePrefs.getState().lang === 'vi' ? 'vi-VN' : 'en-US')
export const num = (n?: number | null) =>
    n == null || !Number.isFinite(n) ? '—' : n.toLocaleString(local(), { maximumFractionDigits: 2 })
export function money(value: number) {
    const { rate, currency } = usePrefs.getState()
    const convert = currency !== 'VND' && rate > 0
    return new Intl.NumberFormat(local(), {
        style: 'currency',
        currency: convert ? currency : 'VND',
        maximumFractionDigits: convert ? 2 : 0
    }).format(convert ? value / rate : value)
}
export function date(v?: string | number | null, format: 'time' | 'date' | 'full' | 'day' = 'full') {
    if (!v || !Number.isFinite(new Date(v).getTime())) return '—'
    const options: Intl.DateTimeFormatOptions =
        format === 'time'
            ? { timeStyle: 'medium' }
            : format === 'date'
              ? { dateStyle: 'medium' }
              : format === 'day'
                ? { day: '2-digit', month: '2-digit' }
                : { dateStyle: 'short', timeStyle: 'short' }
    return new Intl.DateTimeFormat(local(), {
        ...options,
        timeZone: usePrefs.getState().zone,
        hourCycle: 'h23'
    }).format(new Date(v))
}
const days = new Map<string, Intl.DateTimeFormat>()
export function day(v: string | number = Date.now()) {
    const zone = usePrefs.getState().zone
    if (!days.has(zone)) days.set(zone, new Intl.DateTimeFormat('sv-SE', { timeZone: zone }))
    return days.get(zone)!.format(new Date(v))
}
export function period(n: number) {
    const today = Date.parse(day())
    return Array.from({ length: n }, (_, i) => new Date(today - 86400000 * (n - 1 - i)).toISOString().slice(0, 10))
}
export function series(history: Run[], n: number, email?: string, field: 'points' | 'balance' = 'points') {
    const days = period(n),
        values = new Map<string, number>()
    for (const r of history) {
        if (!r.end || r.operation === 'session-regeneration') continue
        const k = day(r.end)
        if (field === 'balance' && values.has(k)) continue
        const a = r.accounts.filter(a => !email || a.email === email)
        const pts =
            field === 'points' && !email
                ? r.points
                : a.length && a.every(i => i[field] != null)
                  ? a.reduce((s, i) => s + (i[field] ?? 0), 0)
                  : null
        if (pts != null) values.set(k, (values.get(k) ?? 0) + pts)
    }
    return days.map(k => ({ key: k, label: k.slice(8) + '/' + k.slice(5, 7), value: values.get(k) ?? null }))
}
export function accountName(a: Account) {
    return usePrefs.getState().private ? '#' + a.index : a.alias
}
export function label(email: string, accounts: Account[]) {
    const a = accounts.find(a => a.email.toLowerCase() === email?.toLowerCase())
    return a ? accountName(a) : usePrefs.getState().private ? '•••' : email
}
export function status(s: string, t: Lang) {
    return (
        (
            {
                completed: t('Hoàn tất', 'Completed'),
                cancelled: t('Đã hủy', 'Cancelled'),
                failed: t('Lỗi', 'Failed'),
                interrupted: t('Gián đoạn', 'Interrupted'),
                partial: t('Một phần', 'Partial'),
                idle: t('Đang chờ', 'Idle'),
                running: t('Đang chạy', 'Running'),
                starting: t('Khởi động', 'Starting'),
                stopping: t('Đang dừng', 'Stopping'),
                available: t('Chưa dùng', 'Available'),
                used: t('Đã dùng', 'Used'),
                pending: t('Đang chờ', 'Pending'),
                expired: t('Hết hạn', 'Expired')
            } as Record<string, string>
        )[s] ?? s
    )
}
export function voucherState(v: Voucher) {
    return v.status !== 'used' && v.expiresAt && Date.parse(v.expiresAt) <= Date.now() ? 'expired' : v.status
}
export function alerts(data: Dashboard, history: Run[], t: Lang) {
    return [
        ...data.accounts
            .filter(a => a.points.stale || !a.sessions.bothReady)
            .map(a => ({
                id: 'a' + a.index + a.points.lastAttemptAt,
                at: a.points.lastAttemptAt,
                title: accountName(a),
                body: a.points.stale
                    ? t('Dữ liệu cũ, hãy đồng bộ lại', 'Stale data, sync again')
                    : t('Thiếu phiên đã lưu', 'Missing saved session'),
                page: 'accounts' as const
            })),
        ...data.vouchers
            .filter(
                v =>
                    v.status === 'available' &&
                    v.expiresAt &&
                    Date.parse(v.expiresAt) > Date.now() &&
                    Date.parse(v.expiresAt) < Date.now() + 7 * 86400000
            )
            .map(v => ({
                id: 'v' + v.id + v.expiresAt,
                title: v.brand,
                at: v.redeemedAt,
                body: t('Sắp hết hạn', 'Expires soon') + ' · ' + date(v.expiresAt, 'date'),
                page: 'vouchers' as const
            })),
        ...history.map(r => ({
            id: r.id,
            title: t('Phiên', 'Run') + ' · ' + status(r.status, t),
            body: num(r.points) + ' pts',
            at: r.end,
            page: 'history' as const
        }))
    ]
}
export const query = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })
export async function api<T = Record<string, unknown>>(
    path: string,
    method = 'GET',
    body?: unknown,
    rev?: number
): Promise<T> {
    const response = await fetch('/api/' + path, {
        method,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', ...(rev != null ? { 'If-Match': String(rev) } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined
    })
    if (response.status === 401 && path !== 'login') window.dispatchEvent(new Event('unauthorized'))
    const result = await response.json()
    if (!response.ok) throw Error(result.error || 'HTTP ' + response.status)
    return result
}
export const refresh = () =>
    Promise.all(['dashboard', 'insights'].map(name => query.invalidateQueries({ queryKey: [name] })))
export type Notice = (text: string, undo?: () => void) => void
export type Context = {
    d: Dashboard
    h: Run[]
    t: Lang
    go: (page: Page) => void
    notify: Notice
    sync: (email?: string) => void
    busy: boolean
}
