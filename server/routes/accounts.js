const express = require("express");
const router = express.Router();
const supabase = require("../lib/supabaseClient");

function sumBy(rows, field) {
  return (rows ?? []).reduce((total, row) => total + Number(row[field] ?? 0), 0);
}

function invoiceStatus(invoice) {
  const total = Number(invoice.total_amount ?? 0);
  const paid = Number(invoice.paid_amount ?? 0);
  if (paid >= total) return "Paid";
  if (paid > 0) return "Partial";
  if (invoice.due_date && new Date(invoice.due_date) < new Date()) return "Overdue";
  return "Open";
}

router.get("/summary", async (_req, res) => {
  try {
    if (!supabase) {
      return res.status(200).json({
        success: true,
        source: "demo",
        accounts: null,
        warning: "Supabase is not configured. The frontend will show the built-in accounts preview.",
      });
    }

    const [invoicesResult, expensesResult, ledgerResult, refundsResult] = await Promise.all([
      supabase
        .from("account_invoices")
        .select("id, invoice_number, billing_cycle, due_date, total_amount, paid_amount, status, users(name, enrollment_number), rooms(room_number)")
        .order("due_date", { ascending: true })
        .limit(20),
      supabase
        .from("account_expenses")
        .select("id, reference_number, vendor_name, category, amount, status")
        .order("expense_date", { ascending: false })
        .limit(20),
      supabase
        .from("account_ledger_entries")
        .select("flow, category, accounting_impact, amount")
        .order("created_at", { ascending: false })
        .limit(500),
      supabase
        .from("security_deposit_refunds")
        .select("id, deposit_amount, deductions_amount, payable_amount, status, users(name)")
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

    const errors = [invoicesResult.error, expensesResult.error, ledgerResult.error, refundsResult.error].filter(Boolean);
    if (errors.length) {
      return res.status(200).json({
        success: true,
        source: "demo",
        accounts: null,
        warning: "Accounts tables are not available yet. Run the updated schema.sql in Supabase.",
      });
    }

    const invoices = invoicesResult.data ?? [];
    const expenses = expensesResult.data ?? [];
    const ledgerRows = ledgerResult.data ?? [];
    const refunds = refundsResult.data ?? [];
    const receivables = sumBy(invoices, "total_amount");
    const collected = sumBy(invoices, "paid_amount");
    const expenseTotal = sumBy(expenses, "amount");

    const ledgerMap = new Map();
    ledgerRows.forEach((row) => {
      const key = `${row.flow}-${row.category}-${row.accounting_impact}`;
      const current = ledgerMap.get(key) ?? {
        type: row.flow === "inflow" ? "Inflow" : "Outflow",
        category: row.category,
        impact: row.accounting_impact,
        count: 0,
        amount: 0,
      };
      current.count += 1;
      current.amount += Number(row.amount ?? 0);
      ledgerMap.set(key, current);
    });

    const accounts = {
      metrics: {
        receivables,
        collected,
        expenses: expenseTotal,
        arrears: Math.max(0, receivables - collected),
        occupancyRevenueRatio: receivables ? Math.round((collected / receivables) * 100) : 0,
      },
      invoices: invoices.slice(0, 8).map((invoice) => ({
        id: invoice.invoice_number ?? invoice.id,
        resident: invoice.users?.name ?? "Unassigned resident",
        room: invoice.rooms?.room_number ?? "No room",
        cycle: invoice.billing_cycle,
        dueDate: invoice.due_date,
        total: Number(invoice.total_amount ?? 0),
        paid: Number(invoice.paid_amount ?? 0),
        status: invoice.status ?? invoiceStatus(invoice),
        lines: ["Billing contract"],
      })),
      expenses: expenses.slice(0, 8).map((expense) => ({
        id: expense.reference_number ?? expense.id,
        vendor: expense.vendor_name,
        category: expense.category,
        amount: Number(expense.amount ?? 0),
        status: expense.status,
      })),
      ledger: Array.from(ledgerMap.values()).slice(0, 8),
      defaulters: invoices
        .filter((invoice) => invoiceStatus(invoice) === "Overdue" || invoiceStatus(invoice) === "Partial")
        .slice(0, 8)
        .map((invoice) => ({
          resident: invoice.users?.name ?? "Unassigned resident",
          balance: Math.max(0, Number(invoice.total_amount ?? 0) - Number(invoice.paid_amount ?? 0)),
          days: invoice.due_date
            ? Math.max(0, Math.ceil((Date.now() - new Date(invoice.due_date).getTime()) / 86400000))
            : 0,
          channel: "WhatsApp + Email",
        })),
      refunds: refunds.map((refund) => ({
        resident: refund.users?.name ?? "Former resident",
        deposit: Number(refund.deposit_amount ?? 0),
        deductions: Number(refund.deductions_amount ?? 0),
        payable: Number(refund.payable_amount ?? 0),
        status: refund.status,
      })),
    };

    return res.status(200).json({ success: true, source: "live", accounts });
  } catch (error) {
    console.error("[Accounts Summary] Exception:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
});

module.exports = router;
