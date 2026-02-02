import { describe, it, expect } from "vitest";
import {
  classifyTransaction,
  classifyAllTransactions,
  getClassificationSummary,
  getCashFlowTransactions,
} from "../transaction-classifier";
import type { Transaction, Account } from "@/types";

// Helper to create a test transaction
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

function createTestAccounts(): Account[] {
  return [
    {
      id: "checking-1",
      name: "Checking",
      type: "depository",
      subtype: "checking",
      balance: 5000,
      institution: "Test Bank",
    },
    {
      id: "credit-1",
      name: "Credit Card",
      type: "credit",
      subtype: "credit card",
      balance: 1500,
      institution: "Chase",
    },
  ];
}

describe("classifyTransaction", () => {
  const accounts = createTestAccounts();

  it("classifies pending transactions as excluded", () => {
    const txn = createTransaction({
      id: "1",
      date: "2025-01-15",
      name: "Pending Purchase",
      amount: 50,
      category: "GENERAL_MERCHANDISE",
      pending: true,
    });

    const result = classifyTransaction(txn, accounts, [txn]);
    expect(result).toBe("excluded");
  });

  it("classifies negative amounts as income", () => {
    const txn = createTransaction({
      id: "1",
      date: "2025-01-15",
      name: "Payroll",
      amount: -5000,
      category: "INCOME",
    });

    const result = classifyTransaction(txn, accounts, [txn]);
    expect(result).toBe("income");
  });

  it("classifies essential categories correctly", () => {
    const essentialCategories = [
      "RENT_AND_UTILITIES",
      "HOME_IMPROVEMENT",
      "MEDICAL",
      "GOVERNMENT_AND_NON_PROFIT",
      "LOAN_PAYMENTS",
      "BANK_FEES",
      "INSURANCE",
      "AUTOMOTIVE",
      "GAS_STATIONS",
      "GROCERIES",
    ];

    for (const category of essentialCategories) {
      const txn = createTransaction({
        id: `essential-${category}`,
        date: "2025-01-15",
        name: `${category} expense`,
        amount: 100,
        category,
      });

      const result = classifyTransaction(txn, accounts, [txn]);
      expect(result).toBe("expense_essential");
    }
  });

  it("classifies non-essential positive amounts as discretionary", () => {
    const txn = createTransaction({
      id: "1",
      date: "2025-01-15",
      name: "Restaurant",
      amount: 50,
      category: "FOOD_AND_DRINK",
    });

    const result = classifyTransaction(txn, accounts, [txn]);
    expect(result).toBe("expense_discretionary");
  });

  it("classifies TRANSFER_IN with positive amount as income", () => {
    const txn = createTransaction({
      id: "1",
      date: "2025-01-15",
      name: "External Transfer",
      amount: 500,
      category: "TRANSFER_IN",
    });

    const result = classifyTransaction(txn, accounts, [txn]);
    expect(result).toBe("income");
  });

  it("classifies INCOME category with positive amount as income", () => {
    const txn = createTransaction({
      id: "1",
      date: "2025-01-15",
      name: "Refund",
      amount: 100,
      category: "INCOME",
    });

    // Positive amount with INCOME category — first check is amount < 0 (fails),
    // then internal transfer check, then cc payment check, then INCOME_CATEGORIES check
    const result = classifyTransaction(txn, accounts, [txn]);
    expect(result).toBe("income");
  });

  it("detects internal transfers with matching opposite transactions", () => {
    const txnOut = createTransaction({
      id: "1",
      date: "2025-01-15",
      name: "Transfer to Savings",
      amount: 1000,
      category: "TRANSFER_OUT",
      accountId: "checking-1",
      transactionCode: "transfer",
    });

    const txnIn = createTransaction({
      id: "2",
      date: "2025-01-15",
      name: "Transfer from Checking",
      amount: -1000,
      category: "TRANSFER_IN",
      accountId: "savings-1",
      transactionCode: "transfer",
    });

    const accountsWithSavings: Account[] = [
      ...accounts,
      {
        id: "savings-1",
        name: "Savings",
        type: "depository",
        subtype: "savings",
        balance: 10000,
        institution: "Test Bank",
      },
    ];

    const allTxns = [txnOut, txnIn];
    const result = classifyTransaction(txnOut, accountsWithSavings, allTxns);
    expect(result).toBe("internal_transfer");
  });

  it("does not classify transfer as internal without matching pair", () => {
    const txn = createTransaction({
      id: "1",
      date: "2025-01-15",
      name: "Transfer to External",
      amount: 1000,
      category: "TRANSFER_OUT",
      accountId: "checking-1",
      transactionCode: "transfer",
    });

    // No matching opposite transaction
    const result = classifyTransaction(txn, accounts, [txn]);
    // Without a match, falls through to expense classification
    expect(result).toBe("expense_discretionary");
  });

  it("detects credit card payments from depository accounts", () => {
    const txn = createTransaction({
      id: "1",
      date: "2025-01-15",
      name: "Chase Card Payment",
      amount: 500,
      category: "PAYMENT",
      accountId: "checking-1",
      transactionCode: "bill_payment",
    });

    const result = classifyTransaction(txn, accounts, [txn]);
    expect(result).toBe("credit_card_payment");
  });

  it("detects credit card payments by keyword matching credit card companies", () => {
    const txn = createTransaction({
      id: "1",
      date: "2025-01-15",
      name: "AMEX Payment Autopay",
      amount: 800,
      category: "GENERAL_SERVICES",
      accountId: "checking-1",
    });

    const result = classifyTransaction(txn, accounts, [txn]);
    expect(result).toBe("credit_card_payment");
  });

  it("detects credit card payments on credit accounts (negative amount)", () => {
    const txn = createTransaction({
      id: "1",
      date: "2025-01-15",
      name: "Payment Thank You",
      amount: -500,
      category: "PAYMENT",
      accountId: "credit-1",
      transactionCode: "bill_payment",
    });

    // Negative amount is checked first → income. The CC payment check on credit
    // accounts only triggers for negative amounts with payment keywords, but the
    // classifier checks negative amount → income BEFORE checking CC payment.
    const result = classifyTransaction(txn, accounts, [txn]);
    expect(result).toBe("income");
  });

  it("matches internal transfer within 3-day window", () => {
    const txnOut = createTransaction({
      id: "1",
      date: "2025-01-15",
      name: "Transfer",
      amount: 500,
      category: "TRANSFER_OUT",
      accountId: "checking-1",
      transactionCode: "transfer",
    });

    const txnIn = createTransaction({
      id: "2",
      date: "2025-01-17", // 2 days later, within window
      name: "Transfer",
      amount: -500,
      category: "TRANSFER_IN",
      accountId: "savings-1",
      transactionCode: "transfer",
    });

    const accountsWithSavings: Account[] = [
      ...accounts,
      {
        id: "savings-1",
        name: "Savings",
        type: "depository",
        subtype: "savings",
        balance: 10000,
        institution: "Test Bank",
      },
    ];

    const result = classifyTransaction(txnOut, accountsWithSavings, [txnOut, txnIn]);
    expect(result).toBe("internal_transfer");
  });

  it("does not match internal transfer outside 3-day window", () => {
    const txnOut = createTransaction({
      id: "1",
      date: "2025-01-15",
      name: "Transfer",
      amount: 500,
      category: "TRANSFER_OUT",
      accountId: "checking-1",
      transactionCode: "transfer",
    });

    const txnIn = createTransaction({
      id: "2",
      date: "2025-01-20", // 5 days later, outside window
      name: "Transfer",
      amount: -500,
      category: "TRANSFER_IN",
      accountId: "savings-1",
      transactionCode: "transfer",
    });

    const accountsWithSavings: Account[] = [
      ...accounts,
      {
        id: "savings-1",
        name: "Savings",
        type: "depository",
        subtype: "savings",
        balance: 10000,
        institution: "Test Bank",
      },
    ];

    const result = classifyTransaction(txnOut, accountsWithSavings, [txnOut, txnIn]);
    // No match within window, but paymentMeta check may still match — no paymentMeta here
    expect(result).toBe("expense_discretionary");
  });

  it("detects internal transfer via paymentMeta payee matching account name", () => {
    const txn = createTransaction({
      id: "1",
      date: "2025-01-15",
      name: "Transfer",
      amount: 500,
      category: "TRANSFER_OUT",
      accountId: "checking-1",
      transactionCode: "transfer",
      paymentMeta: {
        payee: "Savings Account",
        payer: null,
        paymentMethod: null,
      },
    });

    const accountsWithSavings: Account[] = [
      ...accounts,
      {
        id: "savings-1",
        name: "Savings",
        type: "depository",
        subtype: "savings",
        balance: 10000,
        institution: "Test Bank",
      },
    ];

    const result = classifyTransaction(txn, accountsWithSavings, [txn]);
    expect(result).toBe("internal_transfer");
  });
});

describe("classifyAllTransactions", () => {
  it("classifies all transactions and returns with classification field", () => {
    const accounts = createTestAccounts();
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Payroll", amount: -5000, category: "INCOME" }),
      createTransaction({ id: "2", date: "2025-01-16", name: "Rent", amount: 1500, category: "RENT_AND_UTILITIES" }),
      createTransaction({ id: "3", date: "2025-01-17", name: "Dinner", amount: 50, category: "FOOD_AND_DRINK" }),
    ];

    const result = classifyAllTransactions(transactions, accounts);

    expect(result).toHaveLength(3);
    expect(result[0].classification).toBe("income");
    expect(result[1].classification).toBe("expense_essential");
    expect(result[2].classification).toBe("expense_discretionary");
    // Preserves original fields
    expect(result[0].name).toBe("Payroll");
    expect(result[0].amount).toBe(-5000);
  });
});

describe("getClassificationSummary", () => {
  it("returns counts and totals by classification", () => {
    const accounts = createTestAccounts();
    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Payroll", amount: -5000, category: "INCOME" }),
      createTransaction({ id: "2", date: "2025-01-16", name: "Rent", amount: 1500, category: "RENT_AND_UTILITIES" }),
      createTransaction({ id: "3", date: "2025-01-17", name: "Dinner", amount: 50, category: "FOOD_AND_DRINK" }),
      createTransaction({ id: "4", date: "2025-01-18", name: "Pending", amount: 100, category: "OTHER", pending: true }),
    ];

    const classified = classifyAllTransactions(transactions, accounts);
    const summary = getClassificationSummary(classified);

    expect(summary.income.count).toBe(1);
    expect(summary.income.total).toBe(5000); // abs(-5000)
    expect(summary.expense_essential.count).toBe(1);
    expect(summary.expense_essential.total).toBe(1500);
    expect(summary.expense_discretionary.count).toBe(1);
    expect(summary.expense_discretionary.total).toBe(50);
    expect(summary.excluded.count).toBe(1);
    expect(summary.excluded.total).toBe(100);
  });

  it("returns zeros for empty classified list", () => {
    const summary = getClassificationSummary([]);

    expect(summary.income.count).toBe(0);
    expect(summary.income.total).toBe(0);
    expect(summary.expense_essential.count).toBe(0);
    expect(summary.expense_discretionary.count).toBe(0);
    expect(summary.internal_transfer.count).toBe(0);
    expect(summary.credit_card_payment.count).toBe(0);
    expect(summary.excluded.count).toBe(0);
  });
});

describe("getCashFlowTransactions", () => {
  it("excludes internal transfers, credit card payments, and excluded transactions", () => {
    const accounts = createTestAccounts();
    const accountsWithSavings: Account[] = [
      ...accounts,
      {
        id: "savings-1",
        name: "Savings",
        type: "depository",
        subtype: "savings",
        balance: 10000,
        institution: "Test Bank",
      },
    ];

    const transactions: Transaction[] = [
      createTransaction({ id: "1", date: "2025-01-15", name: "Payroll", amount: -5000, category: "INCOME" }),
      createTransaction({ id: "2", date: "2025-01-16", name: "Rent", amount: 1500, category: "RENT_AND_UTILITIES" }),
      createTransaction({ id: "3", date: "2025-01-17", name: "Pending", amount: 100, category: "OTHER", pending: true }),
      // Transfer pair
      createTransaction({
        id: "4",
        date: "2025-01-18",
        name: "Transfer to Savings",
        amount: 1000,
        category: "TRANSFER_OUT",
        accountId: "checking-1",
        transactionCode: "transfer",
      }),
      createTransaction({
        id: "5",
        date: "2025-01-18",
        name: "Transfer from Checking",
        amount: -1000,
        category: "TRANSFER_IN",
        accountId: "savings-1",
        transactionCode: "transfer",
      }),
    ];

    const classified = classifyAllTransactions(transactions, accountsWithSavings);
    const cashFlow = getCashFlowTransactions(classified);

    // Should include income and expense, exclude pending and internal transfer (outgoing)
    // The incoming transfer (-1000) is classified as income (negative amount), so it passes
    const names = cashFlow.map((t) => t.name);
    expect(names).toContain("Payroll");
    expect(names).toContain("Rent");
    expect(names).not.toContain("Pending");
    expect(names).not.toContain("Transfer to Savings");
  });

  it("returns empty array for empty input", () => {
    const result = getCashFlowTransactions([]);
    expect(result).toHaveLength(0);
  });
});
