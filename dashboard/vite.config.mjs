import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
export default defineConfig({
    plugins: [tailwindcss()],
    build: {
        rollupOptions: {
            onwarn(warn, defaultHandler) {
                if (warn.code === 'MODULE_LEVEL_DIRECTIVE' && warn.message.includes('use client')) return
                defaultHandler(warn)
            }
        },
        outDir: '../dist/admin',
        emptyOutDir: true,
        assetsInlineLimit: 0,
        chunkSizeWarningLimit: 700
    }
})
