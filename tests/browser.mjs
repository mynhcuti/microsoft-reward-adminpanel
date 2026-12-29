import fs from 'node:fs'
import path from 'node:path'
/* global document */
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'patchright'
import { fixture } from './fixture.mjs'

test('Admin login, private voucher detail, mobile layout and logout', { timeout: 120000 }, async t => {
    const { admin, file, root } = await fixture(t)
    const browser = await chromium.launch({ headless: true })
    t.after(() => browser.close())
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', msg => {
        if (msg.type() === 'error' && !/401|ERR_FAILED/.test(msg.text())) errors.push(msg.text().slice(0, 160))
    })
    await page.route('**/*', route =>
        route
            .request()
            .url()
            .startsWith(admin + '/')
            ? route.continue()
            : route.abort()
    )
    await page.goto(admin)
    await page.locator('#accessToken').fill('test-admin')
    await page.locator('#loginForm button[type=submit]').click()
    await page.locator('#recentVouchersGrid [data-reveal]').waitFor()
    assert.equal((await page.content()).includes('PRIVATE'), false)
    await page.locator('#recentVouchersGrid [data-reveal]').click()
    await page.locator('#voucherSecret code').first().waitFor()
    assert.ok((await page.locator('#voucherSecret').innerText()).includes('PRIVATE'))
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('#voucherSecret')?.textContent)
    await page.locator('#recentVouchersGrid [data-toggle-status]').click()
    await page.waitForFunction(() => document.querySelector('#recentVouchersGrid .is-used-voucher'))
    await page.keyboard.press('Control+Shift+P')
    await page.locator('.notice').waitFor()
    assert.ok(!(await page.locator('main').innerText()).includes('test@example.invalid'))
    await page.keyboard.press('Control+Shift+P')
    await page.keyboard.press('Control+k')
    await page.locator('[role="dialog"] input').waitFor()
    await page.keyboard.press('Escape')
    const button = name => page.getByRole('button', { name, exact: true })
    await button('Tùy chỉnh').click()
    await page.locator('.widget.trend').getByTitle('Đổi chiều rộng').click()
    await page.locator('.widget.trend.wide').waitFor()
    await page.locator('.widget.trend').getByTitle('Lên').click()
    assert.ok(await page.locator('.bento > .trend:first-child').count())
    await page.locator('.card.toolbar input[type=checkbox]').first().uncheck()
    assert.equal(await page.locator('.widget.trend').count(), 0)
    await page.reload()
    await page.locator('#recentVouchersGrid').waitFor()
    assert.equal(await page.locator('.widget.trend').count(), 0)
    await button('Tùy chỉnh').click()
    await button('Mặc định').click()
    await button('Hoàn tất').click()
    await page.locator('.widget.trend:not(.wide)').waitFor()
    const overflow = []
    for (const width of [360, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 })
        for (const theme of ['dark', 'light', 'amoled', 'sakura']) {
            await page.evaluate(value => (document.documentElement.dataset.theme = value), theme)
            for (const tab of [
                'overview',
                'accounts',
                'vouchers',
                'runner',
                'analytics',
                'history',
                'notifications',
                'settings'
            ]) {
                if (width <= 900) await page.locator('header .icon').first().click()
                await page.locator('[data-tab="' + tab + '"]').click()
                await page.waitForTimeout(70)
                const size = await page.evaluate(() => document.documentElement.scrollWidth)
                if (size > width + 1) overflow.push([width, theme, tab, size])
            }
        }
    }
    await page.locator('[data-tab="analytics"]').click()
    for (const format of ['CSV', 'Excel', 'PDF']) {
        const download = page.waitForEvent('download', { timeout: 18000 })
        await page.locator('select[aria-label="Xuất báo cáo"]').selectOption(format)
        const file = await download
        const bytes = fs.readFileSync(await file.path())
        assert.ok(bytes.length > 40)
        if (format === 'Excel') assert.equal(bytes.subarray(0, 2).toString(), 'PK')
        if (format === 'PDF') assert.equal(bytes.subarray(0, 4).toString(), '%PDF')
    }
    const sample = JSON.parse(fs.readFileSync(file))
    sample.vouchers = Array.from({ length: 1000 }, (_, i) => ({ ...sample.vouchers[0], id: 'test-' + i }))
    fs.writeFileSync(file, JSON.stringify(sample))
    fs.writeFileSync(path.join(root, 'fake.cjs'), "for(let i=0;i<2000;i++)console.log('offline-log-'+i)")
    const start = performance.now()
    await page.reload()
    await page.locator('[data-tab="vouchers"]').click()
    await page.locator('.voucher-pages').waitFor()
    assert.equal(await page.locator('#vouchersVaultContainer .u298').count(), 36)
    await page.locator('.voucher-pages button').last().click()
    await page.locator('#vouchersVaultContainer [data-reveal="test-36"]').waitFor()
    t.diagnostic('1000 vouchers, reload through second page: ' + Math.round(performance.now() - start) + ' ms')
    await page.locator('[data-tab="runner"]').click()
    const logStart = performance.now()
    await page.locator('#btnStartBot').click()
    await page.waitForFunction(
        () => document.getElementById('liveTerminalBox').textContent.includes('offline-log-1999'),
        null,
        { timeout: 15000 }
    )
    assert.ok((await page.locator('.u166-row').count()) <= 300)
    t.diagnostic('2000 fixture logs, start through display: ' + Math.round(performance.now() - logStart) + ' ms')
    await page.locator('#adminLogout').click()
    await page.locator('#accessToken').waitFor()
    assert.deepEqual(errors, [])
    assert.deepEqual(overflow, [])
})

test('Read only hides sensitive actions and allows local preferences', { timeout: 30000 }, async t => {
    const { admin } = await fixture(t, { ADMIN_READ_ONLY: 'true' })
    const browser = await chromium.launch({ headless: true })
    t.after(() => browser.close())
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    page.setDefaultTimeout(6000)
    await page.goto(admin)
    await page.locator('#accessToken').fill('test-admin')
    await page.locator('#loginForm button[type=submit]').click()
    await page.locator('#recentVouchersGrid').waitFor()
    assert.equal(await page.locator('[data-reveal],[data-toggle-status]').count(), 0)
    await page.locator('[data-tab="runner"]').click()
    await page.locator('#liveTerminalBox').waitFor()
    assert.equal(await page.locator('#btnStartBot').count(), 0)
    await page.locator('[data-tab="settings"]').click()
    const button = name => page.getByRole('button', { name, exact: true })
    assert.ok(await button('Tạo bản sao lưu').isDisabled())
    assert.ok(await page.locator('[data-channel="telegram"] button').isDisabled())
    await page.locator('select:has(option[value=en])').selectOption('en')
    await button('Xem trước và lưu').click()
    await button('Lưu thay đổi').click()
    await page.locator('html[lang="en"]').waitFor()
    await page.reload()
    await button('Defaults').click()
    await button('Review & save').click()
    await button('Save changes').click()
    await page.locator('html[lang="vi"]').waitFor()
})

test(
    'Notification settings on mobile, Chat ID lookup, test send and secrets after reload',
    { timeout: 40000 },
    async t => {
        const { admin } = await fixture(t)
        const browser = await chromium.launch({ headless: true })
        t.after(() => browser.close())
        const page = await browser.newPage({ viewport: { width: 360, height: 780 }, reducedMotion: 'reduce' })
        page.setDefaultTimeout(6000)
        const errors = []
        page.on('pageerror', e => errors.push(e.message))
        await page.goto(admin + '/#settings')
        await page.locator('#accessToken').fill('test-admin')
        await page.locator('#loginForm button[type=submit]').click()
        const tg = page.locator('[data-channel="telegram"]')
        const dialog = page.locator('[role="dialog"]')
        const button = name => page.getByRole('button', { name, exact: true })
        await tg.locator('button').click()
        const token = '123456:' + 'Z'.repeat(35)
        await dialog.locator('[name=botToken]').fill(token)
        await button('Tìm Chat ID').click()
        await page.waitForFunction(() => document.querySelector('input[name=chatId]')?.value === '123456789')
        await dialog.locator('[name=enabled]').check()
        assert.ok(!(await dialog.locator('[name=logs]').isChecked()))
        await button('Gửi thông báo thử').click()
        await dialog.getByText('Dịch vụ đã nhận tin nhắn thử.').waitFor()
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
        await button('Lưu kênh').click()
        await tg.getByText('Đang bật').waitFor()
        await page.reload()
        await tg.getByText('Đang bật').waitFor()
        await page.locator('.channel-grid + .row button').first().click()
        await page.locator('.channel-history').getByText('Telegram · Gửi thử').waitFor()
        await tg.locator('button').click()
        assert.equal(await dialog.locator('[name=botToken]').inputValue(), '')
        assert.equal(await dialog.locator('[name=chatId]').inputValue(), '')
        assert.ok(!(await page.content()).includes(token))
        await page.keyboard.press('Escape')
        for (const key of ['ntfy', 'discord']) {
            await page.locator('[data-channel="' + key + '"] button').click()
            await dialog.waitFor()
            assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
            await page.keyboard.press('Escape')
        }
        assert.deepEqual(errors, [])
    }
)
