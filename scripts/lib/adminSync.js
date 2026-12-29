// Keep one pending request per account. Serialize collection to avoid loading all browser sessions at once.
export function createSyncQueue({ collect, commit, notify }) {
    const pending = new Map()
    let tail = Promise.resolve()
    function enqueue(email) {
        const key = email.toLowerCase()
        if (pending.has(key)) return pending.get(key)
        const job = tail
            .then(async () => {
                let snapshot
                try {
                    snapshot = await collect(email)
                } catch {
                    snapshot = {
                        email,
                        ok: false,
                        error: 'Không thể đồng bộ tài khoản.',
                        syncedAt: new Date().toISOString()
                    }
                }
                const added = commit(snapshot)
                return { added, failed: !snapshot.ok || !!snapshot.partial }
            })
            .finally(() => pending.delete(key))
        pending.set(key, job)
        tail = job.catch(() => {})
        return job
    }
    return async emails => {
        const results = await Promise.allSettled([...new Set(emails)].map(enqueue))
        const failure = results.find(r => r.status === 'rejected')
        const failed = results.filter(r => r.status === 'rejected' || r.value.failed).length
        notify({ failed, total: results.length })
        if (failure) throw failure.reason
        return { failed, addedOrders: results.reduce((sum, r) => sum + r.value.added, 0) }
    }
}
