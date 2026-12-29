// Loaded only by the isolated fixture child. Never let a fixture contact a real notification service.
const fs = process.getBuiltinModule('node:fs')
globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(url)
    if (opts.redirect !== 'error' || u.protocol !== 'https:') throw Error('Unsafe request')
    if (u.hostname === 'api.telegram.org' && u.pathname.endsWith('/getUpdates')) {
        if (u.pathname.startsWith('/bot111111:')) return new Response('', { status: 409 })
        return Response.json({
            ok: true,
            result: [{ message: { chat: { id: 123456789, type: 'private' }, text: 'PRIVATE' } }]
        })
    }
    if (!['discord.com', 'api.telegram.org', 'ntfy.sh'].includes(u.hostname) || opts.method !== 'POST')
        throw Error('Unexpected destination')
    if (u.hostname === 'discord.com') return new Response('PRIVATE', { status: 403 })
    if (
        u.hostname === 'ntfy.sh' &&
        (opts.headers.Authorization !== 'Bearer fake-test-token' || u.pathname !== '/sample-topic')
    )
        return new Response('', { status: 401 })
    const message = u.hostname === 'api.telegram.org' ? JSON.parse(opts.body).text : opts.body
    fs.appendFileSync('outbox.log', message + '\n')
    return Response.json({ ok: true })
}
