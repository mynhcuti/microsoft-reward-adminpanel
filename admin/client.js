const login = document.getElementById('adminLogin')
const error = document.getElementById('loginError')
const token = document.getElementById('accessToken')
login.addEventListener('cancel', e => e.preventDefault())
document.getElementById('loginForm').addEventListener('submit', async event => {
    event.preventDefault()
    try {
        await apiRequest('/api/login', { method: 'POST', body: JSON.stringify({ token: token.value.trim() }) })
        location.reload()
    } catch (err) {
        error.textContent = err.message
        token.select()
    }
})
document.getElementById('adminLogout').addEventListener('click', async () => {
    try {
        await apiRequest('/api/logout', { method: 'POST', body: '{}' })
    } finally {
        location.reload()
    }
})
export async function apiRequest(path, options = {}) {
    const res = await fetch(path, {
        ...options,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', ...options.headers }
    })
    if (res.status === 401 && !login.open) {
        document.getElementById('voucherDetail').close()
        login.showModal()
        token.focus()
    }
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status)
    return data
}
export async function revealVoucher(id) {
    const dialog = document.getElementById('voucherDetail')
    const box = document.getElementById('voucherSecret')
    if (dialog.open) return
    dialog.showModal()
    const controller = new AbortController()
    const timeout = setTimeout(() => dialog.close(), 60000)
    dialog.addEventListener(
        'close',
        () => {
            controller.abort()
            clearTimeout(timeout)
            box.replaceChildren()
        },
        { once: true }
    )
    box.textContent = 'Đang mở mã…'
    try {
        const data = await apiRequest('/api/vouchers/' + encodeURIComponent(id) + '/reveal', {
            method: 'POST',
            body: '{}',
            signal: controller.signal
        })
        if (!dialog.open || controller.signal.aborted) return
        box.replaceChildren()
        const values = new Map()
        for (const c of data.credentials ?? []) if (c.value) values.set(c.value, c.label || 'Thông tin')
        if (data.code) values.set(data.code, 'Mã voucher')
        if (data.pin) values.set(data.pin, 'PIN')
        if (data.redeemUrl) values.set(data.redeemUrl, 'Liên kết đổi quà')
        if (!values.size) box.textContent = 'Chưa có mã.'
        for (const [value, label] of values) {
            const row = document.createElement('p')
            const field = document.createElement('code')
            field.textContent = String(value)
            const copy = document.createElement('button')
            copy.className = 'btn btn-sm'
            copy.textContent = 'Sao chép'
            copy.onclick = async () => {
                try {
                    await navigator.clipboard.writeText(String(value))
                    copy.textContent = 'Đã chép'
                } catch {
                    copy.textContent = 'Hãy sao chép thủ công'
                }
            }
            row.append(label + ' ', field, ' ', copy)
            if (/^https:\/\//i.test(value)) {
                const link = document.createElement('a')
                link.href = value
                link.textContent = 'Mở quà ↗'
                link.target = '_blank'
                link.rel = 'noopener noreferrer'
                row.append(' ', link)
            }
            box.append(row)
        }
    } catch (e) {
        if (!controller.signal.aborted) box.textContent = e.message
    }
}
document.addEventListener('visibilitychange', () => {
    if (document.hidden) document.getElementById('voucherDetail').close()
})
