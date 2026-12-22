import "server-only";
import { cache } from "react";
import { adminDb } from "./firebase-admin.ts";

/** ฟิลด์ที่ดึงจาก shop-orders — ตัด `slip` ทิ้งเพราะเป็น base64 รูปสลิปหลัก MB ต่อใบ */
export const ORDER_FIELDS = [
  "status",
  "slipStatus",
  "customer",
  "items",
  "total",
  "source",
  "createdAt",
  "confirmedAt",
  "manualPaidAt",
  "product",
  "qty"
] as const;

// The customer order card includes outstanding orders of any age. Reuse its
// snapshots for sales and delivery only within the same server render.
export const shopOrders = cache(() =>
  adminDb().collection("shop-orders").select(...ORDER_FIELDS, "shippedAt", "subtotal").get()
);
export const deliveryTasks = cache(() => adminDb().collection("delivery_tasks").get());
