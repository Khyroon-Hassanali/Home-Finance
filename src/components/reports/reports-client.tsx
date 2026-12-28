"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, FileText } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { REPORT_DEFINITIONS, type ReportKey, type ReportResult } from "@/lib/reports/generator";

interface ReportsClientProps {
  activeReport: ReportResult;
  from: string;
  to: string;
}

export function ReportsClient({ activeReport, from, to }: ReportsClientProps) {
  const router = useRouter();
  const [selectedKey, setSelectedKey] = useState<ReportKey>(activeReport.key);
  const [fromDate, setFromDate] = useState(from);
  const [toDate, setToDate] = useState(to);

  function applyReport(nextKey: string, nextFrom: string, nextTo: string) {
    const params = new URLSearchParams();
    params.set("report", nextKey);
    if (nextFrom) params.set("from", nextFrom);
    if (nextTo) params.set("to", nextTo);
    router.push(`/reports?${params.toString()}`);
  }

  function exportUrl(format: "csv" | "xlsx" | "pdf") {
    const params = new URLSearchParams();
    params.set("format", format);
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    return `/api/exports/${activeReport.key}?${params.toString()}`;
  }

  const def = REPORT_DEFINITIONS.find((d) => d.key === activeReport.key);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Reports &amp; Exports</h1>
          <p className="text-sm text-muted-foreground">
            12 live household reports generated directly from the PostgreSQL ledger.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <a href={exportUrl("csv")}>
              <Download className="h-4 w-4" />
              CSV
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={exportUrl("xlsx")}>
              <FileSpreadsheet className="h-4 w-4" />
              Excel
            </a>
          </Button>
          <Button asChild size="sm">
            <a href={exportUrl("pdf")}>
              <FileText className="h-4 w-4" />
              PDF
            </a>
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="p-4 grid grid-cols-1 gap-3 sm:grid-cols-4 items-end">
          <div className="sm:col-span-2 space-y-1.5">
            <Label>Report</Label>
            <Select
              value={selectedKey}
              onValueChange={(v) => {
                setSelectedKey(v as ReportKey);
                applyReport(v, fromDate, toDate);
              }}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {REPORT_DEFINITIONS.map((r) => (
                  <SelectItem key={r.key} value={r.key}>
                    {r.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>From</Label>
            <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </div>
          <div className="flex gap-2 items-end">
            <div className="flex-1 space-y-1.5">
              <Label>To</Label>
              <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </div>
            <Button variant="secondary" onClick={() => applyReport(selectedKey, fromDate, toDate)}>
              Apply
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{activeReport.title}</CardTitle>
          <CardDescription>{def?.description}</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                {activeReport.columns.map((col) => (
                  <TableHead key={col}>{col}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {activeReport.rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={activeReport.columns.length} className="text-center py-8 text-muted-foreground">
                    No records found for this report and date range.
                  </TableCell>
                </TableRow>
              ) : (
                activeReport.rows.map((row, rIdx) => (
                  <TableRow key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <TableCell key={cIdx} className={typeof cell === "number" ? "tabular-nums font-medium" : ""}>
                        {typeof cell === "number" ? cell.toLocaleString() : cell}
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
