import { describe, it, expect } from "vitest";
import { buildFinancialContext } from "../context-builder";
import type { Transaction, FinancialSnapshot } from "@/types";

function createTransaction(
  overrides: Partial<Transaction> & { id: string; date: string; name: string; amount: number; category: string }
): Transaction {
  return {
    pending: false,
    accountId: "checking-1",
    transactionCode: null,
    paymentChannel: null,
    ...overrides,
  };
}

function createTestSnapshot(overrides?: Partial<FinancialSnapshot>): FinancialSnapshot {
  return {
    totalSpending: 5000,
    averageDailySpend: 166.67,
    weeklyVelocity: 1166.69,
    categoryBreakdown: [
      { category: "Rent And Utilities", amount: 1500, percentage: 30, transactionCount: 1 },
      { category: "Food And Drink", amount: 800, percentage: 16, transactionCount: 10 },
    ],
    topMerchants: [
      { name: "Landlord Inc", totalSpent: 1500, transactionCount: 1 },
      { name: "Starbucks", totalSpent: 200, transactionCount: 15 },
    ],
    recurringCharges: [
      { merchant: "Netflix", amount: 15.99, frequency: "monthly", annualImpact: 191.88 },
    ],
    discretionaryRatio: 45.5,
    subscriptionLoad: 75,
    dateRange: { start: "2025-01-01", end: "2025-01-31", days: 30 },
    ...overrides,
  };
}

describe("buildFinancialContext", () => {
  it("returns 'no data' message when snapshot is null", () => {
    const result = buildFinancialContext([], null);
    expect(result).toBe("No transaction data available yet.");
  });

  it("returns 'no data' message when transactions array is empty", () => {
    const snapshot = createTestSnapshot();
    const result = buildFinancialContext([], snapshot);
    expect(result).toBe("No transaction data available yet.");
  });

  it("includes financial summary section", () => {
    const transactions = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Test", amount: 50, category: "FOOD_AND_DRINK" }),
    ];
    const snapshot = createTestSnapshot();

    const result = buildFinancialContext(transactions, snapshot);

    expect(result).toContain("=== FINANCIAL SUMMARY ===");
    expect(result).toContain("Total Spending: $5000.00");
    expect(result).toContain("Daily Average: $166.67");
    expect(result).toContain("Weekly Velocity: $1166.69");
    expect(result).toContain("Discretionary Ratio: 45.5%");
    expect(result).toContain("Period: 2025-01-01 to 2025-01-31 (30 days)");
  });

  it("includes category breakdown section", () => {
    const transactions = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Test", amount: 50, category: "FOOD_AND_DRINK" }),
    ];
    const snapshot = createTestSnapshot();

    const result = buildFinancialContext(transactions, snapshot);

    expect(result).toContain("=== SPENDING BY CATEGORY ===");
    expect(result).toContain("Rent And Utilities: $1500.00 (30.0%, 1 txns)");
    expect(result).toContain("Food And Drink: $800.00 (16.0%, 10 txns)");
  });

  it("includes top merchants section", () => {
    const transactions = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Test", amount: 50, category: "FOOD_AND_DRINK" }),
    ];
    const snapshot = createTestSnapshot();

    const result = buildFinancialContext(transactions, snapshot);

    expect(result).toContain("=== TOP MERCHANTS ===");
    expect(result).toContain("Landlord Inc: $1500.00 (1 txns)");
    expect(result).toContain("Starbucks: $200.00 (15 txns)");
  });

  it("includes recurring charges section when charges exist", () => {
    const transactions = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Test", amount: 50, category: "FOOD_AND_DRINK" }),
    ];
    const snapshot = createTestSnapshot();

    const result = buildFinancialContext(transactions, snapshot);

    expect(result).toContain("=== DETECTED RECURRING CHARGES ===");
    expect(result).toContain("Netflix: $15.99/monthly (~$192/year)");
  });

  it("omits recurring charges section when no charges", () => {
    const transactions = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Test", amount: 50, category: "FOOD_AND_DRINK" }),
    ];
    const snapshot = createTestSnapshot({ recurringCharges: [] });

    const result = buildFinancialContext(transactions, snapshot);

    expect(result).not.toContain("=== DETECTED RECURRING CHARGES ===");
  });

  it("includes recent transactions section", () => {
    const transactions = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Coffee Shop", amount: 5.50, category: "FOOD_AND_DRINK" }),
      createTransaction({ id: "2", date: "2025-01-14", name: "Payroll", amount: -5000, category: "INCOME" }),
    ];
    const snapshot = createTestSnapshot();

    const result = buildFinancialContext(transactions, snapshot);

    expect(result).toContain("=== RECENT TRANSACTIONS ===");
    expect(result).toContain("2025-01-15: Coffee Shop -$5.50 (Food And Drink)");
    expect(result).toContain("2025-01-14: Payroll +$5000.00 (Income)");
  });

  it("limits recent transactions to 50", () => {
    const transactions = Array.from({ length: 60 }, (_, i) =>
      createTransaction({
        id: `${i}`,
        date: "2025-01-15",
        name: `Txn ${i}`,
        amount: 10,
        category: "FOOD_AND_DRINK",
      })
    );
    const snapshot = createTestSnapshot();

    const result = buildFinancialContext(transactions, snapshot);

    // Count transaction lines (format: "date: name...")
    const txnLines = result.split("\n").filter((line) => line.match(/^\d{4}-\d{2}-\d{2}:/));
    expect(txnLines).toHaveLength(50);
  });

  it("limits category breakdown to top 8", () => {
    const categories = Array.from({ length: 12 }, (_, i) => ({
      category: `Category ${i}`,
      amount: (12 - i) * 100,
      percentage: ((12 - i) * 100) / 7800 * 100,
      transactionCount: i + 1,
    }));

    const transactions = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Test", amount: 50, category: "FOOD_AND_DRINK" }),
    ];
    const snapshot = createTestSnapshot({ categoryBreakdown: categories });

    const result = buildFinancialContext(transactions, snapshot);

    // Should have exactly 8 category lines
    const categorySection = result.split("=== SPENDING BY CATEGORY ===")[1]?.split("===")[0] || "";
    const categoryLines = categorySection.trim().split("\n").filter((l) => l.includes("$"));
    expect(categoryLines).toHaveLength(8);
  });

  it("limits top merchants to top 8", () => {
    const merchants = Array.from({ length: 12 }, (_, i) => ({
      name: `Merchant ${i}`,
      totalSpent: (12 - i) * 50,
      transactionCount: i + 1,
    }));

    const transactions = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Test", amount: 50, category: "FOOD_AND_DRINK" }),
    ];
    const snapshot = createTestSnapshot({ topMerchants: merchants });

    const result = buildFinancialContext(transactions, snapshot);

    const merchantSection = result.split("=== TOP MERCHANTS ===")[1]?.split("===")[0] || "";
    const merchantLines = merchantSection.trim().split("\n").filter((l) => l.includes("$"));
    expect(merchantLines).toHaveLength(8);
  });

  it("limits recurring charges to top 6", () => {
    const charges = Array.from({ length: 10 }, (_, i) => ({
      merchant: `Service ${i}`,
      amount: (10 - i) * 10,
      frequency: "monthly",
      annualImpact: (10 - i) * 120,
    }));

    const transactions = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Test", amount: 50, category: "FOOD_AND_DRINK" }),
    ];
    const snapshot = createTestSnapshot({ recurringCharges: charges });

    const result = buildFinancialContext(transactions, snapshot);

    const recurringSection = result.split("=== DETECTED RECURRING CHARGES ===")[1]?.split("===")[0] || "";
    const recurringLines = recurringSection.trim().split("\n").filter((l) => l.includes("$"));
    expect(recurringLines).toHaveLength(6);
  });

  it("formats expense amounts with minus sign and income with plus sign", () => {
    const transactions = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Expense", amount: 100, category: "FOOD_AND_DRINK" }),
      createTransaction({ id: "2", date: "2025-01-15", name: "Income", amount: -200, category: "INCOME" }),
    ];
    const snapshot = createTestSnapshot();

    const result = buildFinancialContext(transactions, snapshot);

    expect(result).toContain("Expense -$100.00");
    expect(result).toContain("Income +$200.00");
  });
});
