import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'

export interface DonutSlice {
  name: string
  value: number
  color: string
}

interface COADonutBreakdownProps {
  slices: DonutSlice[]
  height?: number
}

export function COADonutBreakdown({ slices, height = 240 }: COADonutBreakdownProps) {
  const nonEmpty = slices.filter((s) => s.value > 0)
  const displaySlices =
    nonEmpty.length > 0 ? nonEmpty : [{ name: 'No Data', value: 1, color: '#CBD5E1' }]

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={displaySlices}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius={52}
            outerRadius={82}
            paddingAngle={3}
          >
            {displaySlices.map((entry) => (
              <Cell key={entry.name} fill={entry.color} />
            ))}
          </Pie>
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
        </PieChart>
      </ResponsiveContainer>
    </div>
  )
}
