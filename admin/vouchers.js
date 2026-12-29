import { state } from './state.js'
import { esc, formatDaysRemaining, formatNumber } from './format.js'
export function createVoucherTicketElement(voucher) {
    const isUsed = voucher.status === 'used'
    const card = document.createElement('article')
    card.className = `ux u298${isUsed ? ' is-used-voucher' : ''}`
    card.setAttribute('data-theme-color', voucher.colorTheme || 'rose')

    const statusBadge =
        voucher.status === 'available' ? 'Sẵn sàng dùng' : voucher.status === 'used' ? 'Đã sử dụng' : 'Đang chờ xử lý'

    card.innerHTML = `
      <div class="u298-head">
        <span class="u298-acc-tag mono" title="${esc(voucher.accountEmail)}">${esc(voucher.accountEmail)}</span>
        <span class="u298-tm"><b>${esc(formatDaysRemaining(voucher.expiresAt, voucher.status))}</b></span>
      </div>
      <div class="u298-tk">
        <div class="u298-mn">
          <div class="u298-brand-row">
            <div style="min-width:0">
              <small>${esc(voucher.brand)} · ${formatNumber(voucher.pointsSpent)} pts${voucher.provider ? ` · ${esc(voucher.provider)}` : ''}</small>
              <b>${esc(voucher.valueLabel)}</b>
            </div>
          </div>
          <p title="${esc(voucher.title)}">${esc(voucher.title)}</p>
        </div>
        <div class="u298-st">
          <button type="button" class="u298-gt" aria-label="Xé vé mở mã voucher" data-reveal="${esc(voucher.id)}">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v10M5.5 9l4.5 4.5L14.5 9M4 16.5h12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            Mở mã
          </button>
        </div>
      </div>
      <div class="u298-foot">
        <span>${esc(statusBadge)} · ${new Date(voucher.redeemedAt).toLocaleDateString('vi-VN')}</span>
        <div class="u298-actions">
          <button type="button" class="btn btn-sm btn-ghost" data-toggle-status="${esc(voucher.id)}">
            ${voucher.status === 'used' ? 'Đánh dấu chưa dùng' : 'Đánh dấu đã dùng'}
          </button>
          <button type="button" class="btn btn-sm btn-danger-soft" data-delete-voucher="${esc(voucher.id)}" aria-label="Xóa voucher">
            Xóa
          </button>
        </div>
      </div>
    `

    return card
}

function getFilteredVouchers() {
    const vouchers = state.dashboard?.vouchers ?? []
    const q = state.searchQuery.trim().toLowerCase()
    return vouchers.filter(v => {
        if (state.selectedAccountFilter !== 'all' && v.accountEmail.toLowerCase() !== state.selectedAccountFilter) {
            return false
        }
        if (state.statusFilter !== 'all' && v.status !== state.statusFilter) {
            return false
        }
        if (q) {
            const hay = `${v.brand} ${v.title} ${v.accountEmail}`.toLowerCase()
            if (!hay.includes(q)) return false
        }
        return true
    })
}

export function renderVoucherVault(openVoucherModal, page = 0) {
    const container = document.getElementById('vouchersVaultContainer')
    const matching = getFilteredVouchers()
    const size = 36
    const filtered = matching.slice(page * size, (page + 1) * size)
    function controls() {
        if (matching.length <= size) return
        const nav = document.createElement('nav')
        nav.className = 'voucher-pages'
        nav.setAttribute('aria-label', 'Trang voucher')
        const button = (text, target) => {
            const btn = document.createElement('button')
            btn.type = 'button'
            btn.className = 'btn btn-sm'
            btn.textContent = text
            btn.disabled = target < 0 || target * size >= matching.length
            btn.onclick = () => {
                renderVoucherVault(openVoucherModal, target)
                container.scrollIntoView({ block: 'start' })
                container.querySelector('.voucher-pages button:not(:disabled)')?.focus({ preventScroll: true })
            }
            return btn
        }
        nav.append(
            button('Trang trước', page - 1),
            ' ' + (page + 1) + ' / ' + Math.ceil(matching.length) + ' ',
            button('Trang sau', page + 1)
        )
        container.prepend(nav)
    }
    container.innerHTML = ''

    if (!filtered.length) {
        const allEmpty = (state.dashboard?.vouchers?.length ?? 0) === 0
        container.innerHTML = `
          <div class="empty-box">
            <h4>${allEmpty ? 'Chưa có voucher quy đổi nào được ghi nhận' : 'Không có voucher khớp bộ lọc'}</h4>
            <p>${allEmpty ? 'Kho voucher của bạn chỉ hiển thị dữ liệu thật (không dùng dữ liệu mẫu). Bạn có thể thêm voucher thủ công hoặc chạy tiến trình thu thập tự động từ Microsoft Rewards.' : 'Hãy thử nới lỏng từ khóa tìm kiếm hoặc chọn Tất cả tài khoản.'}</p>
            <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap">
              <button type="button" class="btn btn-primary" id="btnEmptyAdd">+ Ghi nhận Voucher thật</button>
            </div>
          </div>`
        container.querySelector('#btnEmptyAdd')?.addEventListener('click', () => openVoucherModal())
        return
    }

    if (state.voucherViewMode === 'table') {
        const wrap = document.createElement('div')
        wrap.className = 'table-wrap'
        wrap.innerHTML = `
          <table class="voucher-table">
            <thead>
              <tr>
                <th>Thương hiệu &amp; Mệnh giá</th>
                <th>Tài khoản đổi</th>
                <th>Mã Code / PIN</th>
                <th>Điểm đổi</th>
                <th>Trạng thái</th>
                <th>Ngày đổi</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              ${filtered
                  .map(
                      v => `
                <tr>
                  <td>
                    <b style="display:block">${esc(v.brand)} · ${esc(v.valueLabel)}</b>
                    <small style="color:var(--fg-muted)">${esc(v.title)}</small>
                  </td>
                  <td class="mono" style="font-size:12px">${esc(v.accountEmail)}</td>
                  <td>
<button type="button" class="btn btn-sm" data-reveal="${esc(v.id)}">Mở mã</button>
                  </td>
                  <td class="mono">${formatNumber(v.pointsSpent)} pts</td>
                  <td>
                    <span class="badge ${v.status === 'available' ? 'badge-ok' : v.status === 'pending' ? 'badge-warn' : ''}">
                      ${v.status === 'available' ? 'Chưa dùng' : v.status === 'used' ? 'Đã dùng' : 'Đang chờ'}
                    </span>
                  </td>
                  <td class="mono" style="font-size:12px">${new Date(v.redeemedAt).toLocaleDateString('vi-VN')}</td>
                  <td>
                    <div style="display:flex;gap:6px;flex-wrap:wrap">
                      <button type="button" class="btn btn-sm btn-ghost" data-toggle-status="${esc(v.id)}">${v.status === 'used' ? 'Khôi phục' : 'Đã dùng'}</button>
                      <button type="button" class="btn btn-sm btn-danger-soft" data-delete-voucher="${esc(v.id)}">Xóa</button>
                    </div>
                  </td>
                </tr>`
                  )
                  .join('')}
            </tbody>
          </table>`
        container.appendChild(wrap)
        controls()
        return
    }

    const grid = document.createElement('div')
    grid.className = 'vouchers-grid'
    filtered.forEach(v => grid.appendChild(createVoucherTicketElement(v)))
    container.appendChild(grid)
    controls()
}

/* ── 9. Render Analytics & Bot Config ── */
