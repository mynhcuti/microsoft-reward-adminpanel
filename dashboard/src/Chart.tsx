import { lazy, Suspense, type ComponentProps } from 'react'
const Plot = lazy(() => import('./Plot'))
export default function Chart(props: ComponentProps<typeof Plot>) {
    return (
        <Suspense fallback={<div className="inset" style={{ height: props.height ?? 230 }} />}>
            <Plot {...props} />
        </Suspense>
    )
}
