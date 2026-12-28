"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface EnvelopeChartDatum {
  name: string;
  balance: number;
  target: number;
}

interface SpendingChartDatum {
  name: string;
  value: number;
  color: string;
}

const FALLBACK_COLORS = ["#0f766e", "#0284c7", "#4f46e5", "#d97706", "#059669", "#dc2626", "#7c3aed"];

export function DashboardCharts({
  envelopeData,
  spendingData,
  baseCurrency,
}: {
  envelopeData: EnvelopeChartDatum[];
  spendingData: SpendingChartDatum[];
  baseCurrency: string;
}) {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Envelope Balances vs Monthly Targets</CardTitle>
          <CardDescription>Original base-currency envelopes ({baseCurrency})</CardDescription>
        </CardHeader>
        <CardContent className="h-72">
          {envelopeData.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Add envelopes to visualize allocation vs targets.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={envelopeData} margin={{ top: 8, right: 8, left: 0, bottom: 24 }}>
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11 }}
                  angle={-20}
                  textAnchor="end"
                  interval={0}
                />
                <YAxis tick={{ fontSize: 11 }} width={64} />
                <Tooltip />
                <Bar dataKey="target" name="Target" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="balance" name="Balance" fill="#0f766e" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Spending Breakdown (This Month)</CardTitle>
          <CardDescription>Actual expenses recorded in {baseCurrency}</CardDescription>
        </CardHeader>
        <CardContent className="h-72">
          {spendingData.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Record expenses to see spending distribution.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={spendingData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="48%"
                  innerRadius={52}
                  outerRadius={88}
                  paddingAngle={2}
                >
                  {spendingData.map((entry, idx) => (
                    <Cell key={entry.name} fill={entry.color || FALLBACK_COLORS[idx % FALLBACK_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
