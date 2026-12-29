import { esc, formatVnd, formatNumber, formatRelativeTime } from './format.js'
export const AVATAR_COLORS = ['#7C6CF2', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#6366F1']

export function createAccountCardHtml(acc, idx) {
    const color = AVATAR_COLORS[idx % AVATAR_COLORS.length]
    const initial = acc.initials || acc.email.charAt(0).toUpperCase()
    const avatarInner = acc.avatarUrl
        ? `<img src="${esc(acc.avatarUrl)}" alt="${esc(acc.alias)}" loading="lazy" /><span>${esc(initial)}</span>`
        : `<span>${esc(initial)}</span>`
    const dSess = acc.sessions.desktop
    const mSess = acc.sessions.mobile
    const pct = Math.min(100, Math.round((acc.points.balance / Math.max(1, acc.targetPoints)) * 100))
    const c = acc.points.counters
    const pcCounter = c?.pcSearch ? `${c.pcSearch.progress}/${c.pcSearch.max}` : '—'
    const mobCounter = c?.mobileSearch ? `${c.mobileSearch.progress}/${c.mobileSearch.max}` : '—'
    const dailyCounter = c?.dailyPoint ? `${c.dailyPoint.progress} pts` : '—'

    return `
    <article class="account-card">
      <div class="acc-top">
        <div class="acc-identity">
          <div class="acc-avatar" style="background:${color}" aria-hidden="true">${avatarInner}</div>
          <div class="acc-meta">
            <div class="acc-alias-row">
              <span class="acc-alias">${esc(acc.alias)}</span>
              <span class="badge">Slot #${acc.index}</span>
              ${acc.resolvedRegion ? `<span class="badge badge-region">${esc(acc.resolvedRegion)}</span>` : ''}
              ${acc.points.level ? `<span class="badge badge-ok">Level ${esc(acc.points.level)}</span>` : ''}
              ${acc.points.streakDays !== null ? `<span class="badge badge-warn">Streak: ${esc(acc.points.streakDays)} ngày</span>` : ''}
            </div>
            <div class="acc-email mono" title="${esc(acc.email)}">${esc(acc.email)}</div>
          </div>
        </div>
        <div style="display:flex;gap:4px">
          <button type="button" class="btn btn-sm btn-ghost" data-sync-account="${esc(acc.email)}" title="Thu thập điểm từ Microsoft Rewards">
            Đồng bộ
          </button>
          <button type="button" class="btn btn-sm btn-ghost" data-edit-account="${esc(acc.email)}" title="Sửa số dư điểm & ghi chú">
            Sửa
          </button>
        </div>
      </div>

      <div class="session-grid">
        <div class="session-box">
          <div class="session-box-head">
            <span class="session-platform">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>
              Desktop · PC Search: <b class="mono">${esc(pcCounter)}</b>
            </span>
            <span style="color:${dSess?.hasStorageState ? 'var(--status-ok)' : 'var(--status-warn)'}">
              ${dSess?.hasStorageState ? `${dSess.cookieCount} cookies` : 'Chưa lưu'}
            </span>
          </div>
          <div class="session-detail">${dSess?.updatedAt ? `Phiên cập nhật ${formatRelativeTime(dSess.updatedAt)}` : 'Chưa đăng nhập'}</div>
        </div>

        <div class="session-box">
          <div class="session-box-head">
            <span class="session-platform">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/></svg>
              Mobile · Search: <b class="mono">${esc(mobCounter)}</b>
            </span>
            <span style="color:${mSess?.hasStorageState ? 'var(--status-ok)' : 'var(--status-warn)'}">
              ${mSess?.hasStorageState ? `${mSess.cookieCount} cookies` : 'Chưa lưu'}
            </span>
          </div>
          <div class="session-detail">${mSess?.updatedAt ? `Phiên cập nhật ${formatRelativeTime(mSess.updatedAt)}` : 'Chưa đăng nhập'}</div>
        </div>
      </div>

      <div class="goal-box">
        <div class="goal-row">
          <div>
            <span class="goal-pts mono">${formatNumber(acc.points.balance)}</span>
            <span class="goal-target"> / ${formatNumber(acc.targetPoints)} pts · ${esc(acc.goalTitle || 'mục tiêu đổi quà')}</span>
          </div>
          <span class="mono" style="font-size:12px;font-weight:700;color:var(--brand-primary)">${pct}%</span>
        </div>
        <div class="goal-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
          <div class="goal-fill" style="width:${pct}%"></div>
        </div>
        <div style="margin-top:8px;display:flex;justify-content:space-between;font-size:11.5px;color:var(--fg-muted);flex-wrap:wrap;gap:6px">
          <span>${acc.points.estimated ? 'Tích lũy ước tính' : 'Tổng tích lũy'}: <b class="mono" style="color:var(--fg-primary)">${formatNumber(acc.points.lifetimeEarn)} pts</b></span>
          <span>Điểm hôm nay: <b class="mono" style="color:var(--status-ok)">${esc(dailyCounter)}</b></span>
<span>Nguồn: ${{ manual: 'Nhập tay', live: 'Trực tiếp', sync: 'Đồng bộ', history: 'Lịch sử' }[acc.points.balanceSource] ?? 'Chưa biết'}</span>
${acc.points.stale ? '<span class="badge badge-warn">Dữ liệu cũ · Lần thử ' + formatRelativeTime(acc.points.lastAttemptAt) + '</span>' : ''}
          ${acc.points.syncedAt ? `<span>Thành công: ${formatRelativeTime(acc.points.syncedAt)}</span>` : ''}
        </div>
        ${acc.notes ? `<div style="margin-top:6px;font-size:11.5px;color:var(--fg-muted)">${esc(acc.notes)}</div>` : ''}
      </div>

      <div class="acc-stats-strip">
        <div class="acc-stat-item">
          <small>Voucher đã đổi</small>
          <b class="mono">${acc.vouchersSummary.total} (${acc.vouchersSummary.available} sẵn dùng)</b>
        </div>
        <div class="acc-stat-item">
          <small>Điểm đã quy đổi</small>
          <b class="mono">${formatNumber(acc.points.lifetimeRedeemed ?? acc.vouchersSummary.pointsSpent)} pts</b>
        </div>
        <div class="acc-stat-item">
          <small>Tổng mệnh giá</small>
          <b class="mono" style="color:var(--status-ok)">${formatVnd(acc.vouchersSummary.valueVnd)}</b>
        </div>
      </div>

      <div class="acc-footer">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <span class="badge">${acc.sessions.bothReady ? 'Đã lưu 2/2 phiên' : 'Thiếu phiên'}</span>
          <span class="badge">${acc.points.syncSource ? `Nguồn: ${esc(acc.points.syncSource)}` : 'Chưa đồng bộ live'}</span>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn btn-sm" data-run-account="${acc.index}" title="Chạy cày điểm riêng tài khoản này">&#9654; Chạy bot</button>
          <button type="button" class="btn btn-sm" data-regen-account="${acc.index}" title="Làm mới phiên đăng nhập Desktop & Mobile">&#8635; Phiên</button>
          <button type="button" class="btn btn-sm btn-primary" data-redeem-for="${esc(acc.email)}">+ Voucher</button>
        </div>
      </div>
    </article>`
}
