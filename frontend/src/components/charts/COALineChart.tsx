import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

export interface LineSeriesSpec {
  dataKey: string
  name: string
  color: string
  dashed?: boolean
}

interface COALineChartProps {
  data: Array<Record<string, string | number>>
  xKey: string
  series: LineSeriesSpec[]
  height?: number
  yLabel?: string
}

export function COALineChart({
  data,
  xKey,
  series,
  height = 260,
  yLabel,
}: COALineChartProps) {
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 16, left: 6, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
          <XAxis dataKey={xKey} stroke="#64748B" tick={{ fill: '#475569', fontSize: 12 }} />
          <YAxis
            stroke="#64748B"
            tick={{ fill: '#475569', fontSize: 12 }}
            label={
              yLabel
                ? { value: yLabel, angle: -90, position: 'insideLeft', fill: '#475569', fontSize: 11 }
                : undefined
            }
          />
          <Tooltip
            contentStyle={{
              backgroundColor: '#FFFFFF',
              borderColor: '#CBD5E1',
              borderRadius: 10,
              color: '#15243A',
              fontSize: '0.8rem',
              boxShadow: '0 8px 24px rgba(21, 36, 58, 0.12)',
            }}
          />
          <Legend wrapperStyle={{ fontSize: '0.78rem', color: '#15243A' }} />
          {series.map((s) => (
            <Line
              key={s.dataKey}
              type="monotone"
              dataKey={s.dataKey}
              name={s.name}
              stroke={s.color}
              strokeWidth={2.5}
              strokeDasharray={s.dashed ? '6 4' : undefined}
              dot={{ r: 4 }}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
