export function esc(value) {
    return String(value ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch])
}

export function formatVnd(amount) {
    const n = Number(amount) || 0
    return `${n.toLocaleString('vi-VN')}₫`
}

export function formatNumber(n) {
    if (n == null) return '—'
    return (Number(n) || 0).toLocaleString('vi-VN')
}

export function formatRelativeTime(iso) {
    if (!iso) return 'Chưa ghi nhận'
    const diffMs = Date.now() - new Date(iso).getTime()
    if (!Number.isFinite(diffMs)) return 'Không rõ'
    const mins = Math.floor(diffMs / 60000)
    if (mins < 1) return 'Vừa xong'
    if (mins < 60) return `${mins} phút trước`
    const hours = Math.floor(mins / 60)
    if (hours < 24) return `${hours} giờ trước`
    const days = Math.floor(hours / 24)
    return `${days} ngày trước`
}

export function formatDaysRemaining(expiresAt, status) {
    if (status === 'used') return 'Đã dùng'
    if (status === 'pending') return 'Đang xử lý'
    if (!expiresAt) return 'Vô thời hạn'
    const diff = new Date(expiresAt).getTime() - Date.now()
    if (!Number.isFinite(diff)) return 'Còn hạn'
    const days = Math.ceil(diff / 86_400_000)
    if (days < 0) return 'Hết hạn'
    if (days === 0) return 'Hôm nay'
    return `Còn ${days} ngày`
}

/* ── 1. Lucian #070 Stacking Toasts Controller ── */
