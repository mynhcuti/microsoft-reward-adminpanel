import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { writeJsonAtomic } from './projectFiles.cjs'
import { acquire } from './exclusive.cjs'

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const validMap = value => isRecord(value) && Object.values(value).every(isRecord)
export function problem(status, message) {
    return Object.assign(new Error(message), { status, publicMessage: message })
}

function validate(store) {
    if (
        !isRecord(store) ||
        !Array.isArray(store.vouchers) ||
        !validMap(store.accountSnapshots) ||
        !validMap(store.accountNotes) ||
        !store.vouchers.every(
            v =>
                isRecord(v) &&
                typeof v.id === 'string' &&
                v.id.trim() &&
                typeof v.accountEmail === 'string' &&
                v.accountEmail.trim()
        ) ||
        new Set(store.vouchers.map(v => v.id)).size !== store.vouchers.length
    ) {
        throw problem(503, 'Kho dữ liệu sai cấu trúc. Đã khóa ghi, hãy kiểm tra bản sao lưu.')
    }
    return store
}

export function createStore(file) {
    function load() {
        let raw
        try {
            raw = fs.readFileSync(file, 'utf8')
        } catch (err) {
            if (err.code === 'ENOENT') return { vouchers: [], accountSnapshots: {}, accountNotes: {} }
            throw problem(503, 'Không đọc được kho dữ liệu. Đã khóa ghi.')
        }
        let value
        try {
            value = JSON.parse(raw)
        } catch {
            throw problem(503, 'Kho dữ liệu lỗi JSON. Đã khóa ghi, hãy kiểm tra bản sao lưu.')
        }
        return validate(value)
    }

    // Keep the read, conflict check, backup and rename in one synchronous critical section.
    function update(mutate) {
        const release = acquire(file + '.lock.db', '', 1500)
        try {
            const data = load()
            const result = mutate(data)
            if (result?.then) throw new TypeError('Mutations must be synchronous')
            writeJsonAtomic(file, validate(data), { backup: true })
            return result
        } finally {
            release()
        }
    }
    return { load, update }
}

export function publicVoucher(v) {
    const {
        id,
        accountEmail,
        brand,
        title,
        valueLabel,
        amountVnd,
        pointsSpent,
        status,
        redeemedAt,
        expiresAt,
        colorTheme,
        provider,
        syncedFromMicrosoft,
        revision = 0
    } = v
    return {
        id,
        accountEmail,
        brand,
        title,
        valueLabel,
        amountVnd,
        pointsSpent,
        status,
        redeemedAt,
        expiresAt,
        colorTheme,
        provider,
        syncedFromMicrosoft,
        revision
    }
}

export function findVoucher(store, id, revision) {
    const v = store.vouchers.find(v => v.id === id)
    if (!v) throw problem(404, 'Không tìm thấy voucher.')
    if (revision !== undefined && revision !== String(v.revision ?? 0))
        throw problem(409, 'Voucher đã thay đổi. Hãy tải lại trước khi sửa.')
    return v
}
export function patchVoucher(v, body) {
    if (Object.keys(body).some(key => !['status', 'notes'].includes(key)) || !Object.keys(body).length)
        throw problem(400, 'Chỉ được sửa trạng thái hoặc ghi chú.')
    if ('status' in body && !VALID_STATUSES.has(body.status)) throw problem(400, 'Trạng thái không hợp lệ.')
    if ('notes' in body && typeof body.notes !== 'string') throw problem(400, 'Ghi chú không hợp lệ.')
    if ('status' in body) v.status = body.status
    if ('notes' in body) v.notes = body.notes.trim().slice(0, 240)
    v.revision = (v.revision ?? 0) + 1
    return publicVoucher(v)
}

const VALID_STATUSES = new Set(['available', 'used', 'pending'])
const VALID_THEMES = new Set(['rose', 'emerald', 'violet', 'blue', 'amber'])

export function createVoucher(body) {
    for (const key of ['amountVnd', 'pointsSpent'])
        if (body[key] != null && (!Number.isSafeInteger(body[key]) || body[key] < 0))
            throw problem(400, 'Số không hợp lệ.')
    for (const key of ['redeemedAt', 'expiresAt'])
        if (body[key] && !Number.isFinite(Date.parse(body[key]))) throw problem(400, 'Ngày không hợp lệ.')

    const brand =
        String(body.brand ?? 'Voucher')
            .trim()
            .slice(0, 40) || 'Voucher'
    const title =
        String(body.title ?? brand)
            .trim()
            .slice(0, 120) || brand
    const accountEmail = String(body.accountEmail ?? '')
        .trim()
        .slice(0, 160)
    if (!accountEmail) throw problem(400, 'Vui lòng chọn tài khoản quy đổi.')

    const amountVnd = Math.max(0, Math.round(Number(body.amountVnd ?? 0) || 0))
    const pointsSpent = Math.max(0, Math.round(Number(body.pointsSpent ?? 0) || 0))
    const valueLabel =
        String(body.valueLabel ?? '')
            .trim()
            .slice(0, 40) ||
        (amountVnd > 0 ? `${amountVnd.toLocaleString('vi-VN')}₫` : `${pointsSpent.toLocaleString('vi-VN')} pts`)
    const code = String(body.code ?? '').trim() || 'CHUA-NHAP-MA'
    if (code.length > 4096) throw problem(400, 'Mã quá dài.')
    const rawStatus = String(body.status ?? 'available').toLowerCase()
    const status = VALID_STATUSES.has(rawStatus) ? rawStatus : 'available'
    const rawTheme = String(body.colorTheme ?? 'rose').toLowerCase()
    const colorTheme = VALID_THEMES.has(rawTheme) ? rawTheme : 'rose'

    const redeemedAt = body.redeemedAt ? new Date(body.redeemedAt).toISOString() : new Date().toISOString()
    const expiresAt =
        body.expiresAt === '' || body.expiresAt === null
            ? null
            : body.expiresAt
              ? new Date(body.expiresAt).toISOString()
              : null
    const notes = String(body.notes ?? '')
        .trim()
        .slice(0, 240)

    return {
        id: randomUUID(),
        orderId: null,
        referenceOrderID: null,
        accountEmail,
        brand,
        title,
        valueLabel,
        amountVnd,
        pointsSpent,
        code,
        status,
        redeemedAt,
        expiresAt,
        notes,
        colorTheme,
        syncedFromMicrosoft: false
    }
}

export function mergeSnapshotsIntoStore(store, snapshots) {
    let addedOrders = 0
    for (const snap of snapshots) {
        if (!snap?.email) continue
        const key = snap.email.toLowerCase()
        const prevSnap = store.accountSnapshots[key] ?? {}
        const previousAttempt = prevSnap.lastAttemptAt ?? prevSnap.syncedAt
        if (previousAttempt && Date.parse(previousAttempt) > Date.parse(snap.syncedAt)) continue
        const { orders, ...summary } = snap
        const previousSuccess = prevSnap.lastSuccessAt ?? (prevSnap.ok ? prevSnap.syncedAt : null)
        // Legacy snapshots can be the only remaining copy of an old voucher PIN.
        // Keep them private and do not add another copy of new orders.
        store.accountSnapshots[key] = {
            ...prevSnap,
            ...summary,
            estimated: snap.lifetimePoints == null ? prevSnap.estimated : !!snap.estimated,
            lastAttemptAt: snap.syncedAt,
            lastSuccessAt: snap.ok ? snap.syncedAt : previousSuccess,
            syncedAt: snap.ok ? snap.syncedAt : previousSuccess,
            availablePoints: snap.availablePoints ?? prevSnap.availablePoints ?? null,
            lifetimePoints: snap.lifetimePoints ?? prevSnap.lifetimePoints ?? null,
            lifetimePointsRedeemed: snap.lifetimePointsRedeemed ?? prevSnap.lifetimePointsRedeemed ?? null,
            level: snap.level ?? prevSnap.level ?? null,
            streakDays: snap.streakDays ?? prevSnap.streakDays ?? null,
            counters: snap.counters ?? prevSnap.counters ?? null,
            goal: snap.ok ? (snap.goal ?? null) : (prevSnap.goal ?? null),
            profile: snap.ok ? (snap.profile ?? prevSnap.profile ?? null) : (prevSnap.profile ?? null)
        }

        if (Array.isArray(orders)) {
            for (const order of orders) {
                const existingIdx = store.vouchers.findIndex(
                    v =>
                        v.accountEmail.toLowerCase() === key &&
                        ((order.orderId && v.orderId === order.orderId) || v.id === order.id)
                )
                if (existingIdx < 0) {
                    store.vouchers.push({
                        ...order,
                        accountEmail: snap.email,
                        id: store.vouchers.some(v => v.id === order.id) ? randomUUID() : order.id
                    })
                    addedOrders++
                } else {
                    const prev = store.vouchers[existingIdx]
                    const prevIsPlaceholder =
                        !prev.code ||
                        prev.code.startsWith('ORDER-') ||
                        prev.code.startsWith('ORD-') ||
                        prev.code === 'DA-QUY-DOI' ||
                        (prev.referenceOrderID && prev.code === prev.referenceOrderID)
                    store.vouchers[existingIdx] = {
                        ...prev,
                        ...order,
                        id: prev.id,
                        revision: (prev.revision ?? 0) + 1,
                        status: prev.status ?? order.status,
                        code:
                            prevIsPlaceholder ||
                            (order.code &&
                                !/^(ORD-|ORDER-|DA-QUY-DOI)/.test(order.code) &&
                                order.code !== order.referenceOrderID)
                                ? order.code || prev.code
                                : prev.code,
                        redeemUrl: order.redeemUrl ?? prev.redeemUrl ?? null,
                        pin: order.pin ?? prev.pin ?? null,
                        credentials: order.credentials?.length ? order.credentials : (prev.credentials ?? []),
                        imageUrl: order.imageUrl ?? prev.imageUrl ?? null,
                        provider: order.provider ?? prev.provider ?? null,
                        sku: order.sku ?? prev.sku ?? null,
                        orderStatus: order.orderStatus ?? prev.orderStatus ?? null,
                        expiresAt: order.expiresAt ?? prev.expiresAt ?? null,
                        notes: prev.notes || order.notes
                    }
                }
            }
        }
    }
    return addedOrders
}
