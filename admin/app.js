import { state } from './state.js'
import { esc, formatNumber, formatVnd } from './format.js'
import { apiRequest, revealVoucher } from './client.js'
import { createRunner } from './runner.js'
import { AVATAR_COLORS, createAccountCardHtml } from './accounts.js'
import { createVoucherTicketElement, renderVoucherVault } from './vouchers.js'
/* Lucian UX/UI Prompt #426 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#426 */
/* Lucian UX/UI Prompt #416 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#416 */
/* Lucian UX/UI Prompt #298 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#298 */
/* Lucian UX/UI Prompt #095 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#095 */
/* Lucian UX/UI Prompt #430 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#430 */
/* Lucian UX/UI Prompt #070 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#070 */
/* Lucian UX/UI Prompt #219 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#219 */
/* Lucian UX/UI Prompt #454 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#454 */
/* Lucian UX/UI Prompt #083 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#083 */
/* Lucian UX/UI Prompt #438 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#438 */
/* Lucian UX/UI Prompt #098 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#098 */
/* Lucian UX/UI Prompt #166 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#166 */

/* ── 0. Lenis Smooth Scroll Engine (Official window.Lenis + Built-in Local Fallback) ── */
class BuiltinLenis {
    constructor(opts = {}) {
        this.lerp = opts.lerp ?? 0.1
        this.wheelMultiplier = opts.wheelMultiplier ?? 1
        this.smoothWheel = opts.smoothWheel !== false
        this.isStopped = false
        this.targetScroll = window.scrollY || 0
        this.animatedScroll = this.targetScroll
        this.velocity = 0
        this.direction = 0
        this.listeners = new Set()

        document.documentElement.classList.add('lenis', 'lenis-smooth')

        this._onWheel = e => {
            if (this.isStopped || !this.smoothWheel) return
            if (e.ctrlKey || e.metaKey) return
            if (e.target.closest?.('[data-lenis-prevent]')) return
            e.preventDefault()
            const limit = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
            const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1)
            this.targetScroll = Math.max(0, Math.min(limit, this.targetScroll + delta * this.wheelMultiplier))
        }

        this._onNativeScroll = () => {
            if (Math.abs(window.scrollY - this.animatedScroll) > 2) {
                this.targetScroll = window.scrollY
                this.animatedScroll = window.scrollY
            }
        }

        window.addEventListener('wheel', this._onWheel, { passive: false })
        window.addEventListener('scroll', this._onNativeScroll, { passive: true })
    }

    on(event, cb) {
        if (event === 'scroll' && typeof cb === 'function') this.listeners.add(cb)
    }

    stop() {
        this.isStopped = true
        document.documentElement.classList.add('lenis-stopped')
    }

    start() {
        this.isStopped = false
        this.targetScroll = window.scrollY || 0
        this.animatedScroll = this.targetScroll
        document.documentElement.classList.remove('lenis-stopped')
    }

    scrollTo(target, opts = {}) {
        const limit = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
        let dest = 0
        if (typeof target === 'number') dest = target
        else if (typeof target === 'string') {
            const el = document.querySelector(target)
            if (el) dest = el.getBoundingClientRect().top + window.scrollY + (opts.offset ?? 0)
        } else if (target instanceof HTMLElement) {
            dest = target.getBoundingClientRect().top + window.scrollY + (opts.offset ?? 0)
        }
        this.targetScroll = Math.max(0, Math.min(limit, dest))
        if (opts.immediate) {
            this.animatedScroll = this.targetScroll
            window.scrollTo(0, this.animatedScroll)
        }
    }

    raf() {
        if (this.isStopped) return
        const limit = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
        this.targetScroll = Math.max(0, Math.min(limit, this.targetScroll))
        const diff = this.targetScroll - this.animatedScroll
        if (Math.abs(diff) > 0.15) {
            const prev = this.animatedScroll
            this.animatedScroll += diff * this.lerp
            this.velocity = this.animatedScroll - prev
            this.direction = Math.sign(diff)
            window.scrollTo(0, Math.round(this.animatedScroll * 100) / 100)
            const progress = limit > 0 ? this.animatedScroll / limit : 0
            this.listeners.forEach(cb =>
                cb({
                    scroll: this.animatedScroll,
                    limit,
                    velocity: this.velocity,
                    direction: this.direction,
                    progress
                })
            )
        } else if (diff !== 0) {
            this.animatedScroll = this.targetScroll
            this.velocity = 0
            const progress = limit > 0 ? this.animatedScroll / limit : 0
            this.listeners.forEach(cb =>
                cb({
                    scroll: this.animatedScroll,
                    limit,
                    velocity: 0,
                    direction: 0,
                    progress
                })
            )
        }
    }
}

const lenisController = (() => {
    const rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const progressBar = document.getElementById('lenisProgressBar')
    const badge = document.getElementById('lenisStatusBadge')
    let instance = null

    if (!rm) {
        const LenisCtor = typeof window.Lenis === 'function' ? window.Lenis : BuiltinLenis
        instance = new LenisCtor({
            duration: 1.15,
            lerp: 0.1,
            easing: t => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
            smoothWheel: true,
            wheelMultiplier: 1,
            touchMultiplier: 1.5
        })

        instance.on('scroll', ({ progress = 0 }) => {
            if (progressBar) {
                progressBar.style.setProperty('--scroll-progress', Math.max(0, Math.min(1, progress)).toFixed(4))
            }
        })

        const rafLoop = time => {
            instance.raf(time)
            requestAnimationFrame(rafLoop)
        }
        requestAnimationFrame(rafLoop)
    } else if (badge) {
        badge.textContent = 'Native Scroll'
    }

    return {
        stop: () => instance?.stop(),
        start: () => instance?.start(),
        scrollToTop: () => instance?.scrollTo(0)
    }
})()

const toastController = (() => {
    const zone = document.getElementById('toastZone')
    const live = document.getElementById('toastLive')
    const ICONS = {
        ok: '<svg viewBox="0 0 18 18"><path d="M4 9.4l3.2 3.2L14 5.6"/></svg>',
        err: '<svg viewBox="0 0 18 18"><path d="M9 5v5M9 13h.01"/></svg>',
        info: '<svg viewBox="0 0 18 18"><path d="M3.5 4.5h11v7h-6l-3 2.5v-2.5h-2z"/></svg>'
    }
    const COLORS = {
        ok: 'var(--ux-mint)',
        err: 'var(--ux-danger)',
        info: 'var(--ux-accent)'
    }
    const list = []
    let open = false
    const DUR = 4200

    function layout() {
        let acc = 0
        list.forEach((t, i) => {
            const el = t.el
            el.classList.toggle('back', !open && i > 0)
            if (open) {
                el.style.setProperty('--y', `${-acc}px`)
                el.style.setProperty('--s', '1')
                el.style.setProperty('--o', '1')
                acc += el.offsetHeight + 8
            } else {
                el.style.setProperty('--y', `${-(i * 14)}px`)
                el.style.setProperty('--s', (1 - i * 0.06).toFixed(2))
                el.style.setProperty('--o', i > 2 ? '0' : '1')
            }
            el.style.zIndex = String(50 - i)
            el.inert = !open && i > 0
        })
    }

    function remove(t, dir) {
        const i = list.indexOf(t)
        if (i < 0) return
        list.splice(i, 1)
        t.el.classList.add('leave')
        if (dir) {
            t.el.style.setProperty('--dir', String(dir))
            t.el.classList.add('side')
        }
        setTimeout(() => t.el.remove(), 450)
        layout()
    }

    function push(kind, title, subtitle) {
        const color = COLORS[kind] ?? COLORS.info
        const el = document.createElement('div')
        el.className = 'u070-t enter'
        el.style.setProperty('--c', color)
        el.setAttribute('role', kind === 'err' ? 'alert' : 'status')
        el.innerHTML =
            `<span class="u070-ic" aria-hidden="true">${ICONS[kind] ?? ICONS.info}</span>` +
            `<span class="u070-tx"><b>${esc(title)}</b><small>${esc(subtitle)}</small></span>` +
            '<button class="u070-x" type="button" aria-label="Đóng thông báo"><svg viewBox="0 0 14 14"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7"/></svg></button>' +
            '<span class="u070-bar" aria-hidden="true"></span>'

        const item = { el, left: DUR }
        zone.appendChild(el)
        list.unshift(item)
        void el.offsetWidth
        el.classList.remove('enter')
        layout()
        live.textContent = title

        el.querySelector('.u070-x').addEventListener('click', () => remove(item))

        let sx = 0
        let dx = 0
        let down = false
        el.addEventListener('pointerdown', e => {
            if (e.target.closest('button')) return
            down = true
            sx = e.clientX
            dx = 0
            el.setPointerCapture(e.pointerId)
            el.classList.add('drag')
        })
        el.addEventListener('pointermove', e => {
            if (!down) return
            dx = e.clientX - sx
            el.style.setProperty('--dx', `${dx}px`)
            el.style.setProperty('--o', String(Math.max(0.2, 1 - Math.abs(dx) / 260)))
        })
        const end = () => {
            if (!down) return
            down = false
            el.classList.remove('drag')
            if (Math.abs(dx) > 90) remove(item, dx > 0 ? 1 : -1)
            else {
                el.style.setProperty('--dx', '0px')
                layout()
            }
        }
        el.addEventListener('pointerup', end)
        el.addEventListener('pointercancel', end)
    }

    let last = performance.now()
    const loop = now => {
        const dt = now - last
        last = now
        if (!open) {
            list.slice().forEach((t, i) => {
                if (i > 0) return
                t.left -= dt
                t.el.style.setProperty('--left', Math.max(0, t.left / DUR).toFixed(3))
                if (t.left <= 0) remove(t)
            })
        }
        requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)

    zone.addEventListener('pointerenter', () => {
        open = true
        layout()
    })
    zone.addEventListener('pointerleave', () => {
        open = false
        layout()
    })

    return { push }
})()

/* ── 2. Lucian #219 Circular-Reveal Theme Switcher ── */
function initThemeToggle() {
    const saved = localStorage.getItem('rewards_admin_theme')
    if (saved === 'light' || saved === 'dark') {
        document.documentElement.setAttribute('data-theme', saved)
    }
    const btn = document.getElementById('btnThemeToggle')
    btn.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'
        const next = current === 'dark' ? 'light' : 'dark'
        const rect = btn.getBoundingClientRect()
        const cx = Math.round(rect.left + rect.width / 2)
        const cy = Math.round(rect.top + rect.height / 2)
        const maxR = Math.hypot(Math.max(cx, window.innerWidth - cx), Math.max(cy, window.innerHeight - cy))

        document.documentElement.style.setProperty('--vt-x', `${cx}px`)
        document.documentElement.style.setProperty('--vt-y', `${cy}px`)
        document.documentElement.style.setProperty('--vt-r', `${Math.ceil(maxR)}px`)

        const apply = () => {
            document.documentElement.setAttribute('data-theme', next)
            localStorage.setItem('rewards_admin_theme', next)
        }

        const rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        if (!rm && document.startViewTransition) {
            document.startViewTransition(apply)
        } else {
            apply()
        }
    })
}

/* ── 3. Lucian #416 Segmented Navigation Tabs ── */
function initNavigationTabs() {
    const tl = document.getElementById('mainTablist')
    const th = document.getElementById('mainTabThumb')
    const tabs = Array.from(tl.querySelectorAll('.u416-tab'))
    const views = ['overview', 'accounts', 'vouchers', 'runner', 'analytics'].map(id =>
        document.getElementById(`view-${id}`)
    )

    let cur = 0

    function updateThumb(idx, dir) {
        const t = tabs[idx]
        if (!t) return
        const W = tl.clientWidth
        th.style.setProperty('--tl', dir > 0 ? '.56s' : '.36s')
        th.style.setProperty('--tr', dir > 0 ? '.36s' : '.56s')
        th.style.setProperty('--l', `${t.offsetLeft}px`)
        th.style.setProperty('--r', `${Math.max(4, W - t.offsetLeft - t.offsetWidth)}px`)
    }

    function selectTab(idx, focus = false) {
        if (idx < 0 || idx >= tabs.length) return
        const dir = idx >= cur ? 1 : -1
        cur = idx
        state.activeTab = tabs[idx].dataset.tab

        tabs.forEach((t, k) => {
            const selected = k === idx
            t.setAttribute('aria-selected', String(selected))
            t.tabIndex = selected ? 0 : -1
            views[k].hidden = !selected
        })
        updateThumb(idx, dir)
        lenisController.scrollToTop()
        if (focus) tabs[idx].focus({ preventScroll: true })
    }

    tabs.forEach((t, idx) => {
        t.addEventListener('click', () => selectTab(idx, false))
    })

    tl.addEventListener('keydown', e => {
        const n = tabs.length
        const next =
            e.key === 'ArrowRight'
                ? cur + 1
                : e.key === 'ArrowLeft'
                  ? cur - 1
                  : e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? n - 1
                      : null
        if (next === null) return
        e.preventDefault()
        selectTab((next + n) % n, true)
    })

    document.querySelectorAll('[data-goto-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
            const target = btn.getAttribute('data-goto-tab')
            const idx = tabs.findIndex(t => t.dataset.tab === target)
            if (idx >= 0) selectTab(idx, false)
        })
    })

    window.addEventListener('resize', () => {
        th.style.transition = 'none'
        updateThumb(cur, 1)
        void th.offsetWidth
        th.style.transition = ''
    })

    requestAnimationFrame(() => {
        th.style.transition = 'none'
        updateThumb(0, 1)
        void th.offsetWidth
        th.style.transition = ''
    })

    return { refreshThumb: () => updateThumb(cur, 1), selectTab }
}

/* ── 4. Lucian #426 Rolling Odometer Stats Controller ── */
const DIGITS_HTML = '01234567890123456789'
    .split('')
    .map(d => `<b>${d}</b>`)
    .join('')

function renderRollingStats(summary, botConfig) {
    const strip = document.getElementById('kpiStrip')
    const values = {
        accounts: String(summary.totalAccounts),
        vouchers: String(summary.totalVouchers),
        points: formatNumber(summary.totalPointsRedeemed),
        value:
            summary.totalValueVnd >= 1_000_000
                ? `${(summary.totalValueVnd / 1_000_000).toFixed(2)}Tr`
                : summary.totalValueVnd > 0
                  ? `${Math.round(summary.totalValueVnd / 1000).toLocaleString('vi-VN')}K`
                  : '0₫'
    }

    document.getElementById('kpiSubSessions').textContent =
        `${summary.healthySessions}/${summary.totalExpectedSessions} phiên sẵn sàng`
    document.getElementById('kpiSubAvailable').textContent =
        `${summary.availableVouchers} mã sẵn sàng · ${summary.usedVouchers} đã dùng`
    document.getElementById('kpiSubBalance').textContent =
        `Số dư tích lũy: ${formatNumber(summary.totalPointsBalance)} pts`
    document.getElementById('kpiSubMode').textContent =
        `Chế độ bot: ${String(botConfig.rewardsMode || 'browser').toUpperCase()}`

    const rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    Array.from(strip.querySelectorAll('.u426-c')).forEach(li => {
        const key = li.dataset.kpi
        const valStr = values[key] ?? '0'
        if (li.dataset.renderedValue === valStr) return
        li.dataset.renderedValue = valStr

        const nEl = li.querySelector('.u426-n')
        nEl.innerHTML = ''
        nEl.setAttribute('aria-hidden', 'true')
        const label = li.querySelector('small')?.textContent ?? ''
        li.setAttribute('aria-label', `${valStr} ${label}`)

        const cols = []
        let k = 0
        valStr.split('').forEach(ch => {
            if (/\d/.test(ch)) {
                const col = document.createElement('span')
                col.className = 'u426-col'
                col.innerHTML = `<span>${DIGITS_HTML}</span>`
                col.firstChild.style.setProperty('--k', String(k++))
                col.firstChild.setAttribute('data-d', ch)
                nEl.appendChild(col)
                cols.push(col.firstChild)
            } else {
                const i = document.createElement('i')
                i.textContent = ch
                if (/[A-Za-z₫]/.test(ch)) i.className = 'unit'
                nEl.appendChild(i)
            }
        })

        const roll = fromVal => {
            cols.forEach(c => {
                const d = Number(c.getAttribute('data-d'))
                c.style.transition = 'none'
                c.style.setProperty('--d', String(fromVal === null ? d : fromVal))
            })
            void strip.offsetWidth
            cols.forEach(c => {
                c.style.transition = ''
                c.style.setProperty('--d', String(Number(c.getAttribute('data-d')) + 10))
            })
        }

        if (rm) {
            cols.forEach(c => c.style.setProperty('--d', String(Number(c.getAttribute('data-d')) + 10)))
        } else {
            requestAnimationFrame(() => roll(0))
        }

        let busy = 0
        li.onpointerenter = () => {
            if (rm || Date.now() - busy < 900) return
            busy = Date.now()
            roll(null)
        }
    })
}

/* ── 5. Lucian #095 Bar Chart That Changes Shape ── */
const chartController = (() => {
    const root = document.getElementById('overviewChart')
    const lab = root.querySelector('.u095-lab')
    const big = root.querySelector('.u095-v b')
    const dl = root.querySelector('.u095-dl')
    const segs = Array.from(root.querySelectorAll('.u095-seg button'))
    const grid = root.querySelector('.u095-grid')
    const bars = root.querySelector('.u095-bars')
    const avg = root.querySelector('.u095-avg')
    const tip = root.querySelector('.u095-tip')
    const ch = root.querySelector('.u095-ch')
    const rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const B = []
    for (let i = 0; i < 12; i++) {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'u095-b off'
        b.tabIndex = -1
        b.innerHTML = '<i></i><em></em>'
        bars.appendChild(b)
        B.push(b)
    }

    const G = [0, 1, 2, 3].map(k => {
        const g = document.createElement('div')
        g.className = 'u095-gl'
        g.style.bottom = `${((k / 3) * 100).toFixed(3)}%`
        g.innerHTML = '<span></span>'
        grid.appendChild(g)
        return g
    })

    let datasets = [
        {
            t: '7 ngày gần nhất',
            p: 'tổng kỳ này',
            l: ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'],
            f: ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Hôm nay'],
            v: [0, 0, 0, 0, 0, 0, 0]
        },
        {
            t: '4 tuần gần nhất',
            p: 'theo tuần',
            l: ['T1', 'T2', 'T3', 'T4'],
            f: ['Tuần 1', 'Tuần 2', 'Tuần 3', 'Tuần này'],
            v: [0, 0, 0, 0]
        },
        {
            t: '12 tháng',
            p: 'trong năm',
            l: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'],
            f: [
                'Tháng 1',
                'Tháng 2',
                'Tháng 3',
                'Tháng 4',
                'Tháng 5',
                'Tháng 6',
                'Tháng 7',
                'Tháng 8',
                'Tháng 9',
                'Tháng 10',
                'Tháng 11',
                'Tháng 12'
            ],
            v: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
        }
    ]

    let set = 0
    let act = -1
    let pin = -1
    let shown = 0
    let tw = 0

    function fmt(v) {
        const val = Math.round(v)
        if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}Tr ₫`
        if (val >= 1000) return `${Math.round(val / 1000).toLocaleString('vi-VN')}K ₫`
        return `${val}₫`
    }

    function axis(v) {
        if (!v) return '0'
        if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}Tr`
        return `${Math.round(v / 1000)}K`
    }

    function nice(m) {
        if (m <= 0) return 150000
        const p = Math.pow(10, Math.floor(Math.log10(m / 3)))
        const found = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k * 3 >= m) ?? 10 * p
        return found * 3
    }

    function roll(to) {
        cancelAnimationFrame(tw)
        const from = shown
        const t0 = performance.now()
        const dur = rm ? 1 : 380
        const frame = n => {
            const k = Math.min(1, (n - t0) / dur)
            const e = 1 - Math.pow(1 - k, 3)
            shown = from + (to - from) * e
            big.textContent = fmt(shown)
            if (k < 1) tw = requestAnimationFrame(frame)
        }
        frame(t0)
    }

    function header() {
        const d = datasets[set]
        const idx = act >= 0 ? act : pin
        if (idx >= 0) {
            lab.textContent = d.f[idx]
            roll(d.v[idx])
            const prev = idx > 0 ? d.v[idx - 1] : 0
            if (idx > 0 && prev > 0) {
                const ratio = Math.round(((d.v[idx] - prev) / prev) * 100)
                dl.textContent = `${ratio >= 0 ? '+' : ''}${ratio}% so với kỳ trước`
                dl.classList.toggle('dn', ratio < 0)
            } else {
                dl.textContent = d.v[idx] > 0 ? 'Có phát sinh quy đổi' : 'Chưa đổi quà'
                dl.classList.remove('dn')
            }
        } else {
            const sum = d.v.reduce((a, b) => a + b, 0)
            lab.textContent = d.t
            roll(sum)
            const nonZero = d.v.filter(x => x > 0).length
            dl.textContent = `${nonZero} mốc phát sinh`
            dl.classList.remove('dn')
        }
    }

    function draw(k, first = false) {
        set = k
        act = -1
        pin = -1
        const d = datasets[k]
        const n = d.v.length
        const rawMax = Math.max(...d.v, 0)
        const max = nice(rawMax)
        const mean = d.v.reduce((a, b) => a + b, 0) / n

        segs.forEach((s, j) => s.setAttribute('aria-pressed', String(j === k)))
        root.querySelector('.u095-seg').style.setProperty('--k', String(k))

        B.forEach((b, j) => {
            const on = j < n
            b.classList.toggle('off', !on)
            b.classList.remove('on', 'pin')
            b.classList.toggle('last', j === n - 1)
            b.style.setProperty('--d', String(j))
            b.style.setProperty('--pad', n > 8 ? '2.5px' : '5px')
            if (on) {
                b.querySelector('em').textContent = d.l[j]
                b.setAttribute('aria-label', `${d.f[j]}: ${fmt(d.v[j])}`)
                const h = d.v[j] > 0 ? Math.max(0.05, d.v[j] / max) : 0.025
                b.style.setProperty('--h', first ? '0' : h.toFixed(3))
            } else {
                b.style.setProperty('--h', '0')
            }
            b.tabIndex = on && j === n - 1 ? 0 : -1
        })

        if (first) {
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    B.forEach((b, j) => {
                        if (j < n) {
                            const h = d.v[j] > 0 ? Math.max(0.05, d.v[j] / max) : 0.025
                            b.style.setProperty('--h', h.toFixed(3))
                        }
                    })
                })
            })
        }

        G.forEach((g, j) => {
            g.firstChild.textContent = axis((max * j) / 3)
            g.firstChild.style.opacity = Math.abs(j / 3 - mean / max) < 0.07 ? '0' : '1'
        })
        avg.style.setProperty('--a', (mean / max).toFixed(3))
        root.classList.remove('has')
        header()
    }

    function show(j) {
        act = j
        B.forEach((b, k) => b.classList.toggle('on', k === j || (j < 0 && k === pin)))
        const idx = j >= 0 ? j : pin
        root.classList.toggle('has', idx >= 0)
        if (idx >= 0) {
            const d = datasets[set]
            const b = B[idx]
            tip.firstChild.textContent = fmt(d.v[idx])
            tip.querySelector('small').textContent = ''
            const cw = ch.clientWidth
            const tw2 = tip.offsetWidth
            const cx = b.offsetLeft + b.offsetWidth / 2
            const hh = parseFloat(b.style.getPropertyValue('--h') || '0') * (ch.clientHeight - 26)
            tip.style.setProperty('--tx', `${Math.max(0, Math.min(cw - tw2, cx - tw2 / 2)).toFixed(1)}px`)
            tip.style.setProperty('--ty', `${Math.max(-4, ch.clientHeight - 26 - hh - 34).toFixed(1)}px`)
        }
        header()
    }

    function idxAt(x) {
        const n = datasets[set].v.length
        let best = 0
        for (let j = 0; j < n; j++) {
            const r = B[j].getBoundingClientRect()
            if (x >= r.left) best = j
        }
        return best
    }

    bars.addEventListener('pointermove', e => show(idxAt(e.clientX)))
    bars.addEventListener('pointerleave', () => show(-1))
    bars.addEventListener('click', e => {
        const b = e.target.closest('.u095-b')
        if (!b) return
        const j = B.indexOf(b)
        pin = pin === j ? -1 : j
        B.forEach((x, k) => x.classList.toggle('pin', k === pin))
        show(j)
    })
    bars.addEventListener('keydown', e => {
        const n = datasets[set].v.length
        const j = B.indexOf(document.activeElement)
        const to =
            e.key === 'ArrowRight'
                ? j + 1
                : e.key === 'ArrowLeft'
                  ? j - 1
                  : e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? n - 1
                      : null
        if (to === null) return
        e.preventDefault()
        const clamped = Math.max(0, Math.min(n - 1, to))
        B.forEach((b, k) => {
            b.tabIndex = k === clamped ? 0 : -1
        })
        B[clamped].focus()
        show(clamped)
    })
    segs.forEach((s, k) =>
        s.addEventListener('click', () => {
            if (k !== set) draw(k, false)
        })
    )

    function updateFromVouchers(vouchers) {
        const now = new Date()
        const dayMs = 86_400_000

        const dayLabels = []
        const dayFull = []
        const dayVals = [0, 0, 0, 0, 0, 0, 0]
        const dowNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

        for (let i = 6; i >= 0; i--) {
            const d = new Date(now.getTime() - i * dayMs)
            dayLabels.push(i === 0 ? 'Nay' : dowNames[d.getDay()])
            dayFull.push(d.toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit' }))
        }

        const weekVals = [0, 0, 0, 0]
        const monthVals = new Array(12).fill(0)

        for (const v of vouchers) {
            const amt = Number(v.amountVnd) || 0
            const dt = new Date(v.redeemedAt || now)
            const diffDays = Math.floor((now.getTime() - dt.getTime()) / dayMs)
            if (diffDays >= 0 && diffDays < 7) {
                dayVals[6 - diffDays] += amt
            }
            if (diffDays >= 0 && diffDays < 28) {
                const wkIdx = 3 - Math.min(3, Math.floor(diffDays / 7))
                weekVals[wkIdx] += amt
            }
            if (dt.getFullYear() === now.getFullYear()) {
                monthVals[dt.getMonth()] += amt
            }
        }

        datasets = [
            { t: '7 ngày gần nhất', p: 'tổng 7 ngày', l: dayLabels, f: dayFull, v: dayVals },
            {
                t: '4 tuần gần nhất',
                p: 'tổng 4 tuần',
                l: ['T-3', 'T-2', 'T-1', 'Tuần này'],
                f: ['3 tuần trước', '2 tuần trước', 'Tuần trước', 'Tuần này'],
                v: weekVals
            },
            {
                t: `Năm ${now.getFullYear()}`,
                p: 'cả năm',
                l: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'],
                f: [
                    'Tháng 1',
                    'Tháng 2',
                    'Tháng 3',
                    'Tháng 4',
                    'Tháng 5',
                    'Tháng 6',
                    'Tháng 7',
                    'Tháng 8',
                    'Tháng 9',
                    'Tháng 10',
                    'Tháng 11',
                    'Tháng 12'
                ],
                v: monthVals
            }
        ]
        draw(set, false)
    }

    return { updateFromVouchers }
})()

/* ── 6. Lucian #430 Searchable Account Combobox Filter ── */
const accountFilterPicker = (() => {
    const root = document.getElementById('accountFilterPicker')
    const tr = root.querySelector('.u430-tr')
    const who = root.querySelector('.u430-who')
    const input = root.querySelector('.u430-q')
    const lb = root.querySelector('.u430-lb')
    const live = root.querySelector('.u430-live')
    const uid = 'u430-acc'
    lb.id = `${uid}-lb`
    input.setAttribute('aria-controls', lb.id)

    let items = [{ key: 'all', label: 'Tất cả tài khoản', sub: 'Hiển thị toàn bộ kho voucher', color: '#6366F1' }]
    let sel = 0
    let shown = []
    let act = -1

    function av(item) {
        if (item.avatarUrl) {
            return `<span class="u430-av" style="--c:${item.color}" aria-hidden="true"><img src="${esc(item.avatarUrl)}" alt="" loading="lazy" /></span>`
        }
        const ch = item.key === 'all' ? '★' : item.initials || item.label.charAt(0).toUpperCase()
        return `<span class="u430-av" style="--c:${item.color}" aria-hidden="true">${esc(ch)}</span>`
    }

    function updateTrigger(anim) {
        const item = items[sel] ?? items[0]
        who.innerHTML = `${av(item)}<span class="u430-tx"><b>${esc(item.label)}</b><small>${esc(item.sub)}</small></span>`
        if (anim) {
            tr.classList.remove('is-new')
            void tr.offsetWidth
            tr.classList.add('is-new')
        }
    }

    function paint() {
        const opts = Array.from(lb.querySelectorAll('.u430-o'))
        opts.forEach((o, i) => o.classList.toggle('is-act', i === act))
        if (opts[act]) input.setAttribute('aria-activedescendant', opts[act].id)
        else input.removeAttribute('aria-activedescendant')
    }

    function render(stagger) {
        const q = input.value.trim().toLowerCase()
        shown = []
        lb.innerHTML =
            items
                .map((item, k) => {
                    const idx1 = item.label.toLowerCase().indexOf(q)
                    const idx2 = item.sub.toLowerCase().indexOf(q)
                    if (q && idx1 < 0 && idx2 < 0) return ''
                    const n = shown.push(k) - 1
                    const highlighted =
                        idx1 >= 0 && q
                            ? `${esc(item.label.slice(0, idx1))}<mark>${esc(item.label.slice(idx1, idx1 + q.length))}</mark>${esc(item.label.slice(idx1 + q.length))}`
                            : esc(item.label)
                    return `<div class="u430-o" role="option" id="${uid}-${k}" data-k="${k}" aria-selected="${k === sel}" style="--i:${n}${stagger ? '' : ';animation:none'}">${av(item)}<b>${highlighted}</b><svg class="u430-ck" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></div>`
                })
                .join('') || '<div class="u430-no">Không tìm thấy tài khoản phù hợp</div>'

        act = q ? (shown.length ? 0 : -1) : shown.indexOf(sel)
        paint()
    }

    function setOpen(v, focus = false) {
        root.classList.toggle('is-open', v)
        tr.setAttribute('aria-expanded', String(v))
        input.setAttribute('aria-expanded', String(v))
        if (v) {
            input.value = ''
            render(true)
            if (focus) input.focus({ preventScroll: true })
        } else if (focus) {
            tr.focus({ preventScroll: true })
        }
    }

    function choose(k, focus = false) {
        sel = k
        state.selectedAccountFilter = items[k]?.key ?? 'all'
        Array.from(lb.querySelectorAll('.u430-o')).forEach(o => {
            o.setAttribute('aria-selected', String(Number(o.dataset.k) === k))
        })
        live.textContent = `Đã chọn: ${items[k]?.label ?? ''}`
        renderVoucherVault(openVoucherModal)
        setTimeout(() => {
            setOpen(false, focus)
            updateTrigger(true)
        }, 220)
    }

    tr.addEventListener('click', () => setOpen(!root.classList.contains('is-open'), true))
    tr.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true, true)
        }
    })
    input.addEventListener('input', () => render(false))
    input.addEventListener('keydown', e => {
        const opts = lb.querySelectorAll('.u430-o')
        const n = opts.length
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (n) {
                act = (act + (e.key === 'ArrowDown' ? 1 : -1) + n) % n
                paint()
            }
        } else if (e.key === 'Enter') {
            e.preventDefault()
            if (opts[act]) choose(Number(opts[act].dataset.k), true)
        } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            setOpen(false, true)
        }
    })
    root.querySelector('.u430-pop').addEventListener('mousedown', e => {
        if (e.target !== input) e.preventDefault()
    })
    lb.addEventListener('pointermove', e => {
        const o = e.target.closest('.u430-o')
        if (!o) return
        const idx = Array.from(lb.querySelectorAll('.u430-o')).indexOf(o)
        if (idx !== act) {
            act = idx
            paint()
        }
    })
    lb.addEventListener('click', e => {
        const o = e.target.closest('.u430-o')
        if (o) choose(Number(o.dataset.k), false)
    })
    document.addEventListener('pointerdown', e => {
        if (root.classList.contains('is-open') && !root.contains(e.target)) setOpen(false)
    })

    function setAccounts(accounts) {
        const prevKey = items[sel]?.key ?? 'all'
        items = [
            {
                key: 'all',
                label: 'Tất cả tài khoản',
                sub: `${accounts.length} tài khoản được cấu hình`,
                color: '#6366F1'
            },
            ...accounts.map((a, idx) => ({
                key: a.email.toLowerCase(),
                label: a.email,
                sub: `${a.alias} · ${a.vouchersSummary.total} voucher`,
                avatarUrl: a.avatarUrl || null,
                initials: a.initials || a.email.charAt(0).toUpperCase(),
                color: AVATAR_COLORS[idx % AVATAR_COLORS.length]
            }))
        ]
        const foundIdx = items.findIndex(it => it.key === prevKey)
        sel = foundIdx >= 0 ? foundIdx : 0
        state.selectedAccountFilter = items[sel].key
        updateTrigger(false)
        render(false)
    }

    return { setAccounts }
})()

/* ── 7. Render Account Cards ── */
/* ── 8. Render Lucian #298 Tear-off Discount Coupon Cards ── */
function renderAnalyticsAndConfig(data) {
    const breakdownEl = document.getElementById('analyticsBreakdown')
    const totalVnd = Math.max(1, data.summary.totalValueVnd)

    const byBrand = new Map()
    for (const v of data.vouchers) {
        const cur = byBrand.get(v.brand) ?? { count: 0, vnd: 0, pts: 0 }
        cur.count += 1
        cur.vnd += Number(v.amountVnd) || 0
        cur.pts += Number(v.pointsSpent) || 0
        byBrand.set(v.brand, cur)
    }

    const brandRows = Array.from(byBrand.entries()).sort((a, b) => b[1].vnd - a[1].vnd)

    breakdownEl.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:10px">
        <div style="font-size:12px;font-weight:700;color:var(--fg-muted);text-transform:uppercase">Theo tài khoản (${data.accounts.length})</div>
        ${data.accounts
            .map((a, i) => {
                const share =
                    data.summary.totalValueVnd > 0 ? Math.round((a.vouchersSummary.valueVnd / totalVnd) * 100) : 0
                return `
                <div class="goal-box">
                  <div class="goal-row" style="font-size:13px">
                    <b class="mono">${esc(a.email)}</b>
                    <span class="mono" style="font-weight:800;color:var(--status-ok)">${formatVnd(a.vouchersSummary.valueVnd)} (${a.vouchersSummary.total} vé)</span>
                  </div>
                  <div class="goal-track"><div class="goal-fill" style="width:${share}%;background:${AVATAR_COLORS[i % AVATAR_COLORS.length]}"></div></div>
                </div>`
            })
            .join('')}
      </div>
      <div style="display:flex;flex-direction:column;gap:10px;margin-top:8px">
        <div style="font-size:12px;font-weight:700;color:var(--fg-muted);text-transform:uppercase">Theo thương hiệu quà tặng</div>
        ${
            brandRows.length
                ? brandRows
                      .map(([brand, info]) => {
                          const share = Math.round((info.vnd / totalVnd) * 100)
                          return `
                      <div style="display:flex;align-items:center;justify-content:space-between;font-size:13px;padding:8px 12px;border-radius:10px;background:var(--bg-subtle)">
                        <span><b>${esc(brand)}</b> <small style="color:var(--fg-muted)">(${info.count} voucher · ${formatNumber(info.pts)} pts)</small></span>
                        <span class="mono" style="font-weight:700">${formatVnd(info.vnd)} (${share}%)</span>
                      </div>`
                      })
                      .join('')
                : '<p style="font-size:13px;color:var(--fg-muted);margin:0">Chưa có dữ liệu voucher.</p>'
        }
      </div>
    `

    const cfg = data.botConfig
    document.getElementById('botConfigSummary').innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
        <div class="session-box">
          <small style="color:var(--fg-muted);font-size:11px">Chế độ chạy (rewardsMode)</small>
          <b class="mono" style="font-size:15px;text-transform:uppercase">${esc(cfg.rewardsMode)}</b>
        </div>
        <div class="session-box">
          <small style="color:var(--fg-muted);font-size:11px">Bảo vệ chuỗi (Streak Protection)</small>
          <b style="font-size:15px;color:${cfg.ensureStreakProtection ? 'var(--status-ok)' : 'var(--fg-muted)'}">
            ${cfg.ensureStreakProtection ? 'Đang bật' : 'Đang tắt'}
          </b>
        </div>
        <div class="session-box">
          <small style="color:var(--fg-muted);font-size:11px">Trình duyệt ẩn (Headless)</small>
          <b style="font-size:15px">${cfg.headless ? 'Headless (Ẩn)' : 'Hiển thị cửa sổ'}</b>
        </div>
        <div class="session-box">
          <small style="color:var(--fg-muted);font-size:11px">Số luồng (Clusters)</small>
          <b class="mono" style="font-size:15px">${cfg.clusters}</b>
        </div>
      </div>
      <div style="font-size:12px;font-weight:700;color:var(--fg-muted)">Tác vụ tự động đang bật (${cfg.enabledWorkers.length}):</div>
      <div class="workers-list">
        ${cfg.enabledWorkers
            .map(
                w =>
                    `<span class="worker-pill"><span class="live-dot" aria-hidden="true"></span><span class="mono">${esc(w)}</span></span>`
            )
            .join('')}
      </div>
    `
}

/* ── 10. Render Everything ── */
let navApi = null

function renderAll(data) {
    if (typeof data.readOnly !== 'boolean') {
        document.body.classList.add('read-only')
        throw new Error('Máy chủ cũ đang chạy. Hãy khởi động lại Admin để dùng bản mới.')
    }
    if (state.dashboard && state.dashboard.serverTime > data.serverTime) return
    state.dashboard = data
    document.body.classList.toggle('read-only', data.readOnly)

    document.getElementById('syncStatusText').textContent =
        `${data.accounts.length} tài khoản (.env) · ${data.readOnly ? 'Chỉ đọc' : 'Admin'} · Cập nhật lúc ${new Date(data.serverTime).toLocaleTimeString('vi-VN')}`
    document.getElementById('navAccCount').textContent = String(data.accounts.length)
    document.getElementById('navVoucherCount').textContent = String(data.vouchers.length)

    renderRollingStats(data.summary, data.botConfig)

    const accountsHtml = data.accounts.map((acc, idx) => createAccountCardHtml(acc, idx)).join('')
    document.getElementById('overviewAccountsGrid').innerHTML = accountsHtml
    document.getElementById('fullAccountsGrid').innerHTML = accountsHtml

    const selectEl = document.getElementById('fAccountEmail')
    const prevVal = selectEl.value
    selectEl.innerHTML = data.accounts
        .map(a => `<option value="${esc(a.email)}">${esc(a.alias)} — ${esc(a.email)}</option>`)
        .join('')
    if (prevVal && data.accounts.some(a => a.email === prevVal)) selectEl.value = prevVal

    const runAccSelect = document.getElementById('runAccountSelect')
    if (runAccSelect) {
        const prevRunAcc = runAccSelect.value
        runAccSelect.innerHTML =
            '<option value="all">Tất cả tài khoản (Tuần tự)</option>' +
            data.accounts.map(a => `<option value="${a.index}">Slot #${a.index} — ${esc(a.email)}</option>`).join('')
        if (prevRunAcc) runAccSelect.value = prevRunAcc
    }

    if (data.runner) {
        runnerController.applyStatus(data.runner)
    }

    const recentGrid = document.getElementById('recentVouchersGrid')
    recentGrid.innerHTML = ''
    if (!data.vouchers.length) {
        recentGrid.innerHTML = `
          <div class="empty-box" style="grid-column:1/-1">
            <h4>Chưa có voucher nào được lưu</h4>
            <p>Hệ thống đã tắt hoàn toàn dữ liệu mẫu theo yêu cầu của bạn. Bấm nút <strong>+ Thêm Voucher</strong> hoặc chạy bộ thu thập dữ liệu Microsoft Rewards để đồng bộ.</p>
          </div>`
    } else {
        data.vouchers.slice(0, 3).forEach(v => recentGrid.appendChild(createVoucherTicketElement(v)))
    }

    accountFilterPicker.setAccounts(data.accounts)
    renderVoucherVault(openVoucherModal)
    chartController.updateFromVouchers(data.vouchers)
    renderAnalyticsAndConfig(data)
    navApi?.refreshThumb()
}

/* ── 11. API Actions & Modals ── */
async function loadDashboard(showToast = false) {
    try {
        const data = await apiRequest('/api/dashboard')
        renderAll(data)
        if (showToast) {
            toastController.push('info', 'Đã tải dữ liệu', 'Đọc thành công .env, sessions.db và kho voucher thật')
        }
    } catch (err) {
        toastController.push('err', 'Lỗi tải dữ liệu', err instanceof Error ? err.message : 'Không kết nối được server')
    }
}

async function syncFromMicrosoftRewards(targetEmail = null) {
    const btn = document.getElementById('btnRefresh')
    const label = document.getElementById('btnRefreshLabel')
    if (btn) btn.disabled = true
    if (label) label.textContent = 'Đang thu thập...'
    try {
        const res = await apiRequest('/api/sync-rewards', {
            method: 'POST',
            body: JSON.stringify(targetEmail ? { email: targetEmail } : {})
        })
        renderAll(res.dashboard)
        const s = res.dashboard.summary
        toastController.push(
            res.failed ? 'info' : 'ok',
            res.failed ? 'Đồng bộ chưa đầy đủ (' + res.failed + ' tài khoản)' : 'Đã đồng bộ từ Microsoft Rewards',
            `Số dư: ${formatNumber(s.totalPointsBalance)} pts · ${s.totalVouchers} voucher (${formatVnd(s.totalValueVnd)})`
        )
    } catch (err) {
        toastController.push('err', 'Lỗi đồng bộ Microsoft Rewards', err instanceof Error ? err.message : 'Lỗi kết nối')
    } finally {
        if (btn) btn.disabled = false
        if (label) label.textContent = 'Thu thập Rewards'
    }
}

let focusBeforeModal
function openVoucherModal(preselectedEmail = null) {
    focusBeforeModal = document.activeElement
    const modal = document.getElementById('voucherModal')
    const select = document.getElementById('fAccountEmail')
    if (preselectedEmail && Array.from(select.options).some(o => o.value === preselectedEmail)) {
        select.value = preselectedEmail
    }
    modal.hidden = false
    lenisController.stop()
    document.getElementById('fBrand').focus()
}

function closeVoucherModal() {
    if (document.getElementById('voucherModal').hidden) return
    document.getElementById('voucherModal').hidden = true
    focusBeforeModal?.focus()
    lenisController.start()
}

function openAccountModal(email) {
    focusBeforeModal = document.activeElement
    const acc = state.dashboard?.accounts?.find(a => a.email.toLowerCase() === email.toLowerCase())
    if (!acc) return
    document.getElementById('accFormEmail').value = acc.email
    document.getElementById('accFormEmailDisplay').value = acc.email
    document.getElementById('accFormAlias').value = acc.alias
    document.getElementById('accFormBalance').value = acc.points.manualBalance ?? ''
    document.getElementById('accFormTarget').value = acc.targetPoints
    document.getElementById('accFormNotes').value = acc.notes
    document.getElementById('accountModal').hidden = false
    lenisController.stop()
    document.getElementById('accFormBalance').focus()
}

function closeAccountModal() {
    if (document.getElementById('accountModal').hidden) return
    document.getElementById('accountModal').hidden = true
    focusBeforeModal?.focus()
    lenisController.start()
}

function bindEvents() {
    document.getElementById('btnRefresh').addEventListener('click', () => syncFromMicrosoftRewards(null))
    document.getElementById('btnOpenAddVoucher').addEventListener('click', () => openVoucherModal())
    document.getElementById('btnAddVoucherVault').addEventListener('click', () => openVoucherModal())
    document.getElementById('btnCloseVoucherModal').addEventListener('click', closeVoucherModal)
    document.getElementById('btnCancelVoucher').addEventListener('click', closeVoucherModal)

    document.getElementById('btnCloseAccountModal').addEventListener('click', closeAccountModal)
    document.getElementById('btnCancelAccount').addEventListener('click', closeAccountModal)

    document.getElementById('voucherPresets').addEventListener('click', e => {
        const btn = e.target.closest('.preset-btn')
        if (!btn) return
        document.getElementById('fBrand').value = btn.dataset.brand
        document.getElementById('fTitle').value = btn.dataset.title
        document.getElementById('fValueLabel').value = btn.dataset.label
        document.getElementById('fAmountVnd').value = btn.dataset.vnd
        document.getElementById('fPointsSpent').value = btn.dataset.pts
        document.getElementById('fColorTheme').value = btn.dataset.theme
        document.getElementById('fCode').focus()
    })

    document.getElementById('voucherForm').addEventListener('submit', async e => {
        e.preventDefault()
        try {
            const payload = {
                accountEmail: document.getElementById('fAccountEmail').value,
                brand: document.getElementById('fBrand').value,
                valueLabel: document.getElementById('fValueLabel').value,
                title: document.getElementById('fTitle').value,
                pointsSpent: Number(document.getElementById('fPointsSpent').value),
                amountVnd: Number(document.getElementById('fAmountVnd').value),
                code: document.getElementById('fCode').value,
                status: document.getElementById('fStatus').value,
                expiresAt: document.getElementById('fExpiresAt').value || null,
                colorTheme: document.getElementById('fColorTheme').value,
                notes: document.getElementById('fNotes').value
            }
            const res = await apiRequest('/api/vouchers', { method: 'POST', body: JSON.stringify(payload) })
            document.getElementById('voucherForm').reset()
            closeVoucherModal()
            renderAll(res.dashboard)
            toastController.push('ok', 'Đã lưu Voucher mới', `${res.voucher.brand} · ${res.voucher.valueLabel}`)
        } catch (err) {
            toastController.push('err', 'Không lưu được voucher', err instanceof Error ? err.message : 'Lỗi')
        }
    })

    document.getElementById('accountForm').addEventListener('submit', async e => {
        e.preventDefault()
        const email = document.getElementById('accFormEmail').value
        try {
            const payload = {
                alias: document.getElementById('accFormAlias').value,
                manualBalance: document.getElementById('accFormBalance').value,
                targetPoints: Number(document.getElementById('accFormTarget').value),
                notes: document.getElementById('accFormNotes').value
            }
            const res = await apiRequest(`/api/accounts/${encodeURIComponent(email)}`, {
                method: 'PATCH',
                body: JSON.stringify(payload)
            })
            closeAccountModal()
            renderAll(res.dashboard)
            toastController.push('ok', 'Đã cập nhật tài khoản', email)
        } catch (err) {
            toastController.push('err', 'Lỗi cập nhật tài khoản', err instanceof Error ? err.message : 'Lỗi')
        }
    })

    document.body.addEventListener('click', async e => {
        const redeemBtn = e.target.closest('[data-redeem-for]')
        if (redeemBtn) {
            openVoucherModal(redeemBtn.getAttribute('data-redeem-for'))
            return
        }

        const editAccBtn = e.target.closest('[data-edit-account]')
        if (editAccBtn) {
            openAccountModal(editAccBtn.getAttribute('data-edit-account'))
            return
        }

        const syncAccBtn = e.target.closest('[data-sync-account]')
        if (syncAccBtn) {
            void syncFromMicrosoftRewards(syncAccBtn.getAttribute('data-sync-account'))
            return
        }

        const runAccBtn = e.target.closest('[data-run-account]')
        if (runAccBtn) {
            const idx = runAccBtn.getAttribute('data-run-account')
            const sel = document.getElementById('runAccountSelect')
            if (sel) sel.value = String(idx)
            navApi?.selectTab(3, false)
            void runnerController.startRun(Number(idx))
            return
        }

        const regenAccBtn = e.target.closest('[data-regen-account]')
        if (regenAccBtn) {
            const idx = regenAccBtn.getAttribute('data-regen-account')
            navApi?.selectTab(3, false)
            void runnerController.regenerateSessions(Number(idx))
            return
        }

        const toggleBtn = e.target.closest('[data-toggle-status]')
        if (toggleBtn) {
            const id = toggleBtn.getAttribute('data-toggle-status')
            const voucher = state.dashboard?.vouchers?.find(v => v.id === id)
            if (!voucher) return
            const nextStatus = voucher.status === 'used' ? 'available' : 'used'
            try {
                const res = await apiRequest(`/api/vouchers/${encodeURIComponent(id)}`, {
                    method: 'PATCH',
                    headers: { 'If-Match': String(voucher.revision) },
                    body: JSON.stringify({ status: nextStatus })
                })
                renderAll(res.dashboard)
                toastController.push(
                    'info',
                    nextStatus === 'used' ? 'Đã đánh dấu Đã sử dụng' : 'Đã khôi phục Chưa dùng',
                    `${voucher.brand} · ${voucher.valueLabel}`
                )
            } catch (err) {
                toastController.push('err', 'Không đổi được trạng thái', err instanceof Error ? err.message : 'Lỗi')
            }
            return
        }

        const delBtn = e.target.closest('[data-delete-voucher]')
        if (delBtn) {
            const id = delBtn.getAttribute('data-delete-voucher')
            const item = state.dashboard.vouchers.find(v => v.id === id)
            if (!item || !window.confirm('Xóa voucher ' + item.brand + ' ' + item.valueLabel + '?')) return
            try {
                const res = await apiRequest(`/api/vouchers/${encodeURIComponent(id)}`, {
                    method: 'DELETE',
                    headers: { 'If-Match': String(item.revision) }
                })
                renderAll(res.dashboard)
                toastController.push('ok', 'Đã xóa voucher', 'Đã cập nhật lại thống kê kho')
            } catch (err) {
                toastController.push('err', 'Không xóa được voucher', err instanceof Error ? err.message : 'Lỗi')
            }
            return
        }

        const reveal = e.target.closest('[data-reveal]')
        if (reveal) await revealVoucher(reveal.dataset.reveal)
    })

    document.getElementById('voucherSearchInput').addEventListener('input', e => {
        state.searchQuery = e.target.value
        renderVoucherVault(openVoucherModal)
    })

    document.querySelectorAll('[data-status-filter]').forEach(chip => {
        chip.addEventListener('click', () => {
            state.statusFilter = chip.getAttribute('data-status-filter')
            document.querySelectorAll('[data-status-filter]').forEach(c => {
                c.setAttribute('aria-pressed', String(c === chip))
            })
            renderVoucherVault(openVoucherModal)
        })
    })

    document.getElementById('btnToggleVoucherView').addEventListener('click', e => {
        state.voucherViewMode = state.voucherViewMode === 'tickets' ? 'table' : 'tickets'
        e.currentTarget.textContent =
            state.voucherViewMode === 'tickets' ? 'Chế độ: Thẻ vé cào' : 'Chế độ: Bảng chi tiết'
        renderVoucherVault(openVoucherModal)
    })

    document.getElementById('btnExportJson').addEventListener('click', () => {
        const vouchers = state.dashboard?.vouchers ?? []
        const blob = new Blob([JSON.stringify(vouchers, null, 2)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `rewards-vouchers-${new Date().toISOString().slice(0, 10)}.json`
        a.click()
        URL.revokeObjectURL(url)
        toastController.push('ok', 'Đã xuất file JSON', `${vouchers.length} voucher đã được tải về`)
    })

    document.addEventListener('keydown', e => {
        const modal = document.querySelector('.modal-backdrop:not([hidden])')
        if (!modal || document.querySelector('dialog[open]')) return
        if (e.key === 'Tab') {
            const fields = Array.from(modal.querySelectorAll('button,input,select,textarea')).filter(
                el => !el.disabled && el.getClientRects().length
            )
            if (e.shiftKey && document.activeElement === fields[0]) {
                e.preventDefault()
                fields.at(-1)?.focus()
            } else if (!e.shiftKey && document.activeElement === fields.at(-1)) {
                e.preventDefault()
                fields[0]?.focus()
            }
        }
        if (e.key === 'Escape') {
            closeVoucherModal()
            closeAccountModal()
        }
    })
}

initThemeToggle()
navApi = initNavigationTabs()

/* ── 12. Live Bot Runner & SSE Telemetry Controller (#083, #098, #454, #438, #166) ── */
const runnerController = createRunner({ toastController, loadDashboard })

bindEvents()
void loadDashboard(false)
