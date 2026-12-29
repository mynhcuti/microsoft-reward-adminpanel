import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Impit } from 'impit'
import sessionDatabase from './sessionDatabase.cjs'

const { getSessionDbPath, openSessionDb, closeSessionDb } = sessionDatabase

const FLYOUT_USERINFO_URL =
    'https://www.bing.com/rewards/panelflyout/getuserinfo?channel=BingFlyout&partnerId=BingRewards'
const REWARDS_USERINFO_URL = 'https://rewards.bing.com/api/getuserinfo?type=1'
const REWARDS_HOME_URL = 'https://rewards.bing.com/'
const REWARDS_EARN_URL = 'https://rewards.bing.com/earn'
const REWARDS_ORDERHISTORY_URL = 'https://rewards.bing.com/redeem/orderhistory'
const DEFAULT_GET_CODE_ACTION_ID = '404e3f01536859fdf0e0617eff3992314374483fa2'

let cachedGetCodeActionId = null

const MAX_HOPS = 10
const NAVIGATION_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'

function domainMatches(host, domain) {
    const normalized = String(domain || '')
        .replace(/^\./, '')
        .toLowerCase()
    return host === normalized || host.endsWith(`.${normalized}`)
}

function cookieMatchesHost(host, domain) {
    const normalized = String(domain || '').toLowerCase()
    return normalized.startsWith('.') ? domainMatches(host, normalized) : host === normalized
}

function filterCookiesForUrl(cookies, targetUrl) {
    const url = new URL(targetUrl)
    const host = url.hostname.toLowerCase()
    const requestPath = url.pathname || '/'
    const now = Date.now() / 1000

    return cookies
        .filter(cookie => {
            if (!cookie?.name) return false
            if (cookie.expires !== -1 && Number.isFinite(cookie.expires) && cookie.expires <= now) return false
            if (cookie.secure && url.protocol !== 'https:') return false
            if (!cookieMatchesHost(host, cookie.domain)) return false

            const cookiePath = cookie.path || '/'
            if (!requestPath.startsWith(cookiePath)) return false
            if (
                requestPath.length > cookiePath.length &&
                !cookiePath.endsWith('/') &&
                requestPath.charAt(cookiePath.length) !== '/'
            ) {
                return false
            }
            return true
        })
        .sort(
            (a, b) =>
                (b.path?.length ?? 0) - (a.path?.length ?? 0) ||
                Number(!String(b.domain).startsWith('.')) - Number(!String(a.domain).startsWith('.')) ||
                String(b.domain).length - String(a.domain).length
        )
}

function buildCookieHeader(cookies) {
    return cookies.map(c => `${c.name}=${c.value}`).join('; ')
}

function splitSetCookieHeader(setCookieHeader) {
    if (!setCookieHeader) return []
    if (Array.isArray(setCookieHeader)) return setCookieHeader.filter(Boolean)
    return String(setCookieHeader)
        .split(/,(?=\s*[^;,=\s]+=[^;,]*)/g)
        .map(v => v.trim())
        .filter(Boolean)
}

function parseSetCookie(raw, requestUrl) {
    const parts = raw.split(';').map(p => p.trim())
    const first = parts.shift()
    if (!first) return null
    const eq = first.indexOf('=')
    if (eq <= 0) return null

    const reqUrl = new URL(requestUrl)
    const requestHost = reqUrl.hostname.toLowerCase()
    const name = first.slice(0, eq).trim()
    const value = first.slice(eq + 1)
    if (!name) return null

    let domain = requestHost
    let cookiePath = '/'
    let expires = -1
    let secure = false
    let httpOnly = false
    let sameSite = 'Lax'
    let maxAge = null

    for (const attr of parts) {
        const sep = attr.indexOf('=')
        const attrName = (sep < 0 ? attr : attr.slice(0, sep)).trim().toLowerCase()
        const attrVal = sep < 0 ? '' : attr.slice(sep + 1).trim()

        if (attrName === 'domain' && attrVal) {
            const candidate = attrVal.toLowerCase()
            if (!domainMatches(requestHost, candidate)) return null
            domain = `.${candidate.replace(/^\./, '')}`
        } else if (attrName === 'path' && attrVal.startsWith('/')) {
            cookiePath = attrVal
        } else if (attrName === 'secure') {
            secure = true
        } else if (attrName === 'httponly') {
            httpOnly = true
        } else if (attrName === 'expires' && attrVal) {
            const parsed = Date.parse(attrVal)
            if (Number.isFinite(parsed)) expires = parsed / 1000
        } else if (attrName === 'max-age' && attrVal) {
            const sec = Number(attrVal)
            if (Number.isFinite(sec)) maxAge = sec
        } else if (attrName === 'samesite') {
            const norm = attrVal.toLowerCase()
            sameSite = norm === 'strict' ? 'Strict' : norm === 'none' ? 'None' : 'Lax'
        }
    }

    if (maxAge !== null) expires = maxAge <= 0 ? 0 : Date.now() / 1000 + maxAge
    const remove = expires !== -1 && expires <= Date.now() / 1000
    return { cookie: { name, value, domain, path: cookiePath, expires, httpOnly, secure, sameSite }, remove }
}

function mergeSetCookies(current, requestUrl, setCookieHeader) {
    const rawCookies = splitSetCookieHeader(setCookieHeader)
    if (!rawCookies.length) return { cookies: current, changed: false }

    const updated = [...current]
    let changed = false
    for (const raw of rawCookies) {
        const parsed = parseSetCookie(raw, requestUrl)
        if (!parsed) continue
        const idx = updated.findIndex(
            c => c.name === parsed.cookie.name && c.domain === parsed.cookie.domain && c.path === parsed.cookie.path
        )
        if (parsed.remove) {
            if (idx >= 0) {
                updated.splice(idx, 1)
                changed = true
            }
            continue
        }
        if (idx < 0) {
            updated.push(parsed.cookie)
            changed = true
        } else if (updated[idx].value !== parsed.cookie.value) {
            updated[idx] = parsed.cookie
            changed = true
        }
    }
    return { cookies: updated, changed }
}

function decodeHtml(value) {
    return String(value)
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
}

function attribute(tag, name) {
    const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)
    const value = match?.[1] ?? match?.[2]
    return value === undefined ? undefined : decodeHtml(value)
}

function parseAutoSubmitForm(html, pageUrl) {
    if (typeof html !== 'string') return null
    const autoSubmit =
        /<body\b[^>]*\bonload\s*=\s*["'][^"']*submit/i.test(html) ||
        /<form\b[^>]*\b(?:name|id)\s*=\s*["']fmHF["']/i.test(html)
    if (!autoSubmit) return null
    const formMatch = /<form\b[^>]*>/i.exec(html)
    const formTag = formMatch?.[0]
    const rawAction = formTag && attribute(formTag, 'action')
    if (!formMatch || !formTag || !rawAction || (attribute(formTag, 'method') ?? 'get').toLowerCase() !== 'post')
        return null
    const action = new URL(rawAction, pageUrl)
    const body = new URLSearchParams()
    const formEnd = html.indexOf('</form>', formMatch.index)
    const formHtml = html.slice(formMatch.index, formEnd < 0 ? undefined : formEnd)
    for (const input of formHtml.match(/<input\b[^>]*>/gi) ?? []) {
        const name = attribute(input, 'name')
        if (name) body.append(name, attribute(input, 'value') ?? '')
    }
    return body.toString() ? { action: action.toString(), body: body.toString() } : null
}

function extractBaseHeaders(fingerprint) {
    const fpHeaders = fingerprint?.headers ?? {}
    const out = {
        'User-Agent':
            fpHeaders['user-agent'] ??
            fpHeaders['User-Agent'] ??
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
        'Accept-Language':
            fpHeaders['accept-language'] ?? fpHeaders['Accept-Language'] ?? 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7'
    }
    for (const key of ['sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform']) {
        if (fpHeaders[key]) out[key] = fpHeaders[key]
    }
    return out
}

async function sessionRequest(impit, jar, targetUrl, baseHeaders, acceptJson = true) {
    let url = targetUrl
    let method = 'GET'
    let body
    let headers = {
        ...baseHeaders,
        Accept: acceptJson ? 'application/json, text/plain, */*' : NAVIGATION_ACCEPT,
        'Cache-Control': 'no-cache',
        Referer: `${new URL(targetUrl).origin}/`
    }

    for (let hop = 0; hop <= MAX_HOPS; hop++) {
        const matchingCookies = filterCookiesForUrl(jar.cookies, url)
        const reqHeaders = {
            ...headers,
            ...(matchingCookies.length ? { Cookie: buildCookieHeader(matchingCookies) } : {})
        }

        const res = await impit.fetch(url, {
            method,
            headers: reqHeaders,
            body,
            timeout: 18000,
            redirect: 'manual'
        })

        const setCookie =
            typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : res.headers.get('set-cookie')
        if (setCookie) {
            const merged = mergeSetCookies(jar.cookies, url, setCookie)
            if (merged.changed) {
                jar.cookies = merged.cookies
                jar.changed = true
            }
        }

        const text = await res.text()
        const location = res.headers.get('location')
        const prevOrigin = new URL(url).origin

        if (res.status >= 300 && res.status < 400 && location) {
            url = new URL(location, url).toString()
            if (res.status === 303 || ((res.status === 301 || res.status === 302) && method !== 'GET')) {
                method = 'GET'
                body = undefined
            }
            headers = {
                ...baseHeaders,
                Accept: NAVIGATION_ACCEPT,
                Referer: `${prevOrigin}/`
            }
            continue
        }

        const form = parseAutoSubmitForm(text, url)
        if (form && hop < MAX_HOPS) {
            url = form.action
            method = 'POST'
            body = form.body
            headers = {
                ...baseHeaders,
                Accept: NAVIGATION_ACCEPT,
                'Content-Type': 'application/x-www-form-urlencoded',
                Origin: prevOrigin,
                Referer: `${prevOrigin}/`
            }
            continue
        }

        let json
        try {
            json = JSON.parse(text)
        } catch {
            json = null
        }

        if (res.status === 401 || ['login.live.com', 'login.microsoftonline.com'].includes(new URL(url).hostname))
            jar.sessionIssue = true
        return {
            status: res.status,
            url,
            text,
            json
        }
    }

    throw new Error('Quá nhiều bước chuyển hướng SSO (Too many redirects)')
}

function toSafeInt(val) {
    if (typeof val === 'number' && Number.isFinite(val)) return Math.round(val)
    if (typeof val === 'string' && val.trim()) {
        const cleaned = val.replace(/,/g, '').trim()
        const parsed = Number(cleaned)
        if (Number.isFinite(parsed)) return Math.round(parsed)
    }
    return null
}

function sumCounterList(list) {
    if (!Array.isArray(list) || !list.length) return null
    const seen = new Set()
    let progress = 0
    let max = 0
    for (let i = 0; i < list.length; i++) {
        const item = list[i]
        const key = String(item?.offerId || item?.attributes?.offerid || item?.name || `idx-${i}`).trim()
        if (seen.has(key)) continue
        seen.add(key)
        const p = toSafeInt(item?.pointProgress ?? item?.attributes?.pointprogress ?? item?.attributes?.progress) ?? 0
        const m = toSafeInt(item?.pointProgressMax ?? item?.attributes?.pointmax ?? item?.attributes?.max) ?? 0
        progress += p
        max += m
    }
    return { progress, max }
}

function parseCounters(rawCounters) {
    if (!rawCounters || typeof rawCounters !== 'object') return null
    const pc = sumCounterList(rawCounters.pcSearch ?? rawCounters.PCSearch)
    const mobile = sumCounterList(rawCounters.mobileSearch ?? rawCounters.MobileSearch)
    const quiz = sumCounterList(rawCounters.activityAndQuiz ?? rawCounters.ActivityAndQuiz)
    const daily = sumCounterList(rawCounters.dailyPoint ?? rawCounters.DailyPoint)

    if (!pc && !mobile && !quiz && !daily) return null
    return {
        pcSearch: pc,
        mobileSearch: mobile,
        activityAndQuiz: quiz,
        dailyPoint: daily
    }
}

function normalizeLevel(val) {
    if (typeof val === 'number' && val > 0) return val
    if (typeof val === 'string') {
        const m = val.match(/([1-9]\d*)/)
        if (m) return Number(m[1])
    }
    return null
}

function inferBrandAndTheme(title) {
    const t = String(title || '').toLowerCase()
    if (t.includes('jollibee')) return { brand: 'Jollibee', colorTheme: 'rose' }
    if (t.includes('shopee')) return { brand: 'Shopee', colorTheme: 'rose' }
    if (t.includes('grab')) return { brand: 'Grab', colorTheme: 'emerald' }
    if (t.includes('roblox') || t.includes('robux')) return { brand: 'Roblox', colorTheme: 'violet' }
    if (t.includes('viettel')) return { brand: 'Viettel', colorTheme: 'blue' }
    if (t.includes('mobifone')) return { brand: 'Mobifone', colorTheme: 'blue' }
    if (t.includes('vinaphone')) return { brand: 'Vinaphone', colorTheme: 'blue' }
    if (t.includes('cgv')) return { brand: 'CGV', colorTheme: 'amber' }
    if (t.includes('circle k')) return { brand: 'Circle K', colorTheme: 'rose' }
    if (t.includes('lotteria') || t.includes('kfc') || t.includes('highlands') || t.includes('phúc long'))
        return { brand: title.split(' ')[0] || 'F&B Voucher', colorTheme: 'rose' }
    if (t.includes('league of legends') || t.includes('riot') || t.includes('garena'))
        return { brand: 'Gaming Card', colorTheme: 'violet' }
    if (t.includes('xbox') || t.includes('microsoft')) return { brand: 'Microsoft', colorTheme: 'blue' }
    return { brand: 'Gift Card', colorTheme: 'blue' }
}

function parseDenominationVnd(denomStr) {
    if (!denomStr) return null
    try {
        const parsed = typeof denomStr === 'string' ? JSON.parse(denomStr) : denomStr
        const val = Number(parsed?.value)
        if (Number.isFinite(val) && val > 0) return Math.round(val)
    } catch {
        /* ignore */
    }
    return null
}

function inferAmountVnd(title, pointsSpent, denomStr) {
    const fromDenom = parseDenominationVnd(denomStr)
    if (fromDenom !== null) return fromDenom

    const t = String(title || '')
    const vndMatch = t.match(/(\d{2,3})[.,](\d{3})\s*(?:₫|đ|vnd|vnđ)/i)
    if (vndMatch) {
        return Number(`${vndMatch[1]}${vndMatch[2]}`)
    }
    const kMatch = t.match(/(\d{2,3})k\b/i)
    if (kMatch) {
        return Number(kMatch[1]) * 1000
    }
    const robuxMatch = t.match(/(\d+)\s*robux/i)
    if (robuxMatch) {
        const robux = Number(robuxMatch[1])
        return Math.round(robux * 350)
    }
    if (pointsSpent > 0) {
        return Math.round((pointsSpent / 5260) * 100000)
    }
    return 0
}

function inferValueLabel(title, amountVnd, pointsSpent) {
    const t = String(title || '')
    const robuxMatch = t.match(/(\d+\s*Robux)/i)
    if (robuxMatch) return robuxMatch[1]
    if (amountVnd > 0) return `${amountVnd.toLocaleString('vi-VN')}₫`
    if (pointsSpent > 0) return `${pointsSpent.toLocaleString('vi-VN')} pts`
    return 'Gift Card'
}

function normalizeRawOrder(rawOrder, email) {
    if (!rawOrder || typeof rawOrder !== 'object') return null
    const attrs = rawOrder.attributes ?? rawOrder.a ?? {}
    const rawState = String(rawOrder.state ?? rawOrder.s ?? attrs.status ?? 'Shipped').toLowerCase()

    // Skip cancelled or declined orders so only valid redeemed vouchers are counted
    if (rawState.includes('cancel') || rawState.includes('decline') || rawState.includes('reject')) {
        return null
    }

    const orderId = String(
        rawOrder.id ?? rawOrder.orderId ?? attrs.OrderId ?? rawOrder.OrderId ?? rawOrder.referenceId ?? ''
    ).trim()
    const title = String(
        attrs.rewardName ??
            rawOrder.title ??
            rawOrder.catalogTitle ??
            rawOrder.rewardTitle ??
            rawOrder.itemTitle ??
            rawOrder.name ??
            'Microsoft Rewards Gift'
    ).trim()

    const pointsSpent =
        toSafeInt(rawOrder.price ?? rawOrder.p ?? rawOrder.points ?? rawOrder.pointsSpent ?? rawOrder.amount) ?? 0

    const candidateDates = [
        attrs.createdAt,
        rawOrder.orderDate,
        rawOrder.createdAt,
        rawOrder.timestamp,
        rawOrder.ts
    ].filter(d => d && !String(d).startsWith('0001-01-01'))

    const parsedTime = candidateDates.length ? Date.parse(String(candidateDates[0])) : NaN
    const redeemedAt = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : new Date().toISOString()

    const status =
        rawState.includes('pending') || rawState.includes('progress')
            ? 'pending'
            : rawState.includes('used')
              ? 'used'
              : 'available'

    const referenceOrderID = String(attrs.referenceOrderID ?? '').trim()
    const code = String(
        rawOrder.pin ??
            rawOrder.code ??
            attrs.claimCode ??
            (referenceOrderID || (orderId ? `ORD-${orderId.slice(0, 8).toUpperCase()}` : 'DA-QUY-DOI'))
    ).trim()

    const { brand, colorTheme } = inferBrandAndTheme(title)
    const amountVnd = inferAmountVnd(title, pointsSpent, attrs.denomination)
    const valueLabel = inferValueLabel(title, amountVnd, pointsSpent)

    const noteParts = []
    if (referenceOrderID) noteParts.push(`Mã tham chiếu Tango: ${referenceOrderID}`)
    if (attrs.bal_before_deduct !== undefined && attrs.bal_after_deduct !== undefined) {
        noteParts.push(`Số dư: ${attrs.bal_before_deduct} → ${attrs.bal_after_deduct} pts`)
    }
    if (attrs.couponDiscount) {
        noteParts.push(`Giảm giá Gold Member: -${attrs.couponDiscount} pts`)
    }
    if (orderId) noteParts.push(`Order ID: ${orderId}`)

    return {
        id: orderId ? `order-${orderId}` : randomUUID(),
        orderId: orderId || null,
        referenceOrderID: referenceOrderID || null,
        accountEmail: email,
        brand,
        title,
        valueLabel,
        amountVnd,
        pointsSpent,
        code,
        status,
        redeemedAt,
        expiresAt: null,
        notes: noteParts.join(' · ') || 'Đồng bộ từ Microsoft Rewards',
        colorTheme,
        syncedFromMicrosoft: true
    }
}

export function getAvatarFilePath(projectRoot, email) {
    const hash = createHash('sha1')
        .update(
            String(email || '')
                .trim()
                .toLowerCase()
        )
        .digest('hex')
        .slice(0, 16)
    const dir = path.join(projectRoot, 'config', 'avatars')
    for (const ext of ['.jpg', '.png', '.webp']) {
        const candidate = path.join(dir, `${hash}${ext}`)
        if (fs.existsSync(candidate)) return candidate
    }
    return null
}

function buildInitials(displayName, email) {
    const clean = String(displayName || '').trim()
    if (clean) {
        const words = clean.split(/\s+/).filter(Boolean)
        if (words.length >= 2) {
            return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase()
        }
        return clean.slice(0, 2).toUpperCase()
    }
    return String(email || 'U')
        .trim()
        .slice(0, 2)
        .toUpperCase()
}

function extractProfileFromHomeHtml(html, cookies) {
    let displayName = null
    let profilePictureUrl = null

    if (typeof html === 'string' && html.length) {
        const unescaped = html.replace(/\\"/g, '"').replace(/\\u0026/g, '&')
        const match = unescaped.match(/"name":"([^"]{1,120})","profilePictureUrl":"(https:\/\/[^"]+)"/)
        if (match) {
            displayName = match[1].trim()
            profilePictureUrl = match[2].trim()
        }
    }

    if (!profilePictureUrl && Array.isArray(cookies)) {
        const cidCookie = cookies.find(c => String(c.name || '').toUpperCase() === 'MSPCID' && c.value)
        if (cidCookie) {
            const cid = String(cidCookie.value).trim().replace(/^0x/i, '').padStart(32, '0')
            profilePictureUrl = `https://storage.live.com/users/0x${cid}/myprofile/expressionprofile/profilephoto:Win8Static,UserTileMedium,UserTileStatic/MeControlXXLUserTile?ck=1&ex=24`
        }
    }

    return { displayName, profilePictureUrl }
}

async function fetchAndCacheAvatar(impit, jar, baseHeaders, projectRoot, email, profilePictureUrl) {
    if (!profilePictureUrl) return { hasAvatar: false, avatarUpdatedAt: null }
    try {
        const matchingCookies = filterCookiesForUrl(jar.cookies, profilePictureUrl)
        const res = await impit.fetch(profilePictureUrl, {
            method: 'GET',
            headers: {
                ...baseHeaders,
                Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*',
                ...(matchingCookies.length ? { Cookie: buildCookieHeader(matchingCookies) } : {})
            },
            timeout: 12000
        })
        const contentType = String(res.headers.get('content-type') || '').toLowerCase()
        if (res.status < 200 || res.status >= 300 || !contentType.startsWith('image/')) {
            return { hasAvatar: false, avatarUpdatedAt: null }
        }
        const buf = Buffer.from(await res.arrayBuffer())
        // Ignore tiny 1x1 fallback gifs
        if (buf.length < 300) {
            return { hasAvatar: false, avatarUpdatedAt: null }
        }
        const ext = contentType.includes('png') ? '.png' : contentType.includes('webp') ? '.webp' : '.jpg'
        const hash = createHash('sha1')
            .update(
                String(email || '')
                    .trim()
                    .toLowerCase()
            )
            .digest('hex')
            .slice(0, 16)
        const dir = path.join(projectRoot, 'config', 'avatars')
        fs.mkdirSync(dir, { recursive: true })
        for (const oldExt of ['.jpg', '.png', '.webp']) {
            const oldPath = path.join(dir, `${hash}${oldExt}`)
            if (oldExt !== ext && fs.existsSync(oldPath)) {
                fs.unlinkSync(oldPath)
            }
        }
        fs.writeFileSync(path.join(dir, `${hash}${ext}`), buf)
        return { hasAvatar: true, avatarUpdatedAt: Date.now() }
    } catch {
        return { hasAvatar: false, avatarUpdatedAt: null }
    }
}

function parseOrderHistoryHtml(html) {
    if (typeof html !== 'string' || !html.length) return []
    const unescaped = html.replace(/\\"/g, '"').replace(/\\u0026/g, '&')
    const items = []
    const seen = new Set()
    const regex =
        /"item":(\{"imageUrl":"[^"]*","title":"[^"]*","price":\d+,"date":"[^"]*","orderId":"[^"]*","status":"[^"]*"[^}]*\})/g
    let m
    while ((m = regex.exec(unescaped)) !== null) {
        try {
            const parsed = JSON.parse(m[1])
            if (parsed?.orderId && !seen.has(parsed.orderId)) {
                seen.add(parsed.orderId)
                items.push(parsed)
            }
        } catch {
            /* skip malformed item */
        }
    }
    return items
}

async function resolveGetCodeActionId(impit, baseHeaders, orderHistoryHtml) {
    if (cachedGetCodeActionId) return cachedGetCodeActionId
    if (typeof orderHistoryHtml === 'string') {
        const chunkUrls = [...orderHistoryHtml.matchAll(/src="(\/_next\/static\/chunks\/[^"]+\.js[^"]*)"/g)].map(
            m => `https://rewards.bing.com${m[1]}`
        )
        for (const url of chunkUrls) {
            try {
                const res = await impit.fetch(url, { headers: baseHeaders, timeout: 10000 })
                if (res.status !== 200) continue
                const js = await res.text()
                const actionMatch = js.match(/createServerReference\)\("([0-9a-f]{32,64})"[^)]*"getCode"\)/)
                if (actionMatch?.[1]) {
                    cachedGetCodeActionId = actionMatch[1]
                    return cachedGetCodeActionId
                }
            } catch {
                /* ignore chunk fetch errors */
            }
        }
    }
    return DEFAULT_GET_CODE_ACTION_ID
}

async function fetchOrderCredentials(impit, jar, baseHeaders, actionId, orderId) {
    if (!orderId || !actionId) return null
    try {
        const matchingCookies = filterCookiesForUrl(jar.cookies, REWARDS_ORDERHISTORY_URL)
        const res = await impit.fetch(REWARDS_ORDERHISTORY_URL, {
            method: 'POST',
            headers: {
                ...baseHeaders,
                Accept: 'text/x-component',
                'Content-Type': 'text/plain;charset=UTF-8',
                'Next-Action': actionId,
                Origin: 'https://rewards.bing.com',
                Referer: REWARDS_ORDERHISTORY_URL,
                ...(matchingCookies.length ? { Cookie: buildCookieHeader(matchingCookies) } : {})
            },
            body: JSON.stringify([orderId]),
            timeout: 15000
        })
        if (res.status < 200 || res.status >= 300) return null
        const text = await res.text()
        const lines = text.split(/\r?\n/)
        for (const line of lines) {
            const idx = line.indexOf(':')
            if (idx <= 0) continue
            const payload = line.slice(idx + 1).trim()
            if (!payload.startsWith('[')) continue
            try {
                const parsed = JSON.parse(payload)
                if (Array.isArray(parsed) && parsed.length && parsed[0]?.value) {
                    return parsed.map(item => ({
                        label: String(item.label ?? 'Thông tin voucher').trim(),
                        value: String(item.value ?? '').trim(),
                        type: String(item.type ?? 'text')
                            .trim()
                            .toLowerCase()
                    }))
                }
            } catch {
                /* continue */
            }
        }
    } catch {
        /* ignore */
    }
    return null
}

function parseEarnFlightHtml(html) {
    if (typeof html !== 'string' || !html.length) return null
    const unescaped = html.replace(/\\"/g, '"')

    const availMatches = [...unescaped.matchAll(/"availablePoints"\s*:\s*(?:"(\d+)"|(\d+))/g)]
    const availablePoints = availMatches.length ? toSafeInt(availMatches.at(-1)[1] ?? availMatches.at(-1)[2]) : null

    const lifeMatches = [...unescaped.matchAll(/"(?:lifetimeEarn|lifetimePoints)"\s*:\s*(?:"(\d+)"|(\d+))/g)]
    const lifetimePoints = lifeMatches.length ? toSafeInt(lifeMatches.at(-1)[1] ?? lifeMatches.at(-1)[2]) : null

    const redeemedMatches = [...unescaped.matchAll(/"lifetimePointsRedeemed"\s*:\s*(?:"(\d+)"|(\d+))/g)]
    const lifetimePointsRedeemed = redeemedMatches.length
        ? toSafeInt(redeemedMatches.at(-1)[1] ?? redeemedMatches.at(-1)[2])
        : null

    const levelMatch = unescaped.match(/"activeLevel"\s*:\s*"([^"]+)"/)
    const level = normalizeLevel(levelMatch?.[1])

    const streakMatch = unescaped.match(/"streakCounter"\s*:\s*(\d+)/)
    const streakDays = streakMatch ? toSafeInt(streakMatch[1]) : null

    const protMatch = unescaped.match(/"isProtectionOn"\s*:\s*(true|false)/)
    const streakProtection = protMatch ? protMatch[1] === 'true' : null

    if (availablePoints === null && lifetimePoints === null && level === null) return null
    return {
        availablePoints,
        lifetimePoints,
        lifetimePointsRedeemed,
        level,
        streakDays,
        streakProtection
    }
}

export async function collectSingleAccountRewards(projectRoot, sessionPath, email) {
    const { dbPath, exists } = getSessionDbPath(projectRoot, sessionPath)
    if (!exists) {
        return {
            email,
            ok: false,
            sessionIssue: true,
            error: 'Không tìm thấy cơ sở dữ liệu phiên sessions.db',
            syncedAt: new Date().toISOString()
        }
    }

    const db = openSessionDb(dbPath)
    let sessionRow
    try {
        sessionRow =
            db
                .prepare(
                    'SELECT platform, storage_state, fingerprint, updated_at FROM sessions WHERE LOWER(email) = LOWER(?) AND platform = ?'
                )
                .get(email, 'desktop') ??
            db
                .prepare(
                    'SELECT platform, storage_state, fingerprint, updated_at FROM sessions WHERE LOWER(email) = LOWER(?)'
                )
                .get(email)
    } finally {
        closeSessionDb(db)
    }

    if (!sessionRow?.storage_state) {
        return {
            email,
            ok: false,
            sessionIssue: true,
            error: 'Tài khoản chưa có cookies phiên đăng nhập trong sessions.db',
            syncedAt: new Date().toISOString()
        }
    }

    let storageState
    let fingerprint
    try {
        storageState = JSON.parse(sessionRow.storage_state)
    } catch {
        storageState = null
    }
    try {
        fingerprint = sessionRow.fingerprint ? JSON.parse(sessionRow.fingerprint) : null
    } catch {
        fingerprint = null
    }

    const initialCookies = Array.isArray(storageState?.cookies) ? storageState.cookies : []
    if (!initialCookies.length) {
        return {
            email,
            ok: false,
            sessionIssue: true,
            error: 'Phiên đăng nhập rỗng (0 cookies)',
            syncedAt: new Date().toISOString()
        }
    }

    const jar = { cookies: [...initialCookies], changed: false }
    const baseHeaders = extractBaseHeaders(fingerprint)
    const impit = new Impit({ browser: 'chrome', timeout: 20000 })

    const snapshot = {
        email,
        ok: false,
        sessionIssue: false,
        source: null,
        availablePoints: null,
        lifetimePoints: null,
        lifetimePointsRedeemed: null,
        lifetimeGivingPoints: null,
        level: null,
        pointsProgress: null,
        pointsRemaining: null,
        country: null,
        streakDays: null,
        streakProtection: null,
        counters: null,
        goal: null,
        profile: null,
        catalogItemCount: 0,
        warnings: [],
        orders: [],
        error: null,
        syncedAt: new Date().toISOString()
    }

    const discoveredOrders = new Map()

    // 1. Bing Flyout UserInfo API
    try {
        const res = await sessionRequest(impit, jar, FLYOUT_USERINFO_URL, baseHeaders, true)
        if (res.status >= 200 && res.status < 300 && res.json && typeof res.json === 'object') {
            const data = res.json
            const userInfo = data.userInfo ?? {}
            const flyout = data.flyoutResult ?? {}
            const userStatus = flyout.userStatus ?? {}

            const balance = toSafeInt(userStatus.availablePoints ?? userInfo.balance)
            if (balance !== null) {
                snapshot.ok = true
                snapshot.source = 'bing-flyout'
                snapshot.availablePoints = balance
                snapshot.lifetimePoints = toSafeInt(userStatus.lifetimePoints)
                snapshot.lifetimePointsRedeemed = toSafeInt(userStatus.lifetimePointsRedeemed)
                snapshot.lifetimeGivingPoints = toSafeInt(
                    userStatus.lifetimeGivingPoints ?? userInfo.lifetimeGivingPoints
                )
                snapshot.level = normalizeLevel(userStatus.levelInfo?.activeLevel) ?? normalizeLevel(userStatus.level)
                snapshot.pointsProgress = toSafeInt(userStatus.levelInfo?.progress)
                const progMax = toSafeInt(userStatus.levelInfo?.progressMax)
                if (snapshot.pointsProgress !== null && progMax !== null) {
                    snapshot.pointsRemaining = Math.max(0, progMax - snapshot.pointsProgress)
                }
                snapshot.country =
                    (userInfo.rewardsCountry ?? userInfo.profile?.attributes?.country ?? '').toUpperCase() || null
                snapshot.counters = parseCounters(userStatus.counters)
                snapshot.catalogItemCount = Array.isArray(userInfo.catalogItems) ? userInfo.catalogItems.length : 0

                // Parse user-selected Rewards goal from profile.attributes.goal (e.g. {"sku":"000499012012"})
                let profileGoalSku = null
                const rawProfileGoal = userInfo.profile?.attributes?.goal
                if (typeof rawProfileGoal === 'string' && rawProfileGoal.trim()) {
                    try {
                        const parsedGoal = JSON.parse(rawProfileGoal)
                        if (typeof parsedGoal?.sku === 'string' && parsedGoal.sku.trim()) {
                            profileGoalSku = parsedGoal.sku.trim()
                        }
                    } catch {
                        /* ignore malformed goal JSON */
                    }
                } else if (rawProfileGoal && typeof rawProfileGoal === 'object' && rawProfileGoal.sku) {
                    profileGoalSku = String(rawProfileGoal.sku).trim()
                }

                if (profileGoalSku && Array.isArray(userInfo.catalogItems)) {
                    const matched = userInfo.catalogItems.find(
                        item => String(item?.name ?? '').trim() === profileGoalSku
                    )
                    const matchedPrice = toSafeInt(matched?.price ?? matched?.points)
                    if (matched && matchedPrice && matchedPrice > 0) {
                        snapshot.goal = {
                            sku: profileGoalSku,
                            title: String(
                                matched.attributes?.title ?? matched.title ?? matched.name ?? 'Mục tiêu đổi quà'
                            ).trim(),
                            points: matchedPrice
                        }
                    }
                }

                if (!snapshot.goal) {
                    const rawGoal = flyout.userGoal ?? userInfo.catalogGoal
                    const goalPrice = toSafeInt(rawGoal?.price ?? rawGoal?.points)
                    if (
                        rawGoal &&
                        typeof rawGoal === 'object' &&
                        goalPrice &&
                        goalPrice > 0 &&
                        rawGoal.isHidden !== true &&
                        String(rawGoal.attributes?.user_defined_goal).toLowerCase() !== 'false'
                    ) {
                        snapshot.goal = {
                            sku: rawGoal.name ? String(rawGoal.name) : null,
                            title: String(
                                rawGoal.attributes?.title ?? rawGoal.title ?? rawGoal.name ?? 'Mục tiêu đổi quà'
                            ).trim(),
                            points: goalPrice
                        }
                    }
                }

                // Prefer flyout.userOrders (has full attributes object), then userInfo.orders
                const rawOrders = [
                    ...(Array.isArray(flyout.userOrders) ? flyout.userOrders : []),
                    ...(Array.isArray(userInfo.orders) ? userInfo.orders : [])
                ]
                for (const ord of rawOrders) {
                    const norm = normalizeRawOrder(ord, email)
                    if (norm && !discoveredOrders.has(norm.orderId || norm.id)) {
                        discoveredOrders.set(norm.orderId || norm.id, norm)
                    }
                }
            }
        }
    } catch {
        /* fallback */
    }

    // 2. Rewards Dashboard userInfoApi
    try {
        const res = await sessionRequest(impit, jar, REWARDS_USERINFO_URL, baseHeaders, true)
        if (res.status >= 200 && res.status < 300 && res.json && typeof res.json === 'object') {
            const dash = res.json.dashboard ?? res.json
            const userStatus = dash?.userStatus ?? {}
            const balance = toSafeInt(userStatus.availablePoints)
            if (balance !== null) {
                snapshot.ok = true
                snapshot.source = snapshot.source ? `${snapshot.source}+rewards-api` : 'rewards-api'
                snapshot.availablePoints ??= balance
                if (snapshot.lifetimePoints == null) snapshot.lifetimePoints = toSafeInt(userStatus.lifetimePoints)
                if (snapshot.lifetimePointsRedeemed == null) {
                    snapshot.lifetimePointsRedeemed = toSafeInt(userStatus.lifetimePointsRedeemed)
                }
                snapshot.level ??= normalizeLevel(userStatus.levelInfo?.activeLevel) ?? normalizeLevel(userStatus.level)
                snapshot.counters ??= parseCounters(userStatus.counters)

                if (dash?.streakPromotion) {
                    snapshot.streakDays ??= toSafeInt(
                        dash.streakPromotion.activityProgress ?? dash.streakPromotion.attributes?.activityprogress
                    )
                }
                if (dash?.streakProtectionPromo) {
                    const st = String(dash.streakProtectionPromo.streakProtectionStatus ?? '').toLowerCase()
                    snapshot.streakProtection ??= st === 'on' || st === 'true' || st === 'enabled'
                }

                const rawOrders = Array.isArray(dash?.userOrders)
                    ? dash.userOrders
                    : Array.isArray(res.json.orders)
                      ? res.json.orders
                      : []
                for (const ord of rawOrders) {
                    const norm = normalizeRawOrder(ord, email)
                    if (norm && !discoveredOrders.has(norm.orderId || norm.id)) {
                        discoveredOrders.set(norm.orderId || norm.id, norm)
                    }
                }
            }
        }
    } catch {
        /* fallback */
    }

    // 3. Earn Page React Flight Payload
    if (!snapshot.ok || !snapshot.lifetimePoints || snapshot.streakDays === null) {
        try {
            const res = await sessionRequest(impit, jar, REWARDS_EARN_URL, baseHeaders, false)
            if (res.status >= 200 && res.status < 300 && typeof res.text === 'string') {
                const parsed = parseEarnFlightHtml(res.text)
                if (parsed) {
                    snapshot.ok = true
                    snapshot.source = snapshot.source ? `${snapshot.source}+earn-flight` : 'earn-flight'
                    snapshot.availablePoints ??= parsed.availablePoints
                    if (snapshot.lifetimePoints == null && parsed.lifetimePoints) {
                        snapshot.lifetimePoints = parsed.lifetimePoints
                    }
                    if (snapshot.lifetimePointsRedeemed == null && parsed.lifetimePointsRedeemed) {
                        snapshot.lifetimePointsRedeemed = parsed.lifetimePointsRedeemed
                    }
                    snapshot.level ??= parsed.level
                    snapshot.streakDays ??= parsed.streakDays
                    snapshot.streakProtection ??= parsed.streakProtection
                }
            }
        } catch {
            /* ignore */
        }
    }

    // 4. Rewards Home Profile (Display Name + Real Microsoft Account Avatar)
    try {
        const homeRes = await sessionRequest(impit, jar, REWARDS_HOME_URL, baseHeaders, false)
        const homeHtml = homeRes.status >= 200 && homeRes.status < 300 ? homeRes.text : ''
        const { displayName, profilePictureUrl } = extractProfileFromHomeHtml(homeHtml, jar.cookies)
        const avatarRes = await fetchAndCacheAvatar(impit, jar, baseHeaders, projectRoot, email, profilePictureUrl)
        snapshot.profile = {
            displayName: displayName || null,
            initials: buildInitials(displayName, email),
            hasAvatar: avatarRes.hasAvatar,
            avatarUpdatedAt: avatarRes.avatarUpdatedAt
        }
    } catch {
        const existingAvatar = getAvatarFilePath(projectRoot, email)
        snapshot.profile = {
            displayName: null,
            initials: buildInitials(null, email),
            hasAvatar: Boolean(existingAvatar),
            avatarUpdatedAt: existingAvatar ? Date.now() : null
        }
    }

    // 5. Rewards Order History & Exact Voucher Credentials (getCode Server Action)
    if (snapshot.ok && (discoveredOrders.size > 0 || (snapshot.lifetimePointsRedeemed ?? 0) > 0)) {
        try {
            const ohRes = await sessionRequest(impit, jar, REWARDS_ORDERHISTORY_URL, baseHeaders, false)
            if (ohRes.status >= 200 && ohRes.status < 300 && typeof ohRes.text === 'string') {
                const historyItems = parseOrderHistoryHtml(ohRes.text)
                if (!historyItems.length) snapshot.partial = true
                const actionId = historyItems.some(i => i.hasRedeemInstructions)
                    ? await resolveGetCodeActionId(impit, baseHeaders, ohRes.text)
                    : null

                for (const item of historyItems) {
                    const rawStatus = String(item.status || '').toLowerCase()
                    if (rawStatus.includes('decline') || rawStatus.includes('cancel') || rawStatus.includes('reject')) {
                        discoveredOrders.delete(item.orderId)
                        continue
                    }

                    const existing = discoveredOrders.get(item.orderId)
                    const price = toSafeInt(item.price) ?? existing?.pointsSpent ?? 0
                    const title = String(item.title || existing?.title || 'Microsoft Rewards Gift').trim()
                    const { brand, colorTheme } = inferBrandAndTheme(title)
                    const amountVnd = existing?.amountVnd || inferAmountVnd(title, price, null)
                    const valueLabel = existing?.valueLabel || inferValueLabel(title, amountVnd, price)
                    const parsedTime = item.date ? Date.parse(item.date) : NaN
                    const redeemedAt = Number.isFinite(parsedTime)
                        ? new Date(parsedTime).toISOString()
                        : (existing?.redeemedAt ?? new Date().toISOString())

                    let credentials = existing?.credentials ?? []
                    if (item.hasRedeemInstructions && actionId) {
                        const fetchedCreds = await fetchOrderCredentials(
                            impit,
                            jar,
                            baseHeaders,
                            actionId,
                            item.orderId
                        )
                        if (fetchedCreds?.length) {
                            credentials = fetchedCreds
                        }
                    }

                    const urlCred = credentials.find(c => c.type === 'url' || /^https?:\/\//i.test(c.value))
                    const codeCred = credentials.find(
                        c =>
                            c.type === 'code' ||
                            c.type === 'pin' ||
                            (!/^https?:\/\//i.test(c.value) && c.type !== 'date')
                    )
                    const pinCred = credentials.find(c => c.type === 'pin' || /pin/i.test(c.label))
                    const dateCred = credentials.find(c => c.type === 'date' || /expir|hết hạn/i.test(c.label))

                    let expiresAt = existing?.expiresAt ?? null
                    if (dateCred?.value) {
                        const expTs = Date.parse(dateCred.value)
                        if (Number.isFinite(expTs)) expiresAt = new Date(expTs).toISOString()
                    }

                    const bestCode =
                        codeCred?.value ||
                        urlCred?.value ||
                        existing?.code ||
                        `ORD-${String(item.orderId).slice(0, 8).toUpperCase()}`

                    const status =
                        rawStatus.includes('progress') || rawStatus.includes('pending')
                            ? 'pending'
                            : (existing?.status ?? 'available')

                    const mergedOrder = {
                        ...(existing ?? {}),
                        id: `order-${item.orderId}`,
                        orderId: item.orderId,
                        accountEmail: email,
                        brand,
                        title,
                        valueLabel,
                        amountVnd,
                        pointsSpent: price,
                        code: bestCode,
                        redeemUrl: urlCred?.value ?? null,
                        pin: pinCred?.value ?? null,
                        credentials,
                        imageUrl: item.imageUrl || null,
                        provider: item.provider || null,
                        sku: item.sku || null,
                        orderStatus: item.status || 'Shipped',
                        status,
                        redeemedAt,
                        expiresAt,
                        notes: existing?.notes || `Đơn hàng #${item.orderId} · ${item.provider || 'Microsoft Rewards'}`,
                        colorTheme,
                        syncedFromMicrosoft: true
                    }
                    discoveredOrders.set(item.orderId, mergedOrder)
                }
            } else snapshot.partial = true
        } catch {
            snapshot.partial = true
        }
    }

    if (jar.changed) {
        const writeDb = openSessionDb(dbPath)
        try {
            const newState = JSON.stringify({ ...storageState, cookies: jar.cookies })
            writeDb
                .prepare(
                    'UPDATE sessions SET storage_state = ?, updated_at = ? WHERE LOWER(email) = LOWER(?) AND platform = ? AND updated_at = ? AND storage_state = ?'
                )
                .run(newState, Date.now(), email, sessionRow.platform, sessionRow.updated_at, sessionRow.storage_state)
        } catch {
            /* ignore */
        } finally {
            closeSessionDb(writeDb, { checkpoint: true })
        }
    }

    snapshot.orders = [...discoveredOrders.values()]
    const redeemedFromOrders = snapshot.orders.reduce((sum, o) => sum + (Number(o.pointsSpent) || 0), 0)
    if (!snapshot.lifetimePointsRedeemed && redeemedFromOrders > 0) {
        snapshot.lifetimePointsRedeemed = redeemedFromOrders
    }
    if (!snapshot.lifetimePoints && snapshot.availablePoints !== null) {
        snapshot.estimated = true
        snapshot.lifetimePoints = snapshot.availablePoints + (snapshot.lifetimePointsRedeemed || 0)
    }

    if (!snapshot.ok) {
        snapshot.sessionIssue = !!jar.sessionIssue
        snapshot.error =
            'Không đọc được điểm trực tiếp qua HTTP (Phiên có thể cần làm mới bằng npm run manual-login hoặc chạy bot)'
    }
    return snapshot
}

export async function collectAllAccountsRewards(projectRoot, sessionPath, emails) {
    const results = []
    for (const email of emails) {
        const res = await collectSingleAccountRewards(projectRoot, sessionPath, email)
        results.push(res)
    }
    return results
}
