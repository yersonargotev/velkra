import {
  listPayables,
  listPurchases,
  listSupplierAdvances,
  listSupplierPayments,
  listSuppliers,
} from "@velkra/core/purchasing";

import { listed, noInput, read } from "./command";

export const PURCHASING = [
  read({
    domain: "purchasing",
    does: "list_suppliers",
    title: "Suppliers",
    description: "Every Supplier, by name, with its details and their history.",
    input: noInput,
    run: async ({ ports }) => listed("suppliers", await listSuppliers(ports)),
  }),
  read({
    domain: "purchasing",
    does: "list_purchases",
    title: "Purchases",
    description:
      "Every Purchase with its lines and unit costs, whether its costs are pending, and its Supplier Returns and void.",
    input: noInput,
    run: async ({ ports }) => listed("purchases", await listPurchases(ports)),
  }),
  read({
    domain: "purchasing",
    does: "list_payables",
    title: "Payables",
    description:
      "Every Payable, paid or not, with its due date, balance, and the payments and Supplier Returns that brought it down.",
    input: noInput,
    run: async ({ ports }) => listed("payables", await listPayables(ports)),
  }),
  read({
    domain: "purchasing",
    does: "list_supplier_payments",
    title: "Supplier Payments",
    description:
      "Every Supplier Payment, oldest first, toward a Payable or as a Supplier Advance, from the Register or outside it.",
    input: noInput,
    run: async ({ ports }) =>
      listed("supplierPayments", await listSupplierPayments(ports)),
  }),
  read({
    domain: "purchasing",
    does: "list_supplier_advances",
    title: "Supplier Advances",
    description:
      "Each Supplier holding a Supplier Advance not yet applied, and how much.",
    input: noInput,
    run: async ({ ports }) =>
      listed("supplierAdvances", await listSupplierAdvances(ports)),
  }),
];
