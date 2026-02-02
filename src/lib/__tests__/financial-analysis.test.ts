import { describe, it, expect } from "vitest";
import { analyzeTransactions } from "../financial-analysis";
import type { Transaction } from "@/types";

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

describe("analyzeTransactions", () => {
  it("returns empty snapshot for no transactions", () => {
    const result = analyzeTransactions([]);

    expect(result.totalSpending).toBe(0);
    expect(result.averageDailySpend).toBe(0);
    expect(result.weeklyVelocity).toBe(0);
    expect(result.categoryBreakdown).toHaveLength(0);
    expect(result.topMerchants).toHaveLength(0);
    expect(result.recurringCharges).toHaveLength(0);
    expect(result.discretionaryRatio).toBe(0);
    expect(result.subscriptionLoad).toBe(0);
    expect(result.dateRange.days).toBe(0);
  });

  it("calculates total spending from positive amounts only", () => {
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Rent", amount: 1500, category: "RENT_AND_UTILITIES" }),
      createTransaction({ id: "2", date: "2025-01-16", name: "Coffee", amount: 5, category: "FOOD_AND_DRINK" }),
      createTransaction({ id: "3", date: "2025-01-15", name: "Payroll", amount: -5000, category: "INCOME" }), // Income excluded
    ];

    const result = analyzeTransactions(transactions);

    expect(result.totalSpending).toBe(1505); // 1500 + 5, income excluded
  });

  it("excludes pending transactions from spending", () => {
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Coffee", amount: 5, category: "FOOD_AND_DRINK" }),
      createTransaction({ id: "2", date: "2025-01-15", name: "Pending", amount: 100, category: "OTHER", pending: true }),
    ];

    const result = analyzeTransactions(transactions);

    expect(result.totalSpending).toBe(5); // Pending excluded
  });

  it("calculates daily average and weekly velocity", () => {
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-01", name: "Expense 1", amount: 100, category: "FOOD_AND_DRINK" }),
      createTransaction({ id: "2", date: "2025-01-08", name: "Expense 2", amount: 100, category: "FOOD_AND_DRINK" }),
    ];

    const result = analyzeTransactions(transactions);

    // 7 days between Jan 1 and Jan 8, total spending = 200
    expect(result.totalSpending).toBe(200);
    expect(result.dateRange.days).toBe(7);
    expect(result.averageDailySpend).toBeCloseTo(200 / 7, 2);
    expect(result.weeklyVelocity).toBeCloseTo((200 / 7) * 7, 2); // = 200
  });

  it("breaks down spending by category with percentages", () => {
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Rent", amount: 1500, category: "RENT_AND_UTILITIES" }),
      createTransaction({ id: "2", date: "2025-01-16", name: "Groceries", amount: 300, category: "GROCERIES" }),
      createTransaction({ id: "3", date: "2025-01-17", name: "Restaurant", amount: 200, category: "FOOD_AND_DRINK" }),
    ];

    const result = analyzeTransactions(transactions);

    expect(result.categoryBreakdown).toHaveLength(3);
    // Sorted by amount descending
    expect(result.categoryBreakdown[0].category).toBe("Rent And Utilities");
    expect(result.categoryBreakdown[0].amount).toBe(1500);
    expect(result.categoryBreakdown[0].percentage).toBeCloseTo(75, 0); // 1500/2000 = 75%
    expect(result.categoryBreakdown[0].transactionCount).toBe(1);

    expect(result.categoryBreakdown[1].category).toBe("Groceries");
    expect(result.categoryBreakdown[1].amount).toBe(300);

    expect(result.categoryBreakdown[2].category).toBe("Food And Drink");
    expect(result.categoryBreakdown[2].amount).toBe(200);
  });

  it("aggregates top merchants by spend", () => {
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Starbucks", amount: 5, category: "FOOD_AND_DRINK" }),
      createTransaction({ id: "2", date: "2025-01-16", name: "Starbucks", amount: 6, category: "FOOD_AND_DRINK" }),
      createTransaction({ id: "3", date: "2025-01-17", name: "Whole Foods", amount: 100, category: "GROCERIES" }),
    ];

    const result = analyzeTransactions(transactions);

    expect(result.topMerchants).toHaveLength(2);
    // Sorted by totalSpent descending
    expect(result.topMerchants[0].name).toBe("Whole Foods");
    expect(result.topMerchants[0].totalSpent).toBe(100);
    expect(result.topMerchants[0].transactionCount).toBe(1);

    expect(result.topMerchants[1].name).toBe("Starbucks");
    expect(result.topMerchants[1].totalSpent).toBe(11);
    expect(result.topMerchants[1].transactionCount).toBe(2);
  });

  it("limits top merchants to 10", () => {
    const transactions: Transaction[] = Array.from({ length: 15 }, (_, i) =>
      createTransaction({
        id: `${i}`,
        date: "2025-01-15",
        name: `Merchant ${i}`,
        amount: (15 - i) * 10,
        category: "FOOD_AND_DRINK",
      })
    );

    const result = analyzeTransactions(transactions);

    expect(result.topMerchants).toHaveLength(10);
  });

  it("detects monthly recurring charges", () => {
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Netflix", amount: 15, category: "ENTERTAINMENT" }),
      createTransaction({ id: "2", date: "2025-02-15", name: "Netflix", amount: 15, category: "ENTERTAINMENT" }),
      createTransaction({ id: "3", date: "2025-03-15", name: "Netflix", amount: 15, category: "ENTERTAINMENT" }),
    ];

    const result = analyzeTransactions(transactions);

    expect(result.recurringCharges.length).toBeGreaterThanOrEqual(1);
    const netflix = result.recurringCharges.find((r) => r.merchant === "Netflix");
    expect(netflix).toBeDefined();
    expect(netflix!.frequency).toBe("monthly");
    expect(netflix!.amount).toBeCloseTo(15, 0);
    expect(netflix!.annualImpact).toBeCloseTo(180, 0); // 15 * 12
  });

  it("detects weekly recurring charges", () => {
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-01", name: "Gym Class", amount: 20, category: "RECREATION" }),
      createTransaction({ id: "2", date: "2025-01-08", name: "Gym Class", amount: 20, category: "RECREATION" }),
      createTransaction({ id: "3", date: "2025-01-15", name: "Gym Class", amount: 20, category: "RECREATION" }),
    ];

    const result = analyzeTransactions(transactions);

    const gym = result.recurringCharges.find((r) => r.merchant === "Gym Class");
    expect(gym).toBeDefined();
    expect(gym!.frequency).toBe("weekly");
    expect(gym!.annualImpact).toBeCloseTo(1040, 0); // 20 * 52
  });

  it("does not flag non-recurring transactions", () => {
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-15", name: "One Time Store", amount: 50, category: "GENERAL_MERCHANDISE" }),
    ];

    const result = analyzeTransactions(transactions);

    expect(result.recurringCharges).toHaveLength(0);
  });

  it("calculates discretionary ratio correctly", () => {
    const transactions: Transaction[] = [
      // Essential
      createTransaction({ id: "1", date: "2025-01-15", name: "Rent", amount: 1500, category: "RENT_AND_UTILITIES" }),
      // Discretionary
      createTransaction({ id: "2", date: "2025-01-16", name: "Dinner", amount: 500, category: "FOOD_AND_DRINK" }),
    ];

    const result = analyzeTransactions(transactions);

    // Total = 2000, Essential = 1500, Discretionary = 500
    // Discretionary ratio = (2000 - 1500) / 2000 * 100 = 25%
    expect(result.discretionaryRatio).toBeCloseTo(25, 0);
  });

  it("calculates subscription load from subscription categories", () => {
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Netflix", amount: 15, category: "ENTERTAINMENT" }),
      createTransaction({ id: "2", date: "2025-01-15", name: "Spotify", amount: 10, category: "ENTERTAINMENT" }),
      createTransaction({ id: "3", date: "2025-01-15", name: "AWS", amount: 50, category: "GENERAL_SERVICES" }),
      createTransaction({ id: "4", date: "2025-01-15", name: "Rent", amount: 1500, category: "RENT_AND_UTILITIES" }),
    ];

    const result = analyzeTransactions(transactions);

    // ENTERTAINMENT + GENERAL_SERVICES = 15 + 10 + 50 = 75
    expect(result.subscriptionLoad).toBe(75);
  });

  it("formats category names correctly", () => {
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Test", amount: 10, category: "FOOD_AND_DRINK" }),
    ];

    const result = analyzeTransactions(transactions);

    expect(result.categoryBreakdown[0].category).toBe("Food And Drink");
  });

  it("capitalizes merchant names correctly", () => {
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-15", name: "whole foods market", amount: 100, category: "GROCERIES" }),
    ];

    const result = analyzeTransactions(transactions);

    expect(result.topMerchants[0].name).toBe("Whole Foods Market");
  });

  it("sets correct date range", () => {
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-05", name: "Early", amount: 10, category: "FOOD_AND_DRINK" }),
      createTransaction({ id: "2", date: "2025-03-20", name: "Late", amount: 20, category: "FOOD_AND_DRINK" }),
    ];

    const result = analyzeTransactions(transactions);

    expect(result.dateRange.start).toBe("2025-01-05");
    expect(result.dateRange.end).toBe("2025-03-20");
    expect(result.dateRange.days).toBe(74); // Jan 5 to Mar 20
  });

  it("handles same-day transactions for date range", () => {
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-15", name: "A", amount: 10, category: "FOOD_AND_DRINK" }),
      createTransaction({ id: "2", date: "2025-01-15", name: "B", amount: 20, category: "FOOD_AND_DRINK" }),
    ];

    const result = analyzeTransactions(transactions);

    expect(result.dateRange.days).toBe(1); // Math.max(1, 0) = 1
    expect(result.totalSpending).toBe(30);
    expect(result.averageDailySpend).toBe(30); // 30 / 1 day
  });
});
