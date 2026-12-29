import { useEffect, useRef, useState, type ReactNode, type ComponentProps } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { Slot } from '@radix-ui/react-slot'
import { cva } from 'class-variance-authority'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { animate, useReducedMotion } from 'motion/react'
import { Inbox, X, ArrowUpRight } from 'lucide-react'
import { usePrefs, trans, num, accountName, type Account } from './data'

// shadcn/ui-style composable buttons and dialogs backed by Radix.
const variants = cva('btn inline-flex items-center justify-center gap-2', {
    variants: { variant: { primary: 'primary', secondary: 'secondary', ghost: 'ghost', danger: 'danger' } },
    defaultVariants: { variant: 'secondary' }
})
export function Button({
    variant,
    asChild,
    className,
    ...props
}: ComponentProps<'button'> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; asChild?: boolean }) {
    const Comp = asChild ? Slot : 'button'
    return <Comp type="button" className={twMerge(clsx(variants({ variant }), className))} {...props} />
}
export function Icon({ title, children, ...props }: ComponentProps<'button'> & { title: string }) {
    return (
        <Button variant="ghost" className="icon" title={title} aria-label={title} {...props}>
            {children}
        </Button>
    )
}
export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
    const t = trans(usePrefs(s => s.lang))
    return (
        <DialogPrimitive.Root
            open
            onOpenChange={v => {
                if (!v) close()
            }}
        >
            <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="veil" />
                <DialogPrimitive.Content className="modal" aria-describedby={undefined}>
                    <div className="row between">
                        <DialogPrimitive.Title>{title}</DialogPrimitive.Title>
                        <Icon title={t('Đóng', 'Close')} onClick={close}>
                            <X />
                        </Icon>
                    </div>
                    {children}
                </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    )
}
export function Empty({ children }: { children?: ReactNode }) {
    const t = trans(usePrefs(s => s.lang))
    return (
        <div className="empty">
            <Inbox />
            {children ?? t('Chưa có dữ liệu', 'No data yet')}
        </div>
    )
}
export function Count({ value }: { value: number | null }) {
    const el = useRef<HTMLSpanElement>(null),
        previous = useRef(0),
        reduced = useReducedMotion()
    const lang = usePrefs(s => s.lang)
    useEffect(() => {
        if (!el.current || value == null || reduced) return
        const controls = animate(previous.current, value, {
            duration: 0.52,
            ease: 'easeOut',
            onUpdate: n => {
                if (el.current) el.current.textContent = num(Math.round(n))
            }
        })
        previous.current = value
        return () => controls.stop()
    }, [value, reduced, lang])
    return <span ref={el}>{num(value)}</span>
}
export function Avatar({ a }: { a: Account }) {
    const privacy = usePrefs(s => s.private),
        [failed, fail] = useState(false)
    return (
        <span className={'avatar hue' + (a.index % 5)}>
            {!privacy && a.avatarUrl && !failed ? (
                <img src={a.avatarUrl} alt="" onError={() => fail(true)} />
            ) : privacy ? (
                '#' + a.index
            ) : (
                a.initials
            )}
        </span>
    )
}
export function Identity({ a }: { a: Account }) {
    const privacy = usePrefs(s => s.private)
    return (
        <div className="row">
            <Avatar a={a} />
            <div className="clip">
                <b>{accountName(a)}</b>
                <small>{privacy ? '••••@••••' : a.email}</small>
            </div>
        </div>
    )
}
export function More({ onClick }: { onClick: () => void }) {
    const t = trans(usePrefs(s => s.lang))
    return (
        <button className="link row" onClick={onClick}>
            {t('Xem tất cả', 'View all')}
            <ArrowUpRight size={15} />
        </button>
    )
}
export function Meter({ value }: { value: number }) {
    return (
        <div
            className="meter"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, Math.max(0, value))}
        >
            <i style={{ width: Math.min(100, Math.max(0, value)) + '%' }} />
        </div>
    )
}
export function Choice({
    value,
    options,
    change
}: {
    value: string
    options: string[][]
    change: (v: string) => void
}) {
    return (
        <div className="choice">
            {options.map(([v, title]) => (
                <button key={v} type="button" aria-pressed={v === value} onClick={() => change(v)}>
                    {title}
                </button>
            ))}
        </div>
    )
}
export function Labeled({ title, children }: { title: string; children: ReactNode }) {
    return (
        <label className="field">
            {title}
            {children}
        </label>
    )
}
export function Download({ save }: { save: (kind: string) => void }) {
    const t = trans(usePrefs(s => s.lang))
    return (
        <select aria-label={t('Xuất báo cáo', 'Export report')} value="" onChange={e => save(e.target.value)}>
            <option disabled value="">
                {t('Xuất báo cáo', 'Export report')}
            </option>
            {['CSV', 'Excel', 'PDF'].map(k => (
                <option key={k}>{k}</option>
            ))}
        </select>
    )
}
