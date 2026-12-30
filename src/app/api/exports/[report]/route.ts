import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ACTIVE_HOUSEHOLD_COOKIE } from "@/lib/auth/session";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";
import { isSectionVisible, normalizeHiddenFeatures } from "@/lib/household/visibility";
import { canPerform, type HouseholdRole } from "@/lib/auth/permissions";
import {
  REPORT_DEFINITIONS,
  generateHouseholdReport,
  serializeCsv,
  type ReportKey,
} from "@/lib/reports/generator";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ report: string }> }
) {
  const { report } = await context.params;
  if (!REPORT_DEFINITIONS.some((d) => d.key === report)) {
    return NextResponse.json({ error: "Unknown report key" }, { status: 404 });
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const rl = checkRateLimit(`export:${getClientIp(request)}:${user.id}`, {
    limit: 20,
    windowMs: 10 * 60 * 1000,
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

  const requestedHouseholdId = request.nextUrl.searchParams.get("householdId")?.trim() || null;
  if (requestedHouseholdId && !/^[0-9a-f-]{36}$/i.test(requestedHouseholdId)) {
    return NextResponse.json({ error: "Invalid householdId parameter." }, { status: 400 });
  }

  const cookieStore = await cookies();
  const preferredHouseholdId = cookieStore.get(ACTIVE_HOUSEHOLD_COOKIE)?.value ?? null;

  const { data: membershipRows } = await supabase
    .from("household_members")
    .select("household_id, role, is_super_admin, status, permissions, households(name, base_currency, created_by, hidden_features)")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("joined_at", { ascending: true });

  const activeRows = (membershipRows ?? []).filter((r) => Boolean(r.households));
  if (activeRows.length === 0) {
    return NextResponse.json({ error: "No active household" }, { status: 403 });
  }

  let membership = activeRows[0];
  if (requestedHouseholdId) {
    const matched = activeRows.find((r) => r.household_id === requestedHouseholdId);
    if (!matched) {
      return NextResponse.json({ error: "Forbidden: not a member of requested household." }, { status: 403 });
    }
    membership = matched;
  } else if (preferredHouseholdId) {
    membership = activeRows.find((r) => r.household_id === preferredHouseholdId) ?? activeRows[0];
  }

  if (!membership || !membership.households) {
    return NextResponse.json({ error: "No active household" }, { status: 403 });
  }

  const hhMeta = (Array.isArray(membership.households) ? membership.households[0] : membership.households) as {
    name: string;
    base_currency: string;
    created_by?: string;
    hidden_features?: unknown;
  };
  const isSuperAdmin =
    Boolean((membership as { is_super_admin?: boolean }).is_super_admin) ||
    hhMeta.created_by === user.id;
  if (
    !isSectionVisible(
      { isSuperAdmin, hiddenFeatures: normalizeHiddenFeatures(hhMeta.hidden_features) },
      "reports",
      membership.role as string
    )
  ) {
    return NextResponse.json({ error: "Forbidden: reports are hidden for your role." }, { status: 403 });
  }

  const allowed = canPerform(
    {
      role: membership.role as HouseholdRole,
      status: membership.status as "active" | "invited" | "suspended",
      permissions: (membership.permissions ?? {}) as Record<string, boolean>,
    },
    "view_reports"
  );
  if (!allowed) {
    return NextResponse.json({ error: "Forbidden: view_reports permission required" }, { status: 403 });
  }

  const hh = (Array.isArray(membership.households) ? membership.households[0] : membership.households) as {
    name: string;
    base_currency: string;
  };

  const url = request.nextUrl;
  const format = (url.searchParams.get("format") ?? "csv").toLowerCase();
  const from = url.searchParams.get("from") ?? undefined;
  const to = url.searchParams.get("to") ?? undefined;

  const result = await generateHouseholdReport(
    supabase,
    membership.household_id as string,
    hh.base_currency,
    report as ReportKey,
    { from, to }
  );

  const filenameBase = `vellum-${report}-${new Date().toISOString().slice(0, 10)}`;

  if (format === "xlsx") {
    const wb = new ExcelJS.Workbook();
    wb.creator = "Vellum";
    const sheet = wb.addWorksheet(result.title.slice(0, 31));

    const headerRow = sheet.addRow(result.columns);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF0F766E" },
    };

    for (const row of result.rows) {
      sheet.addRow(row);
    }

    sheet.columns.forEach((col, i) => {
      const headerLen = result.columns[i]?.length ?? 12;
      col.width = Math.min(42, Math.max(14, headerLen + 6));
    });

    const buffer = await wb.xlsx.writeBuffer();
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filenameBase}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (format === "pdf") {
    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(14);
    doc.text(`${hh.name} — ${result.title}`, 14, 16);
    doc.setFontSize(9);
    doc.setTextColor(100);
    doc.text(`Generated: ${new Date(result.generatedAt).toLocaleString()} | Base currency: ${hh.base_currency}`, 14, 22);

    autoTable(doc, {
      startY: 28,
      head: [result.columns],
      body: result.rows.map((r) => r.map((cell) => String(cell))),
      headStyles: { fillColor: [15, 118, 110] },
      styles: { fontSize: 8 },
    });

    const pdfBytes = doc.output("arraybuffer");
    return new NextResponse(new Uint8Array(pdfBytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filenameBase}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  }

  // Default: CSV
  const csv = serializeCsv(result.columns, result.rows);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filenameBase}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
