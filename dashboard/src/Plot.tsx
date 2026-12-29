import { useEffect, useRef } from 'react'
import { init, use, graphic } from 'echarts/core'
import { LineChart, BarChart, PieChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { usePrefs } from './data'
import { Empty } from './ui'
use([LineChart, BarChart, PieChart, GridComponent, TooltipComponent, LegendComponent, SVGRenderer])
export type Datum = { label: string; value: number | null }
export default function Chart({
    points,
    type = 'line',
    height = 230,
    title
}: {
    points: Datum[]
    type?: 'line' | 'bar' | 'pie'
    height?: number
    title: string
}) {
    const ref = useRef<HTMLDivElement>(null),
        prefs = usePrefs()
    const empty = !points.some(p => p.value != null && (type !== 'pie' || p.value > 0))
    useEffect(() => {
        const el = ref.current
        if (!el || empty) return
        const style = getComputedStyle(el)
        const color = (key: string) => style.getPropertyValue('--' + key).trim()
        const chart = init(el, undefined, { renderer: 'svg' })
        const accent = color('accent')
        const alpha = (v: number) =>
            'rgba(' + [1, 3, 5].map(i => parseInt(accent.slice(i, i + 2), 16)).join(',') + ',' + v + ')'
        const line = type === 'line'
        const colors = [accent, '#45d6bd', '#ffad72', '#ea8eb9', '#63adff', '#c3a2ff']
        const common = {
            textStyle: { fontFamily: 'Inter Variable, sans-serif', color: color('muted'), fontSize: 11 },
            animation: !matchMedia('(prefers-reduced-motion:reduce)').matches,
            animationDuration: 400,
            color: colors,
            tooltip: {
                trigger: type === 'pie' ? 'item' : 'axis',
                confine: true,
                renderMode: 'richText',
                backgroundColor: color('raised'),
                borderColor: color('line'),
                textStyle: { color: color('ink') }
            }
        }
        chart.setOption(
            type === 'pie'
                ? {
                      ...common,
                      legend: { type: 'scroll', bottom: 0, textStyle: { color: color('muted') } },
                      series: [
                          {
                              type: 'pie',
                              radius: ['52%', '77%'],
                              center: ['50%', '44%'],
                              padAngle: 3,
                              label: { show: false },
                              data: points.map(p => ({ name: p.label, value: p.value }))
                          }
                      ]
                  }
                : {
                      ...common,
                      grid: { left: 6, right: 19, top: 20, bottom: 8, containLabel: true },
                      xAxis: {
                          type: 'category',
                          data: points.map(p => p.label),
                          boundaryGap: !line,
                          axisLabel: {
                              margin: 14,
                              hideOverlap: true,
                              color: color('muted'),
                              width: 85,
                              overflow: 'truncate'
                          },
                          axisTick: { show: false },
                          axisLine: { show: false }
                      },
                      yAxis: {
                          type: 'value',
                          minInterval: 1,
                          scale: line,
                          splitNumber: 4,
                          axisLabel: { color: color('muted') },
                          splitLine: { lineStyle: { color: color('line'), type: 'dashed' } }
                      },
                      series: [
                          {
                              name: title,
                              type,
                              data: points.map(p => p.value),
                              barMaxWidth: 48,
                              itemStyle: line
                                  ? { color: accent, borderWidth: 2, borderColor: color('surface') }
                                  : { borderRadius: [6, 6, 0, 0], colorBy: 'data' },
                              showSymbol: true,
                              symbol: 'circle',
                              symbolSize: points.length > 40 ? 5 : 8,
                              smooth: 0.28,
                              connectNulls: false,
                              lineStyle: { width: 3 },
                              areaStyle: line
                                  ? {
                                        color: new graphic.LinearGradient(0, 0, 0, 1, [
                                            { offset: 0, color: alpha(0.52) },
                                            { offset: 1, color: alpha(0.015) }
                                        ])
                                    }
                                  : undefined
                          }
                      ]
                  }
        )
        const observer = new ResizeObserver(() => chart.resize())
        observer.observe(el)
        return () => {
            observer.disconnect()
            chart.dispose()
        }
    }, [points, type, title, empty, prefs])
    return (
        <div className="chart" role="img" aria-label={title} style={{ height }} ref={empty ? undefined : ref}>
            {empty && <Empty />}
        </div>
    )
}
