import { randomUUID } from "crypto";
import express, { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { getBeverageStockMaterialName } from "../lib/beverageStock";
import {
  buildUnlimitedPackageLines,
  keepPositiveQuantityLines,
  unlimitedPaxCountSchema,
  unlimitedRoundGuestCountSchema
} from "../lib/unlimitedCheckout";
import { normalizeTableStatus } from "../services/tableStatus.service";
import {
  assertCanArchiveTable,
  assertCanChangeTableAvailability,
  assertCanEditTableSeats,
  assertCanLinkUnavailableTable,
  assertCanUncombineTable,
  getNextTableNumber,
  isOpenUnpaidDiningOrder,
  OPEN_DINING_ORDER_STATUSES,
  type ManagedTableState
} from "../services/tableManagement.service";
import { roleGuard, ROLES } from "../middleware/roleGuard";
import { isDineInReservationLateAlert } from "../config/reservationSettings";
import { SENIOR_PWD_DISCOUNT_RATE } from "../config/seniorPwdSettings";
import {
  getProductCartCompatibility,
  type DiningCartType
} from "../services/productCartCompatibility.service";
import { calculateSeniorPwdDiscount } from "../services/seniorPwdDiscount.service";
import {
  convertInventoryQuantity,
  consumeMaterialStock,
  getActiveCateringReservationQuantity,
  lockMaterialForUpdate,
  recordReservationMovement,
  InventoryError,
  validateInventoryQuantity
} from "../services/inventory.service";

const router = express.Router();
const COMMITTED_ORDER_STATUS_CHECK =
  "CHECK ((status = ANY (ARRAY['reserved'::text, 'prepared'::text, 'ready'::text, 'released'::text, 'cancelled'::text, 'committed'::text])))";
const COMMITTED_ORDER_STATUS_CACHE_MS = 5000;
const money = (amount: number) => Number(amount.toFixed(2));
const checkoutHeadcountFields = {
  guestCount: z.coerce.number().int().min(1).max(1000),
  seniorPwdCount: z.coerce.number().int().min(0).max(1000)
};
function refineCheckoutHeadcount(
  value: { guestCount: number; seniorPwdCount: number },
  context: z.RefinementCtx
) {
  if (value.seniorPwdCount > value.guestCount) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["seniorPwdCount"],
      message: "Senior/PWD count cannot exceed total guests."
    });
  }
}
const checkoutHeadcountSchema = z.object(checkoutHeadcountFields).superRefine(refineCheckoutHeadcount);
const billPrintedBodySchema = z.object({
  ...checkoutHeadcountFields,
  billTotal: z.coerce.number().finite().nonnegative()
}).superRefine(refineCheckoutHeadcount);
const checkoutBodySchema = z.object({
  ...checkoutHeadcountFields,
  paymentMethod: z.enum(["cash", "gcash", "bank_transfer"]),
  cashReceived: z.coerce.number().nonnegative().optional()
}).superRefine(refineCheckoutHeadcount);
const diningOrderItemSchema = z.object({
  productId: z.string().min(1),
  orderType: z.enum(["ala_carte", "unlimited"]).optional(),
  quantity: z.coerce.number().int().min(1).max(100),
  expectedUnitPrice: z.coerce.number().finite().min(0).refine(
    (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8,
    "Expected unit price must be in cents."
  )
}).strict();
const diningOrderCommitSchema = z.object({
  idempotencyKey: z.string().min(16).max(128),
  orderType: z.enum(["ala_carte", "unlimited"]),
  unlimitedSessionId: z.string().min(1).optional(),
  unlimitedRoundId: z.string().min(1).optional(),
  items: z.array(diningOrderItemSchema).min(1).max(100)
}).superRefine((value, context) => {
  if (value.orderType === "unlimited" && !value.unlimitedSessionId) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["unlimitedSessionId"],
      message: "Choose an active Unlimited package."
    });
  }
  if (value.orderType === "ala_carte" && value.unlimitedSessionId) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["unlimitedSessionId"],
      message: "A la carte tickets cannot use an Unlimited package."
    });
  }
  if (value.orderType === "ala_carte" && value.unlimitedRoundId) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["unlimitedRoundId"],
      message: "A la carte tickets cannot use an Unlimited round."
    });
  }
  if (value.items.some((item) => item.orderType === "unlimited") && value.orderType !== "unlimited") {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["orderType"],
      message: "Unlimited items require an Unlimited order."
    });
  }
});
const atomicDiningConfirmationSchema = z.object({
  selection: z.discriminatedUnion("type", [
    z.object({ type: z.literal("session"), sessionId: z.string().min(1) }),
    z.object({ type: z.literal("table"), tableId: z.string().min(1) }),
    z.object({
      type: z.literal("reservation"),
      reservationId: z.string().min(1),
      tableIds: z.array(z.string().min(1)).min(1).max(20).optional()
    })
  ]),
  idempotencyKey: z.string().min(16).max(128),
  orderType: z.enum(["ala_carte", "unlimited"]),
  unlimitedSessionId: z.string().min(1).optional(),
  unlimitedRoundId: z.string().min(1).optional(),
  paxCount: unlimitedPaxCountSchema.optional(),
  items: z.array(diningOrderItemSchema).min(1).max(100)
}).superRefine((value, context) => {
  if (value.orderType === "unlimited" && !value.paxCount) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["paxCount"],
      message: "Choose the number of Unlimited guests."
    });
  }
  if (value.orderType === "ala_carte" && (
    value.unlimitedSessionId || value.unlimitedRoundId || value.paxCount !== undefined
  )) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["paxCount"],
      message: "A la carte orders cannot start an Unlimited package."
    });
  }
  if (value.items.some((item) => item.orderType === "unlimited") && value.orderType !== "unlimited") {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["orderType"],
      message: "Unlimited items require an Unlimited order."
    });
  }
});
type AuthenticatedRequest = Request & { user?: { sub: string } };
let committedOrderStatusCache: { allowed: boolean; expiresAt: number } | null = null;

function actorId(req: Request) {
  const user = (req as AuthenticatedRequest).user;
  if (!user?.sub) throw new Error("Authenticated staff identity is missing.");
  return user.sub;
}

function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void handler(req, res, next).catch(next);
  };
}

function makeReference(prefix: string) {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `${prefix}-${date}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

async function isCommittedOrderStatusAllowed() {
  if (committedOrderStatusCache && committedOrderStatusCache.expiresAt > Date.now()) {
    return committedOrderStatusCache.allowed;
  }

  const [constraint] = await prisma.$queryRaw<Array<{ allowed: boolean }>>`
    SELECT EXISTS (
      SELECT 1
      FROM pg_constraint AS c
      WHERE c.conrelid = to_regclass('public.dining_orders')
        AND c.conname = 'dining_orders_status_check'
        AND c.contype = 'c'
        AND c.convalidated
        AND pg_get_constraintdef(c.oid) = ${COMMITTED_ORDER_STATUS_CHECK}
    ) AS allowed
  `;
  const allowed = constraint?.allowed ?? false;
  committedOrderStatusCache = {
    allowed,
    expiresAt: Date.now() + COMMITTED_ORDER_STATUS_CACHE_MS
  };
  return allowed;
}

function isSameOrderRequest(
  order: {
    dining_session_id: string;
    order_type: string;
    unlimited_session_id: string | null;
    items: Array<{
      selling_product_id: string | null;
      quantity: number;
      unit_price: number;
    }>;
  },
  input: {
    orderType: string;
    unlimitedSessionId?: string;
    items: Array<{ productId: string; quantity: number; expectedUnitPrice: number }>;
  },
  sessionId: string
) {
  const requested = input.items.map((item) =>
    `${item.productId}:${item.quantity}:${money(item.expectedUnitPrice)}`
  ).sort();
  const saved = order.items.map((item) =>
    `${item.selling_product_id ?? ""}:${item.quantity}:${money(Number(item.unit_price))}`
  ).sort();
  return order.dining_session_id === sessionId
    && order.order_type === input.orderType
    && order.unlimited_session_id === (input.unlimitedSessionId ?? null)
    && requested.length === saved.length
    && requested.every((item, index) => item === saved[index]);
}

async function getDiningSession(tx: Prisma.TransactionClient, sessionId: string) {
  return tx.diningTableSession.findUnique({
    where: { id: sessionId },
    include: {
      table: { include: { linked_tables: { select: { id: true } } } },
      table_combination: { select: { members: { select: { table_id: true } } } },
      guests: { orderBy: { guest_number: "asc" } },
      orders: {
        include: {
          items: { include: { guest: true } },
          ingredient_locks: true
        },
        orderBy: { created_at: "asc" }
      },
      unlimited_sessions: {
        include: {
          leftover_items: { include: { selling_product: true } },
          extensions: { orderBy: { created_at: "asc" } },
          rounds: { orderBy: { round_number: "asc" } }
        },
        orderBy: { created_at: "asc" }
      }
    }
  });
}

function getCommittedTableNumberSnapshot(session: NonNullable<Awaited<ReturnType<typeof getDiningSession>>>) {
  return session.orders.find((order) =>
    order.status === "committed"
    && order.table_number_snapshot !== null
  )?.table_number_snapshot ?? null;
}

async function lockTablesInStableOrder(tx: Prisma.TransactionClient) {
  await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM tables ORDER BY id FOR UPDATE
  `;
}

async function getManagedTable(tx: Prisma.TransactionClient, tableId: string) {
  return tx.table.findUnique({
    where: { id: tableId },
    include: {
      dining_sessions: {
        where: { status: "active" },
        take: 1,
        include: { guests: { select: { id: true } } }
      },
      linked_tables: {
        where: { is_archived: false },
        take: 1,
        select: { id: true }
      }
    }
  });
}

async function getActiveTableCombination(tx: Prisma.TransactionClient, tableId: string) {
  const membership = await tx.tableCombinationMember.findFirst({
    where: {
      table_id: tableId,
      table_combination: { status: "active" }
    },
    include: {
      table_combination: {
        include: {
          members: {
            include: { table: { select: { id: true, capacity: true } } }
          }
        }
      }
    }
  });
  if (!membership) return null;
  return {
    id: membership.table_combination_id,
    table_ids: membership.table_combination.members.map((member) => member.table_id),
    capacity: membership.table_combination.members.reduce(
      (total, member) => total + member.table.capacity,
      0
    )
  };
}

function getManagedTableState(table: NonNullable<Awaited<ReturnType<typeof getManagedTable>>>): ManagedTableState {
  const activeSession = table.dining_sessions[0];
  return {
    id: table.id,
    status: table.status,
    is_archived: table.is_archived,
    linked_to_table_id: table.linked_to_table_id,
    has_active_session: Boolean(activeSession),
    has_linked_tables: table.linked_tables.length > 0,
    has_seated_customer: (activeSession?.guests.length ?? 0) > 0
  };
}

async function hasReservationHold(
  tx: Prisma.TransactionClient,
  tableIds: string[],
  combinationId?: string
) {
  const activeAssignment = await tx.reservationTableAssignment.findFirst({
    where: {
      status: "assigned",
      reservation: { status: { in: ["confirmed", "approved"] } },
      OR: combinationId
        ? [{ table_id: { in: tableIds } }, { table_combination_id: combinationId }]
        : [{ table_id: { in: tableIds } }]
    },
    select: { id: true }
  });
  if (activeAssignment) return true;
  return Boolean(await tx.reservation.findFirst({
    where: {
      assigned_table_id: { in: tableIds },
      status: { in: ["confirmed", "approved"] }
    },
    select: { id: true }
  }));
}

async function findInventoryNeeds(
  tx: Prisma.TransactionClient,
  items: Array<{ productId: string; quantity: number }>,
  products: Array<{
    id: string;
    name: string;
    category: string;
    recipes: Array<{
      recipe_ingredients: Array<{
        quantity_per_yield: bigint;
        unit: string;
        raw_material: { id: string; name: string; unit: string };
      }>;
    }>;
  }>
) {
  const needs = new Map<string, { raw_material_id: string; material_name: string; quantity: number; unit: string }>();
  const productsById = new Map(products.map((product) => [product.id, product]));
  const ingredientMaterialIds = products.flatMap((product) =>
    (product.recipes[0]?.recipe_ingredients ?? []).map((ingredient) => ingredient.raw_material.id)
  );
  const beverageMaterialNames = Array.from(new Set(products
    .filter((product) =>
      product.category.trim().toLowerCase() === "beverage"
      && (product.recipes[0]?.recipe_ingredients.length ?? 0) === 0
    )
    .map((product) => getBeverageStockMaterialName(product.name))));
  const [conversionRules, beverageMaterials] = await Promise.all([
    tx.conversionRule.findMany({
      where: { raw_material_id: { in: ingredientMaterialIds } }
    }),
    beverageMaterialNames.length > 0
      ? tx.rawMaterial.findMany({
          where: { name: { in: beverageMaterialNames }, is_deleted: false },
          select: { id: true, name: true, unit: true }
        })
      : Promise.resolve([])
  ]);
  const beverageMaterialsByName = new Map(beverageMaterials.map((material) => [material.name, material]));

  for (const item of items) {
    const product = productsById.get(item.productId);
    if (!product) {
      throw new InventoryError("A selected product is no longer available.", "PRODUCT_NOT_FOUND", 409);
    }
    const ingredients = product.recipes[0]?.recipe_ingredients ?? [];
    if (ingredients.length === 0 && product.category.trim().toLowerCase() === "beverage") {
      const material = beverageMaterialsByName.get(getBeverageStockMaterialName(product.name));
      if (!material) {
        throw new InventoryError(`${product.name} has no linked inventory ingredient.`, "RECIPE_MISSING", 409);
      }
      const current = needs.get(material.id);
      needs.set(material.id, {
        raw_material_id: material.id,
        material_name: material.name,
        quantity: (current?.quantity ?? 0) + item.quantity,
        unit: material.unit
      });
      continue;
    }
    if (ingredients.length === 0) {
      throw new InventoryError(
        `${product.name} has no inventory recipe and cannot be reserved until its ingredients are linked.`,
        "RECIPE_MISSING",
        409
      );
    }

    for (const ingredient of ingredients) {
      const material = ingredient.raw_material;
      const quantity = convertInventoryQuantity(
        Number(ingredient.quantity_per_yield),
        ingredient.unit,
        material.unit,
        material.id,
        conversionRules
      ) * item.quantity;
      const current = needs.get(material.id);
      needs.set(material.id, {
        raw_material_id: material.id,
        material_name: material.name,
        quantity: (current?.quantity ?? 0) + quantity,
        unit: material.unit
      });
    }
  }

  for (const need of needs.values()) {
    validateInventoryQuantity(need.quantity, need.unit);
  }

  return Array.from(needs.values()).sort((a, b) => a.raw_material_id.localeCompare(b.raw_material_id));
}

async function commitDineInOrder(
  tx: Prisma.TransactionClient,
  sessionId: string,
  creatorId: string,
  body: z.infer<typeof diningOrderCommitSchema>,
  orderNumber: string,
  sessionIsLocked = false
) {
  if (!sessionIsLocked) {
    await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM dining_table_sessions WHERE id = ${sessionId} FOR UPDATE
    `;
  }
  const session = await tx.diningTableSession.findUnique({
    where: { id: sessionId },
    include: { table: true, guests: true }
  });
  if (!session || session.status !== "active") {
    throw new InventoryError("Active dining session not found.", "SESSION_NOT_FOUND", 404);
  }
  if (body.orderType === "unlimited") {
    await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM unlimited_sessions WHERE id = ${body.unlimitedSessionId!} FOR UPDATE
    `;
    const unlimitedSession = await tx.unlimitedSession.findFirst({
      where: {
        id: body.unlimitedSessionId,
        dining_session_id: sessionId,
        status: "active"
      },
      select: { id: true, pax_count: true }
    });
    if (!unlimitedSession) {
      throw new InventoryError(
        "Start an active Unlimited package for this table before confirming the Unlimited cart.",
        "UNLIMITED_SESSION_NOT_ACTIVE",
        409
      );
    }
    if (body.unlimitedRoundId) {
      const round = await tx.unlimitedRound.findFirst({
        where: { id: body.unlimitedRoundId, session_id: unlimitedSession.id },
        select: { id: true }
      });
      if (!round) {
        throw new InventoryError("The selected Unlimited round does not belong to this package.", "UNLIMITED_ROUND_NOT_FOUND", 404);
      }
    } else {
      const latestRound = await tx.unlimitedRound.findFirst({
        where: { session_id: unlimitedSession.id },
        orderBy: { round_number: "desc" },
        select: { id: true }
      });
      if (!latestRound) {
        const round = await tx.unlimitedRound.create({
          data: {
            session_id: unlimitedSession.id,
            round_number: 1,
            pax_count: unlimitedSession.pax_count
          },
          select: { id: true }
        });
        body.unlimitedRoundId = round.id;
      } else {
        body.unlimitedRoundId = latestRound.id;
      }
    }
  }

  const racedOrder = await tx.diningOrder.findUnique({
    where: { idempotency_key: body.idempotencyKey },
    include: {
      items: {
        include: {
          guest: true,
          selling_product: { select: { kitchen_station: true } }
        }
      }
    }
  });
  if (racedOrder) {
    if (!isSameOrderRequest(racedOrder, body, sessionId)) {
      throw new InventoryError("This order key is already tied to a different order.", "IDEMPOTENCY_CONFLICT", 409);
    }
    return { order: racedOrder, replayed: true };
  }

  const products = await tx.sellingProduct.findMany({
    where: {
      id: { in: body.items.map((item) => item.productId) },
      is_deleted: false
    },
    include: {
      unlimited_included_products: true,
      recipes: { include: { recipe_ingredients: { include: { raw_material: true } } } }
    }
  });
  const productsById = new Map(products.map((product) => [product.id, product]));
  for (const item of body.items) {
    const product = productsById.get(item.productId);
    if (!product || !product.is_available) {
      throw new InventoryError("A selected product is unavailable.", "PRODUCT_UNAVAILABLE", 409);
    }
    const isIncluded = product.unlimited_included_products.some((entry) => entry.is_included);
    const itemOrderType = item.orderType ?? body.orderType;
    const cartType: DiningCartType = itemOrderType === "ala_carte" ? "a_la_carte" : "unlimited";
    const compatibility = getProductCartCompatibility({
      name: product.name,
      category: product.category,
      is_included: isIncluded,
      is_sold_a_la_carte: product.is_sold_a_la_carte
    }, cartType);
    if (!compatibility.allowed) {
      const code = compatibility.classification === "unlimited_only"
        ? "PRODUCT_NOT_SOLD_A_LA_CARTE"
        : compatibility.classification === "a_la_carte_only"
          ? "PRODUCT_NOT_INCLUDED_IN_UNLIMITED"
          : "PRODUCT_NOT_SELLABLE";
      throw new InventoryError(compatibility.message ?? "This product is not available in the selected cart.", code, 409);
    }
    const expectedPrice = itemOrderType === "unlimited"
      && (compatibility.classification === "included_in_unlimited" || compatibility.classification === "unlimited_only")
      ? 0
      : money(Number(product.price));
    if (expectedPrice !== money(item.expectedUnitPrice)) {
      throw new InventoryError(
        `${product.name}'s price has changed. Review the order again before confirming.`,
        "PRODUCT_PRICE_CHANGED",
        409
      );
    }
  }

  const needs = await findInventoryNeeds(tx, body.items.map((item) => ({
    productId: item.productId,
    quantity: item.quantity
  })), products);
  const created = await tx.diningOrder.create({
    data: {
      order_number: orderNumber,
      idempotency_key: body.idempotencyKey,
      dining_session_id: sessionId,
      table_number_snapshot: session.table.table_number,
      unlimited_session_id: body.orderType === "unlimited" ? body.unlimitedSessionId : null,
      order_type: body.orderType,
      status: "committed",
      created_by: creatorId,
      items: {
        create: body.items.map((item) => {
          const product = productsById.get(item.productId)!;
          const isIncluded = product.unlimited_included_products.some((entry) => entry.is_included);
          const itemOrderType = item.orderType ?? body.orderType;
          const compatibility = getProductCartCompatibility({
            name: product.name,
            category: product.category,
            is_included: isIncluded,
            is_sold_a_la_carte: product.is_sold_a_la_carte
          }, itemOrderType === "ala_carte" ? "a_la_carte" : "unlimited");
          const price = itemOrderType === "unlimited"
            && (compatibility.classification === "included_in_unlimited" || compatibility.classification === "unlimited_only")
            ? 0
            : money(Number(product.price));
          return {
            guest_id: null,
            selling_product_id: product.id,
            name_snapshot: product.name,
            quantity: item.quantity,
            unit_price: price,
            total_price: money(price * item.quantity)
          };
        })
      }
    },
    include: {
      items: {
        include: {
          guest: true,
          selling_product: { select: { kitchen_station: true } }
        }
      },
      dining_session: { include: { table: true } },
      ingredient_locks: true
    }
  });

  if (body.orderType === "unlimited" && body.unlimitedRoundId) {
    const roundItems = body.items
      .filter((item) => (item.orderType ?? body.orderType) === "unlimited")
      .map((item) => ({
        round_id: body.unlimitedRoundId!,
        selling_product_id: item.productId,
        quantity: item.quantity
      }));
    if (roundItems.length > 0) {
      await tx.unlimitedOrderItem.createMany({ data: roundItems });
    }
  }

  for (const need of needs) {
    await consumeMaterialStock(tx, {
      raw_material_id: need.raw_material_id,
      quantity: need.quantity,
      source_type: "dine-in",
      source_reference: orderNumber,
      actor_id: creatorId,
      note: "Dine-in a la carte order committed",
      action: "Used"
    });
  }
  await tx.diningTableSession.update({
    where: { id: sessionId },
    data: {
      bill_printed_at: null,
      bill_printed_guest_count: null,
      bill_printed_senior_pwd_count: null
    }
  });
  return { order: created, replayed: false };
}

async function buildCheckout(
  session: NonNullable<Awaited<ReturnType<typeof getDiningSession>>>,
  headcount: { guestCount: number; seniorPwdCount: number }
) {
  const unfinishedOrders = session.orders.filter((order) =>
    !["committed", "released", "cancelled"].includes(order.status)
  );
  if (unfinishedOrders.length > 0) {
    throw new InventoryError(
      "Legacy kitchen tickets (reserved, prepared, or ready) must be released or cancelled before bill-out.",
      "ORDERS_NOT_COMPLETE",
      409
    );
  }
  const activeUnlimitedSessions = session.unlimited_sessions.filter((unlimited) => unlimited.status === "active");
  if (activeUnlimitedSessions.length > 0) {
    throw new InventoryError("End every Unlimited package before table checkout.", "UNLIMITED_SESSION_ACTIVE", 409);
  }

  const aLaCarteItems = session.orders
    .filter((order) =>
      order.order_type === "ala_carte"
      && ["committed", "released"].includes(order.status)
    )
    .flatMap((order) => order.items);
  const aLaCarteAmount = aLaCarteItems.reduce((total, item) => total + Number(item.total_price), 0);
  const unlimitedOrderItems = session.orders
    .filter((order) => order.order_type === "unlimited" && order.status === "committed")
    .flatMap((order) => order.items);
  const unlimitedOrderAmount = unlimitedOrderItems.reduce((total, item) => total + Number(item.total_price), 0);
  const unlimitedPackages = session.unlimited_sessions
    .filter((unlimited) => unlimited.status === "completed")
    .flatMap((unlimited) => {
      return buildUnlimitedPackageLines({
        sessionId: unlimited.id,
        paxCount: unlimited.pax_count,
        pricePerPerson: Number(unlimited.price_per_pax),
        rounds: unlimited.rounds
      });
    });
  const unlimitedAmount = unlimitedPackages.reduce((total, item) => total + item.total, 0);
  const leftoverLines = keepPositiveQuantityLines(session.unlimited_sessions.flatMap((unlimited) =>
    unlimited.leftover_items.map((item) => ({
      name: `Unlimited leftovers - ${item.selling_product.name}`,
      quantity: item.quantity,
      total: Number(item.charge_amount)
    }))
  ));
  const leftoverAmount = leftoverLines.reduce((total, item) => total + item.total, 0);
  const subtotal = money(aLaCarteAmount + unlimitedOrderAmount + unlimitedAmount + leftoverAmount);
  const discountBase = aLaCarteAmount + unlimitedOrderItems
    .filter((item) => Number(item.total_price) > 0)
    .reduce((total, item) => total + Number(item.total_price), 0);
  const discount = calculateSeniorPwdDiscount({
    aLaCarteTotal: money(discountBase),
    guestCount: headcount.guestCount,
    seniorPwdCount: headcount.seniorPwdCount,
    discountRate: SENIOR_PWD_DISCOUNT_RATE
  });
  const guestCount = discount.guestCount;
  const discountedGuestCount = discount.seniorPwdCount;
  const discountAmount = discount.discountAmount;
  const total = money(Math.max(0, subtotal - discountAmount));

  return {
    aLaCarteItems,
    aLaCarteAmount: money(aLaCarteAmount),
    unlimitedOrderItems,
    unlimitedOrderAmount: money(unlimitedOrderAmount),
    unlimitedPackages,
    unlimitedAmount: money(unlimitedAmount),
    leftoverLines,
    leftoverAmount: money(leftoverAmount),
    subtotal,
    guestCount,
    discountedGuestCount,
    discountBaseSnapshot: discount.discountBase,
    discountRateSnapshot: discount.discountRate,
    discountAmount,
    total
  };
}

router.get(
  "/api/pos/dining/tables",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (_req, res) => {
    const tables = await prisma.table.findMany({
      where: { is_archived: false },
      orderBy: { table_number: "asc" },
      include: {
        dining_sessions: {
          where: { status: "active" },
          take: 1,
          include: {
            guests: { orderBy: { guest_number: "asc" } },
            orders: {
              where: { status: { in: ["committed", "reserved", "prepared", "ready"] } },
              select: {
                order_type: true,
                items: { select: { unit_price: true } }
              }
            },
            unlimited_sessions: {
              where: { status: { in: ["active", "completed"] } },
              select: { status: true }
            }
          }
        }
      }
    });
    const tablesById = new Map(tables.map((table) => [table.id, table]));
    const membersByRoot = new Map<string, typeof tables>();
    for (const table of tables) {
      const rootId = table.linked_to_table_id ?? table.id;
      const members = membersByRoot.get(rootId) ?? [];
      members.push(table);
      membersByRoot.set(rootId, members);
    }
    const sessionByTableId = new Map<string, (typeof tables)[number]["dining_sessions"][number]>();
    for (const table of tables) {
      const root = table.linked_to_table_id ? tablesById.get(table.linked_to_table_id) : table;
      const activeSession = table.dining_sessions[0] ?? root?.dining_sessions[0];
      if (activeSession) sessionByTableId.set(table.id, activeSession);
    }
    const activeSessions = Array.from(new Map(
      Array.from(sessionByTableId.values()).map((session) => [session.id, session])
    ).values())
      .sort((left, right) =>
        left.opened_at.getTime() - right.opened_at.getTime() || left.id.localeCompare(right.id)
      );
    const displayOrderIds = new Map(activeSessions.map((session, index) => [
      session.id,
      String((index % 99) + 1).padStart(2, "0")
    ]));
    return res.json({
      tables: tables.map((table) => {
        const rootId = table.linked_to_table_id ?? table.id;
        const groupMembers = (membersByRoot.get(rootId) ?? [table])
          .slice()
          .sort((left, right) => left.table_number - right.table_number);
        const activeSession = sessionByTableId.get(table.id);
        return {
          id: table.id,
          table_number: table.table_number,
          capacity: table.capacity,
          combined_capacity: groupMembers.reduce((total, member) => total + member.capacity, 0),
          combined_table_numbers: groupMembers.map((member) => member.table_number),
          status: normalizeTableStatus(table.status),
          linked_to_table_id: table.linked_to_table_id,
          unavailable_reason: table.unavailable_reason,
          active_session: activeSession
            ? {
                ...activeSession,
                display_order_id: displayOrderIds.get(activeSession.id)
              }
            : null
        };
      })
    });
  })
);

router.get(
  "/api/pos/dining/history-tables",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (_req, res) => {
    const tables = await prisma.table.findMany({
      orderBy: [{ table_number: "asc" }, { id: "asc" }],
      select: {
        id: true,
        table_number: true,
        is_archived: true,
        is_temporary: true
      }
    });
    return res.json({ tables });
  })
);

router.get(
  "/api/pos/dining/upcoming-reservations",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (_req, res) => {
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date());
    const dayStart = new Date(`${today}T00:00:00+08:00`);
    const nextDayStart = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    const reservations = await prisma.reservation.findMany({
      where: {
        date: { gte: dayStart, lt: nextDayStart },
        status: { in: ["confirmed", "seated", "preparing", "in_progress", "pending_final_payment"] },
        table_assignments: { some: { status: { in: ["assigned", "seated"] } } }
      },
      select: {
        id: true,
        customer_name: true,
        date: true,
        time: true,
        party_size: true,
        status: true,
        activity: {
          where: { event_type: "late_arrival_still_coming" },
          select: { id: true },
          take: 1
        },
        table_assignments: {
          where: { status: { in: ["assigned", "seated"] } },
          orderBy: { table: { table_number: "asc" } },
          select: { table: { select: { table_number: true, is_temporary: true } } }
        }
      },
      orderBy: [{ time: "asc" }, { id: "asc" }]
    });

    return res.json({
      reservations: reservations.map((reservation) => {
        const arrived = ["seated", "preparing", "in_progress", "pending_final_payment"].includes(reservation.status);
        const lateAlert = isDineInReservationLateAlert(
          reservation.date,
          reservation.time,
          reservation.status,
          reservation.activity.length > 0
        );
        return {
          id: reservation.id,
          time: reservation.time,
          customer_name: reservation.customer_name,
          party_size: reservation.party_size,
          table_numbers: reservation.table_assignments
            .filter((assignment) => !assignment.table.is_temporary)
            .map((assignment) => assignment.table.table_number),
          temporary_table_numbers: reservation.table_assignments
            .filter((assignment) => assignment.table.is_temporary)
            .map((assignment) => assignment.table.table_number),
          state: arrived ? "arrived" as const : lateAlert ? "late" as const : "upcoming" as const
        };
      })
    });
  })
);

router.post(
  "/api/pos/dining/reservations/:id/temporary-table",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const reservationId = z.string().min(1).parse(req.params.id);
    const cashierId = actorId(req);
    const result = await prisma.$transaction(async (tx) => {
      await lockTablesInStableOrder(tx);
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM reservations WHERE id = ${reservationId} FOR UPDATE
      `;

      const reservation = await tx.reservation.findUnique({
        where: { id: reservationId },
        include: {
          table_assignments: {
            where: { status: "assigned" },
            orderBy: [{ table: { table_number: "asc" } }, { table_id: "asc" }],
            include: {
              table: {
                include: {
                  dining_sessions: {
                    where: { status: "active" },
                    take: 1,
                    select: { id: true }
                  }
                }
              }
            }
          }
        }
      });

      if (!reservation) {
        throw new InventoryError("Reservation not found.", "BOOKING_NOT_FOUND", 404);
      }
      if (!["confirmed", "approved"].includes(reservation.status)) {
        throw new InventoryError(
          reservation.status === "seated"
            ? "This reservation has already been seated."
            : `This reservation cannot use a temporary table while it is ${reservation.status}.`,
          "BOOKING_NOT_READY_TO_SEAT",
          409
        );
      }
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Manila",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(new Date());
      const reservationDate = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Manila",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(reservation.date);
      if (reservationDate !== today) {
        throw new InventoryError(
          "Only today's reservations can use a temporary table from the POS.",
          "BOOKING_NOT_TODAY",
          409
        );
      }

      const assignments = reservation.table_assignments;
      if (assignments.length === 0) {
        throw new InventoryError(
          "This reservation has no active table assignments.",
          "BOOKING_TABLE_ASSIGNMENTS_MISSING",
          409
        );
      }
      const blockedAssignments = assignments.filter(({ table }) =>
        table.is_archived ||
        normalizeTableStatus(table.status) !== "available" ||
        Boolean(table.linked_to_table_id) ||
        table.dining_sessions.length > 0
      );
      if (blockedAssignments.length === 0) {
        throw new InventoryError(
          "The assigned tables are available. Seat this reservation at its assigned table instead.",
          "RESERVATION_TABLES_AVAILABLE",
          409
        );
      }

      const releasedAssignments = await tx.reservationTableAssignment.updateMany({
        where: { reservation_id: reservation.id, status: "assigned" },
        data: { status: "released" }
      });
      if (releasedAssignments.count !== assignments.length) {
        throw new InventoryError(
          "The reservation's table assignments changed while creating a temporary table. Refresh and try again.",
          "RESERVATION_ASSIGNMENTS_CHANGED",
          409
        );
      }

      const existingTables = await tx.table.findMany({ select: { table_number: true } });
      const table = await tx.table.create({
        data: {
          table_number: getNextTableNumber(existingTables.map((item) => item.table_number)),
          capacity: reservation.party_size,
          status: "occupied",
          is_temporary: true
        }
      });
      const session = await tx.diningTableSession.create({
        data: { table_id: table.id, cashier_id: cashierId },
        include: { table: true, guests: { orderBy: { guest_number: "asc" } } }
      });
      await tx.reservationTableAssignment.create({
        data: {
          reservation_id: reservation.id,
          table_id: table.id,
          seat_count: reservation.party_size,
          status: "seated"
        }
      });
      await tx.reservation.update({
        where: { id: reservation.id },
        data: { status: "seated" }
      });
      await tx.reservationActivity.create({
        data: {
          reservation_id: reservation.id,
          event_type: "status_changed",
          from_status: reservation.status,
          to_status: "seated",
          actor_type: "staff",
          actor_id: cashierId,
          reason: `Guests seated at temporary table ${table.table_number}`
        }
      });

      return { session, table };
    });
    return res.status(201).json(result);
  })
);

router.post(
  "/api/pos/dining/tables",
  roleGuard(["admin"]),
  asyncRoute(async (req, res) => {
    const body = z.object({ capacity: z.coerce.number().int().min(1).max(100) }).parse(req.body);
    const table = await prisma.$transaction(async (tx) => {
      await lockTablesInStableOrder(tx);
      const existing = await tx.table.findMany({ select: { table_number: true } });
      const tableNumber = getNextTableNumber(existing.map((item) => item.table_number));
      return tx.table.create({
        data: { table_number: tableNumber, capacity: body.capacity, status: "available" }
      });
    });
    return res.status(201).json({ table });
  })
);

router.post(
  "/api/pos/dining/tables/:id/combine",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const sourceTableId = z.string().min(1).parse(req.params.id);
    const { targetTableId } = z.object({ targetTableId: z.string().min(1) }).parse(req.body);
    if (sourceTableId === targetTableId) {
      throw new InventoryError("A table cannot be combined with itself.", "TABLE_LINK_SELF", 400);
    }

    const result = await prisma.$transaction(async (tx) => {
      await lockTablesInStableOrder(tx);
      const source = await getManagedTable(tx, sourceTableId);
      const target = await getManagedTable(tx, targetTableId);
      if (!source || !target) throw new InventoryError("Table not found.", "TABLE_NOT_FOUND", 404);
      const sourceState = getManagedTableState(source);
      const targetState = getManagedTableState(target);
      const sourceMembership = await tx.tableCombinationMember.findFirst({
        where: { table_id: source.id, table_combination: { status: "active" } },
        select: { id: true }
      });
      if (
        sourceState.is_archived ||
        normalizeTableStatus(source.status) !== "available" ||
        sourceState.has_active_session ||
        source.linked_to_table_id ||
        sourceMembership
      ) {
        throw new InventoryError("Only a free, uncombined table can be dragged into a group.", "TABLE_NOT_AVAILABLE", 409);
      }
      if (targetState.is_archived || target.linked_to_table_id) {
        throw new InventoryError("Drop the table onto the main table in the group.", "TABLE_LINK_TARGET_INVALID", 409);
      }

      const targetStatus = normalizeTableStatus(target.status);
      const targetHasSession = targetState.has_active_session;
      if (!(
        (targetStatus === "available" && !targetHasSession) ||
        (targetStatus === "occupied" && targetHasSession)
      )) {
        throw new InventoryError("Tables can be combined only with an available table or an active session.", "TABLE_LINK_TARGET_INVALID", 409);
      }

      const heldAssignments = await tx.reservationTableAssignment.findMany({
        where: {
          table_id: { in: [source.id, target.id] },
          status: "assigned",
          reservation: { status: { in: ["confirmed", "approved"] } }
        },
        select: { table_id: true },
        take: 1
      });
      if (heldAssignments.length > 0) {
        throw new InventoryError("A table held for a reservation cannot be combined.", "TABLE_RESERVED", 409);
      }

      const existingTargetMembership = await tx.tableCombinationMember.findFirst({
        where: { table_id: target.id, table_combination: { status: "active" } },
        select: { table_combination_id: true }
      });
      const combination = existingTargetMembership
        ? { id: existingTargetMembership.table_combination_id }
        : await tx.tableCombination.create({ data: { status: "active" }, select: { id: true } });
      const existingMembers = await tx.tableCombinationMember.findMany({
        where: { table_combination_id: combination.id },
        select: { table_id: true }
      });
      const linkedMembers = await tx.table.findMany({
        where: { linked_to_table_id: target.id, is_archived: false },
        select: { id: true }
      });
      const groupTableIds = Array.from(new Set([
        target.id,
        source.id,
        ...existingMembers.map((member) => member.table_id),
        ...linkedMembers.map((member) => member.id)
      ]));
      const groupTables = await tx.table.findMany({
        where: { id: { in: groupTableIds } },
        select: { id: true, table_number: true, capacity: true }
      });
      groupTables.sort((left, right) => left.table_number - right.table_number);
      const memberIds = new Set(existingMembers.map((member) => member.table_id));
      const newMembers = groupTables
        .filter((table) => !memberIds.has(table.id))
        .map((table, orderIndex) => ({
          table_combination_id: combination.id,
          table_id: table.id,
          order_index: orderIndex
        }));
      if (newMembers.length > 0) {
        await tx.tableCombinationMember.createMany({ data: newMembers });
      }
      const capacity = groupTables.reduce((total, table) => total + table.capacity, 0);
      for (const table of groupTables) {
        if (table.id === target.id) continue;
        await tx.table.update({
          where: { id: table.id },
          data: {
            status: "unavailable",
            linked_to_table_id: target.id,
            unavailable_reason: `Combined with Table ${target.table_number}`
          }
        });
      }
      if (targetHasSession) {
        await tx.diningTableSession.update({
          where: { id: target.dining_sessions[0].id },
          data: { table_combination_id: combination.id, seat_count_at_start: capacity }
        });
      }
      return {
        combination_id: combination.id,
        table_ids: groupTables.map((table) => table.id),
        capacity
      };
    });
    return res.status(200).json(result);
  })
);

router.patch(
  "/api/pos/dining/tables/:id/seats",
  roleGuard(["admin"]),
  asyncRoute(async (req, res) => {
    const tableId = z.string().min(1).parse(req.params.id);
    const body = z.object({ capacity: z.coerce.number().int().min(1).max(100) }).parse(req.body);
    const table = await prisma.$transaction(async (tx) => {
      await lockTablesInStableOrder(tx);
      const current = await getManagedTable(tx, tableId);
      if (!current) throw new InventoryError("Table not found.", "TABLE_NOT_FOUND", 404);
      assertCanEditTableSeats(getManagedTableState(current));
      return tx.table.update({ where: { id: current.id }, data: { capacity: body.capacity } });
    });
    return res.json({ table });
  })
);

router.post(
  "/api/pos/dining/tables/:id/archive",
  roleGuard(["admin"]),
  asyncRoute(async (req, res) => {
    const tableId = z.string().min(1).parse(req.params.id);
    const table = await prisma.$transaction(async (tx) => {
      await lockTablesInStableOrder(tx);
      const current = await getManagedTable(tx, tableId);
      if (!current) throw new InventoryError("Table not found.", "TABLE_NOT_FOUND", 404);
      assertCanArchiveTable(getManagedTableState(current));
      return tx.table.update({
        where: { id: current.id },
        data: { is_archived: true, archived_at: new Date(), status: "unavailable", unavailable_reason: null }
      });
    });
    return res.json({ table });
  })
);

router.patch(
  "/api/pos/dining/tables/:id/availability",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const tableId = z.string().min(1).parse(req.params.id);
    const body = z.object({
      status: z.enum(["available", "unavailable"]),
      reason: z.preprocess(
        (value) => typeof value === "string" && value.trim() === "" ? null : value,
        z.string().trim().max(120).nullable().optional()
      ),
      linkToTableId: z.string().min(1).nullable().optional()
    }).parse(req.body);
    if (body.status === "available" && body.linkToTableId) {
      throw new InventoryError("A table can be linked only while it is marked unavailable.", "INVALID_TABLE_LINK", 400);
    }
    const table = await prisma.$transaction(async (tx) => {
      await lockTablesInStableOrder(tx);
      const current = await getManagedTable(tx, tableId);
      if (!current) throw new InventoryError("Table not found.", "TABLE_NOT_FOUND", 404);
      const currentState = getManagedTableState(current);

      if (body.linkToTableId) {
        const target = await getManagedTable(tx, body.linkToTableId);
        if (!target) throw new InventoryError("Link target table not found.", "TABLE_NOT_FOUND", 404);
        const reservationHold = await hasReservationHold(tx, [current.id]);
        assertCanLinkUnavailableTable({
          ...currentState,
          has_reservation_hold: reservationHold
        }, getManagedTableState(target));
        return tx.table.update({
          where: { id: current.id },
          data: {
            status: "unavailable",
            linked_to_table_id: target.id,
            unavailable_reason: body.reason ?? null
          }
        });
      }

      const combination = await getActiveTableCombination(tx, current.id);
      const linkedMembers = await tx.table.findMany({
        where: { linked_to_table_id: current.id, is_archived: false },
        select: { id: true }
      });
      const tableIds = Array.from(new Set([
        current.id,
        ...(combination?.table_ids ?? []),
        ...linkedMembers.map((member) => member.id)
      ]));
      const activeSession = await tx.diningTableSession.findFirst({
        where: { table_id: { in: tableIds }, status: "active" },
        select: { id: true }
      });
      const openOrder = body.status === "unavailable"
        ? await tx.diningOrder.findFirst({
            where: {
              dining_session: { table_id: { in: tableIds }, status: "active" },
              status: { in: [...OPEN_DINING_ORDER_STATUSES] }
            },
            select: { status: true, dining_session: { select: { status: true } } }
          })
        : null;
      const reservationHold = await hasReservationHold(tx, tableIds, combination?.id);
      assertCanChangeTableAvailability({
        ...currentState,
        has_active_session: currentState.has_active_session || Boolean(activeSession),
        has_reservation_hold: reservationHold,
        has_open_order: openOrder
          ? isOpenUnpaidDiningOrder({
              status: openOrder.status,
              session_status: openOrder.dining_session.status
            })
          : false
      }, body.status);

      if (combination || linkedMembers.length > 0) {
        await tx.table.updateMany({
          where: { id: { in: tableIds }, is_archived: false },
          data: {
            status: body.status,
            unavailable_reason: body.status === "unavailable" ? body.reason ?? null : null
          }
        });
        return tx.table.findUniqueOrThrow({ where: { id: current.id } });
      }

      return tx.table.update({
        where: { id: current.id },
        data: {
          status: body.status,
          linked_to_table_id: null,
          unavailable_reason: body.status === "unavailable" ? body.reason ?? null : null
        }
      });
    });
    return res.json({ table });
  })
);

router.post(
  "/api/pos/dining/tables/:id/uncombine",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const tableId = z.string().min(1).parse(req.params.id);
    const result = await prisma.$transaction(async (tx) => {
      await lockTablesInStableOrder(tx);
      const current = await getManagedTable(tx, tableId);
      if (!current) throw new InventoryError("Table not found.", "TABLE_NOT_FOUND", 404);
      const combination = await getActiveTableCombination(tx, current.id);
      if (!combination) {
        throw new InventoryError("This table is not part of an active combined group.", "TABLE_GROUP_NOT_FOUND", 409);
      }

      const tableIds = Array.from(new Set([current.id, ...combination.table_ids]));
      const activeSession = await tx.diningTableSession.findFirst({
        where: { table_id: { in: tableIds }, status: "active" },
        select: { id: true }
      });
      const reservationHold = await hasReservationHold(tx, tableIds, combination.id);
      const openOrder = await tx.diningOrder.findFirst({
        where: {
          dining_session: { table_id: { in: tableIds }, status: "active" },
          status: { in: [...OPEN_DINING_ORDER_STATUSES] }
        },
        select: { status: true, dining_session: { select: { status: true } } }
      });
      assertCanUncombineTable({
        ...getManagedTableState(current),
        has_active_session: Boolean(activeSession),
        has_reservation_hold: reservationHold,
        has_open_order: openOrder
          ? isOpenUnpaidDiningOrder({
              status: openOrder.status,
              session_status: openOrder.dining_session.status
            })
          : false
      });

      await tx.tableCombination.update({
        where: { id: combination.id },
        data: { status: "completed" }
      });
      await tx.table.updateMany({
        where: { id: { in: tableIds }, is_archived: false },
        data: {
          status: "available",
          linked_to_table_id: null,
          unavailable_reason: null
        }
      });
      return { table_ids: tableIds };
    });
    return res.json(result);
  })
);

router.get(
  "/api/pos/dining/sessions",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (_req, res) => {
    const sessions = await prisma.diningTableSession.findMany({
      where: { status: "active" },
      include: {
        table: true,
        guests: { orderBy: { guest_number: "asc" } },
        orders: {
          include: { items: { include: { guest: true } } },
          orderBy: { created_at: "desc" }
        },
        unlimited_sessions: {
          include: {
            extensions: { orderBy: { created_at: "asc" } },
            rounds: {
              orderBy: { round_number: "asc" },
              include: {
                items: {
                  include: {
                    selling_product: { select: { name: true } }
                  }
                }
              }
            }
          },
          orderBy: { created_at: "desc" }
        }
      },
      orderBy: { opened_at: "asc" },
      take: 100
    });
    return res.json({ sessions });
  })
);

router.post(
  "/api/pos/dining/sessions",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const body = z.object({ tableId: z.string().min(1) }).parse(req.body);
    const cashierId = actorId(req);
    const session = await prisma.$transaction(async (tx) => {
      await lockTablesInStableOrder(tx);
      const table = await tx.table.findUnique({ where: { id: body.tableId } });
      if (!table) throw new InventoryError("Table not found.", "TABLE_NOT_FOUND", 404);
      if (table.is_archived || normalizeTableStatus(table.status) !== "available" || table.linked_to_table_id) {
        throw new InventoryError("Choose a live table marked available.", "TABLE_NOT_AVAILABLE", 409);
      }
      const active = await tx.diningTableSession.findFirst({
        where: { table_id: table.id, status: "active" },
        select: { id: true }
      });
      if (active || normalizeTableStatus(table.status) === "occupied") {
        throw new InventoryError("This table already has an active dining session.", "TABLE_OCCUPIED", 409);
      }
      const combination = await getActiveTableCombination(tx, table.id);
      const created = await tx.diningTableSession.create({
        data: {
          table_id: table.id,
          ...(combination ? {
            table_combination_id: combination.id,
            seat_count_at_start: combination.capacity
          } : {}),
          cashier_id: cashierId
        },
        include: { table: true, guests: { orderBy: { guest_number: "asc" } } }
      });
      await tx.table.update({ where: { id: table.id }, data: { status: "occupied" } });
      return created;
    });
    return res.status(201).json({ session });
  })
);

router.post(
  "/api/pos/dining/reservations/:id/seat",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const reservationId = z.string().min(1).parse(req.params.id);
    const cashierId = actorId(req);
    const session = await prisma.$transaction(async (tx) => {
      await lockTablesInStableOrder(tx);
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM reservations WHERE id = ${reservationId} FOR UPDATE
      `;

      const reservation = await tx.reservation.findUnique({
        where: { id: reservationId },
        include: {
          table_assignments: {
            where: { status: "assigned" },
            orderBy: [{ table: { table_number: "asc" } }, { table_id: "asc" }],
            include: {
              table: {
                include: {
                  dining_sessions: {
                    where: { status: "active" },
                    take: 1,
                    select: { id: true }
                  }
                }
              }
            }
          }
        }
      });

      if (!reservation) {
        throw new InventoryError("Reservation not found.", "BOOKING_NOT_FOUND", 404);
      }
      if (!["confirmed", "approved"].includes(reservation.status)) {
        throw new InventoryError(
          reservation.status === "seated"
            ? "This reservation has already been seated."
            : `This reservation cannot be seated while it is ${reservation.status}.`,
          "BOOKING_NOT_READY_TO_SEAT",
          409
        );
      }
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Manila",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(new Date());
      const reservationDate = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Manila",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(reservation.date);
      if (reservationDate !== today) {
        throw new InventoryError(
          "Only today's reservations can be seated from the POS.",
          "BOOKING_NOT_TODAY",
          409
        );
      }

      const assignments = reservation.table_assignments;
      if (assignments.length === 0) {
        throw new InventoryError(
          "This reservation has no active table assignments.",
          "BOOKING_TABLE_ASSIGNMENTS_MISSING",
          409
        );
      }

      const unavailableTables = assignments.filter(({ table }) =>
        table.is_archived ||
        normalizeTableStatus(table.status) !== "available" ||
        Boolean(table.linked_to_table_id) ||
        table.dining_sessions.length > 0
      );
      if (unavailableTables.length > 0) {
        throw new InventoryError(
          "An assigned table is occupied or unavailable. Offer the customer a temporary table.",
          "RESERVATION_TABLE_UNAVAILABLE",
          409
        );
      }

      const [primaryAssignment, ...linkedAssignments] = assignments;
      const combination = await getActiveTableCombination(tx, primaryAssignment.table_id);
      const created = await tx.diningTableSession.create({
        data: {
          table_id: primaryAssignment.table_id,
          ...(combination ? {
            table_combination_id: combination.id,
            seat_count_at_start: combination.capacity
          } : {}),
          cashier_id: cashierId
        },
        include: { table: true, guests: { orderBy: { guest_number: "asc" } } }
      });
      await tx.table.update({
        where: { id: primaryAssignment.table_id },
        data: { status: "occupied" }
      });
      for (const assignment of linkedAssignments) {
        await tx.table.update({
          where: { id: assignment.table_id },
          data: {
            status: "unavailable",
            linked_to_table_id: primaryAssignment.table_id,
            unavailable_reason: `Linked to reservation at table ${primaryAssignment.table.table_number}`
          }
        });
      }

      const updatedAssignments = await tx.reservationTableAssignment.updateMany({
        where: { reservation_id: reservation.id, status: "assigned" },
        data: { status: "seated" }
      });
      if (updatedAssignments.count !== assignments.length) {
        throw new InventoryError(
          "The reservation's table assignments changed while seating. Refresh and try again.",
          "RESERVATION_ASSIGNMENTS_CHANGED",
          409
        );
      }

      await tx.reservation.update({
        where: { id: reservation.id },
        data: { status: "seated" }
      });
      await tx.reservationActivity.create({
        data: {
          reservation_id: reservation.id,
          event_type: "status_changed",
          from_status: reservation.status,
          to_status: "seated",
          actor_type: "staff",
          actor_id: cashierId,
          reason: "Guests seated from POS"
        }
      });

      return created;
    });
    return res.status(201).json({ session });
  })
);

router.patch(
  "/api/pos/dining/sessions/:id/table",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const body = z.object({ tableId: z.string().min(1) }).parse(req.body);
    const sessionId = z.string().min(1).parse(req.params.id);
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM dining_table_sessions WHERE id = ${sessionId} FOR UPDATE
      `;
      const current = await tx.diningTableSession.findUnique({ where: { id: sessionId } });
      if (!current || current.status !== "active") {
        throw new InventoryError("Active dining session not found.", "SESSION_NOT_FOUND", 404);
      }
      if (current.table_id === body.tableId) return current;
      const ids = [current.table_id, body.tableId].sort();
      for (const id of ids) {
        await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM tables WHERE id = ${id} FOR UPDATE`;
      }
      const destination = await tx.table.findUnique({ where: { id: body.tableId } });
      if (!destination) throw new InventoryError("Destination table not found.", "TABLE_NOT_FOUND", 404);
      if (
        destination.is_archived ||
        destination.linked_to_table_id ||
        normalizeTableStatus(destination.status) !== "available" ||
        await tx.diningTableSession.findFirst({
        where: { table_id: body.tableId, status: "active" },
        select: { id: true }
      })) {
        throw new InventoryError("Destination table is not available.", "TABLE_NOT_AVAILABLE", 409);
      }
      const guestCount = await tx.diningGuest.count({ where: { dining_session_id: current.id } });
      if (guestCount > destination.capacity) {
        throw new InventoryError(`Destination table seats up to ${destination.capacity} guests.`, "TABLE_CAPACITY_EXCEEDED", 409);
      }
      const moved = await tx.diningTableSession.update({
        where: { id: current.id },
        data: { table_id: destination.id },
        include: { table: true, guests: { orderBy: { guest_number: "asc" } } }
      });
      await tx.unlimitedSession.updateMany({
        where: { dining_session_id: current.id, status: "active" },
        data: { table_id: destination.id }
      });
      await tx.table.update({ where: { id: current.table_id }, data: { status: "available" } });
      await tx.table.update({ where: { id: destination.id }, data: { status: "occupied" } });
      return moved;
    });
    return res.json({ session: result });
  })
);

router.get(
  "/api/pos/dining/orders/by-idempotency-key/:key",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const key = z.string().min(16).max(128).parse(req.params.key);
    const order = await prisma.diningOrder.findUnique({
      where: { idempotency_key: key },
      include: {
        items: {
          include: {
            guest: true,
            selling_product: { select: { kitchen_station: true } }
          }
        },
        dining_session: { select: { id: true, table_id: true } }
      }
    });
    if (!order) throw new InventoryError("Committed dine-in order not found.", "ORDER_NOT_FOUND", 404);
    return res.json({ order, replayed: true });
  })
);

router.get(
  "/api/pos/dining/orders/:id",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const orderId = z.string().min(1).parse(req.params.id);
    const order = await prisma.diningOrder.findFirst({
      where: { id: orderId, status: "committed" },
      select: {
        id: true,
        dining_session_id: true,
        order_number: true,
        table_number_snapshot: true,
        created_at: true,
        items: {
          select: {
            id: true,
            name_snapshot: true,
            quantity: true,
            unit_price: true,
            total_price: true,
            selling_product: { select: { kitchen_station: true } }
          },
          orderBy: { id: "asc" }
        }
      }
    });
    if (!order) {
      throw new InventoryError("Committed dine-in order not found.", "ORDER_NOT_FOUND", 404);
    }
    return res.json({ order });
  })
);

router.post(
  "/api/pos/dining/sessions/:id/orders",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const body = diningOrderCommitSchema.parse(req.body);
    if (!(await isCommittedOrderStatusAllowed())) {
      throw new InventoryError(
        "Order commit is not available until the pending database migration is deployed",
        "ORDER_COMMIT_MIGRATION_PENDING",
        503
      );
    }
    const sessionId = z.string().min(1).parse(req.params.id);
    const creatorId = actorId(req);
    const existing = await prisma.diningOrder.findUnique({
      where: { idempotency_key: body.idempotencyKey },
      include: {
        items: {
          include: {
            guest: true,
            selling_product: { select: { kitchen_station: true } }
          }
        }
      }
    });
    if (existing) {
      if (!isSameOrderRequest(existing, body, sessionId)) {
        throw new InventoryError("This order key is already tied to a different order.", "IDEMPOTENCY_CONFLICT", 409);
      }
      return res.json({ order: existing, replayed: true });
    }

    const orderNumber = makeReference("DIN");
    try {
      const result = await prisma.$transaction(
        (tx) => commitDineInOrder(tx, sessionId, creatorId, body, orderNumber),
        { maxWait: 10_000, timeout: 30_000 }
      );
      return res.status(result.replayed ? 200 : 201).json(result);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const raced = await prisma.diningOrder.findUnique({
          where: { idempotency_key: body.idempotencyKey },
          include: {
            items: {
              include: {
                guest: true,
                selling_product: { select: { kitchen_station: true } }
              }
            }
          }
        });
        if (raced && isSameOrderRequest(raced, body, sessionId)) {
          return res.json({ order: raced, replayed: true });
        }
        if (raced) {
          throw new InventoryError("This order key is already tied to a different order.", "IDEMPOTENCY_CONFLICT", 409);
        }
      }
      throw error;
    }
  })
);

router.post(
  "/api/pos/dining/confirm-order",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const body = atomicDiningConfirmationSchema.parse(req.body);
    if (!(await isCommittedOrderStatusAllowed())) {
      throw new InventoryError(
        "Order commit is not available until the pending database migration is deployed",
        "ORDER_COMMIT_MIGRATION_PENDING",
        503
      );
    }

    const creatorId = actorId(req);
    const orderNumber = makeReference("DIN");
    const findReplay = async (client: Prisma.TransactionClient | typeof prisma) => {
      const existing = await client.diningOrder.findUnique({
        where: { idempotency_key: body.idempotencyKey },
        include: {
          items: {
            include: {
              guest: true,
              selling_product: { select: { kitchen_station: true } }
            }
          },
          dining_session: { select: { id: true, table_id: true } }
        }
      });
      if (!existing) return null;

      const comparable = {
        ...body,
        unlimitedSessionId: body.unlimitedSessionId ?? existing.unlimited_session_id ?? undefined
      };
      if (!isSameOrderRequest(existing, comparable, existing.dining_session_id)) {
        throw new InventoryError("This order key is already tied to a different order.", "IDEMPOTENCY_CONFLICT", 409);
      }

      let selectionMatches = false;
      if (body.selection.type === "session") {
        selectionMatches = existing.dining_session_id === body.selection.sessionId;
      } else if (body.selection.type === "table") {
        selectionMatches = existing.dining_session.table_id === body.selection.tableId;
      } else if (body.selection.tableIds) {
        const assignedTables = await client.reservationTableAssignment.findMany({
          where: { reservation_id: body.selection.reservationId, status: "seated" },
          select: { table_id: true }
        });
        const selectedTableIds = [...body.selection.tableIds].sort();
        const seatedTableIds = assignedTables.map(({ table_id }) => table_id).sort();
        selectionMatches = selectedTableIds.length === seatedTableIds.length
          && selectedTableIds.every((tableId, index) => tableId === seatedTableIds[index])
          && selectedTableIds.includes(existing.dining_session.table_id);
      } else {
        selectionMatches = Boolean(await client.reservationTableAssignment.findFirst({
          where: {
            reservation_id: body.selection.reservationId,
            table_id: existing.dining_session.table_id,
            status: "seated"
          },
          select: { id: true }
        }));
      }
      if (!selectionMatches) {
        throw new InventoryError("This order key is already tied to a different table or reservation.", "IDEMPOTENCY_CONFLICT", 409);
      }
      return { order: existing, replayed: true };
    };

    const replay = await findReplay(prisma);
    if (replay) return res.json(replay);

    try {
      const result = await prisma.$transaction(async (tx) => {
        if (body.selection.type !== "session") {
          await lockTablesInStableOrder(tx);
        } else {
          await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM dining_table_sessions WHERE id = ${body.selection.sessionId} FOR UPDATE
          `;
        }

        if (body.selection.type === "reservation") {
          await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM reservations WHERE id = ${body.selection.reservationId} FOR UPDATE
          `;
        }
        const transactionReplay = await findReplay(tx);
        if (transactionReplay) return transactionReplay;

        let sessionId: string;
        let sessionTableId: string;
        if (body.selection.type === "session") {
          const session = await tx.diningTableSession.findUnique({
            where: { id: body.selection.sessionId },
            select: { id: true, status: true, table_id: true }
          });
          if (!session || session.status !== "active") {
            throw new InventoryError("Active dining session not found.", "SESSION_NOT_FOUND", 404);
          }
          sessionId = session.id;
          sessionTableId = session.table_id;
        } else if (body.selection.type === "table") {
          const table = await tx.table.findUnique({ where: { id: body.selection.tableId } });
          if (!table) throw new InventoryError("Table not found.", "TABLE_NOT_FOUND", 404);
          if (table.is_archived || normalizeTableStatus(table.status) !== "available" || table.linked_to_table_id) {
            throw new InventoryError("Choose a live table marked available.", "TABLE_NOT_AVAILABLE", 409);
          }
          const active = await tx.diningTableSession.findFirst({
            where: { table_id: table.id, status: "active" },
            select: { id: true }
          });
          if (active) {
            throw new InventoryError("This table already has an active dining session.", "TABLE_OCCUPIED", 409);
          }
          const combination = await getActiveTableCombination(tx, table.id);
          const session = await tx.diningTableSession.create({
            data: {
              table_id: table.id,
              ...(combination ? {
                table_combination_id: combination.id,
                seat_count_at_start: combination.capacity
              } : {}),
              cashier_id: creatorId
            }
          });
          await tx.table.update({ where: { id: table.id }, data: { status: "occupied" } });
          sessionId = session.id;
          sessionTableId = table.id;
        } else {
          const reservation = await tx.reservation.findUnique({
            where: { id: body.selection.reservationId },
            include: {
              table_assignments: {
                where: { status: "assigned" },
                orderBy: [{ table: { table_number: "asc" } }, { table_id: "asc" }],
                include: {
                  table: {
                    include: {
                      dining_sessions: {
                        where: { status: "active" },
                        take: 1,
                        select: { id: true }
                      }
                    }
                  }
                }
              }
            }
          });
          if (!reservation) {
            throw new InventoryError("Reservation not found.", "BOOKING_NOT_FOUND", 404);
          }
          if (!["confirmed", "approved"].includes(reservation.status)) {
            throw new InventoryError(
              reservation.status === "seated"
                ? "This reservation has already been seated."
                : `This reservation cannot be seated while it is ${reservation.status}.`,
              "BOOKING_NOT_READY_TO_SEAT",
              409
            );
          }
          const today = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Manila",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
          }).format(new Date());
          const reservationDate = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Manila",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
          }).format(reservation.date);
          if (reservationDate !== today) {
            throw new InventoryError(
              "Only today's reservations can be seated from the POS.",
              "BOOKING_NOT_TODAY",
              409
            );
          }
          let assignments = reservation.table_assignments;
          if (body.selection.tableIds) {
            const selectedTableIds = Array.from(new Set(body.selection.tableIds));
            if (selectedTableIds.length !== body.selection.tableIds.length) {
              throw new InventoryError("Select each table only once.", "DUPLICATE_RESERVATION_TABLE", 400);
            }
            const selectedTables = await tx.table.findMany({
              where: { id: { in: selectedTableIds } },
              orderBy: [{ table_number: "asc" }, { id: "asc" }],
              include: {
                dining_sessions: {
                  where: { status: "active" },
                  take: 1,
                  select: { id: true }
                }
              }
            });
            if (selectedTables.length !== selectedTableIds.length) {
              throw new InventoryError("One or more selected tables no longer exist.", "TABLE_NOT_FOUND", 404);
            }
            if (selectedTables.some((table) =>
              table.is_archived
              || normalizeTableStatus(table.status) !== "available"
              || Boolean(table.linked_to_table_id)
              || table.dining_sessions.length > 0
            )) {
              throw new InventoryError("One or more selected tables are occupied or unavailable.", "RESERVATION_TABLE_UNAVAILABLE", 409);
            }
            if (selectedTables.reduce((total, table) => total + table.capacity, 0) < reservation.party_size) {
              throw new InventoryError("The selected tables do not have enough seats for this reservation.", "RESERVATION_TABLE_CAPACITY", 409);
            }
            const today = new Intl.DateTimeFormat("en-CA", {
              timeZone: "Asia/Manila",
              year: "numeric",
              month: "2-digit",
              day: "2-digit"
            }).format(new Date());
            const dayStart = new Date(`${today}T00:00:00+08:00`);
            const nextDayStart = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
            const conflictingAssignment = await tx.reservationTableAssignment.findFirst({
              where: {
                table_id: { in: selectedTableIds },
                reservation_id: { not: reservation.id },
                status: "assigned",
                reservation: {
                  date: { gte: dayStart, lt: nextDayStart },
                  status: { in: ["confirmed", "approved"] }
                }
              },
              select: { id: true }
            });
            if (conflictingAssignment) {
              throw new InventoryError("One or more selected tables are held for another reservation.", "TABLE_RESERVED_FOR_ANOTHER_BOOKING", 409);
            }

            const existingAssignments = await tx.reservationTableAssignment.findMany({
              where: { reservation_id: reservation.id },
              select: { table_id: true, status: true }
            });
            const selectedIds = new Set(selectedTableIds);
            await tx.reservationTableAssignment.updateMany({
              where: {
                reservation_id: reservation.id,
                status: "assigned",
                table_id: { notIn: selectedTableIds }
              },
              data: { status: "released" }
            });
            await tx.reservationTableAssignment.updateMany({
              where: {
                reservation_id: reservation.id,
                status: "released",
                table_id: { in: selectedTableIds }
              },
              data: { status: "assigned" }
            });
            const knownTableIds = new Set(existingAssignments.map(({ table_id }) => table_id));
            await tx.reservationTableAssignment.createMany({
              data: selectedTables
                .filter((table) => !knownTableIds.has(table.id))
                .map((table) => ({
                  reservation_id: reservation.id,
                  table_id: table.id,
                  seat_count: table.capacity,
                  status: "assigned"
                }))
            });
            assignments = await tx.reservationTableAssignment.findMany({
              where: {
                reservation_id: reservation.id,
                status: "assigned",
                table_id: { in: Array.from(selectedIds) }
              },
              orderBy: [{ table: { table_number: "asc" } }, { table_id: "asc" }],
              include: {
                table: {
                  include: {
                    dining_sessions: {
                      where: { status: "active" },
                      take: 1,
                      select: { id: true }
                    }
                  }
                }
              }
            });
          }
          if (assignments.length === 0) {
            throw new InventoryError(
              "This reservation has no active table assignments.",
              "BOOKING_TABLE_ASSIGNMENTS_MISSING",
              409
            );
          }
          const unavailableTables = assignments.filter(({ table }) =>
            table.is_archived ||
            normalizeTableStatus(table.status) !== "available" ||
            Boolean(table.linked_to_table_id) ||
            table.dining_sessions.length > 0
          );
          if (unavailableTables.length > 0) {
            throw new InventoryError(
              "An assigned table is occupied or unavailable. Offer the customer a temporary table.",
              "RESERVATION_TABLE_UNAVAILABLE",
              409
            );
          }

          const [primaryAssignment, ...linkedAssignments] = assignments;
          const combination = await getActiveTableCombination(tx, primaryAssignment.table_id);
          const session = await tx.diningTableSession.create({
            data: {
              table_id: primaryAssignment.table_id,
              ...(combination ? {
                table_combination_id: combination.id,
                seat_count_at_start: combination.capacity
              } : {}),
              cashier_id: creatorId
            }
          });
          await tx.table.update({
            where: { id: primaryAssignment.table_id },
            data: { status: "occupied" }
          });
          for (const assignment of linkedAssignments) {
            await tx.table.update({
              where: { id: assignment.table_id },
              data: {
                status: "unavailable",
                linked_to_table_id: primaryAssignment.table_id,
                unavailable_reason: `Linked to reservation at table ${primaryAssignment.table.table_number}`
              }
            });
          }
          const updatedAssignments = await tx.reservationTableAssignment.updateMany({
            where: { reservation_id: reservation.id, status: "assigned" },
            data: { status: "seated" }
          });
          if (updatedAssignments.count !== assignments.length) {
            throw new InventoryError(
              "The reservation's table assignments changed while seating. Refresh and try again.",
              "RESERVATION_ASSIGNMENTS_CHANGED",
              409
            );
          }
          await tx.reservation.update({
            where: { id: reservation.id },
            data: { status: "seated" }
          });
          await tx.reservationActivity.create({
            data: {
              reservation_id: reservation.id,
              event_type: "status_changed",
              from_status: reservation.status,
              to_status: "seated",
              actor_type: "staff",
              actor_id: creatorId,
              reason: "Guests seated from POS"
            }
          });
          sessionId = session.id;
          sessionTableId = primaryAssignment.table_id;
        }

        const orderBody: z.infer<typeof diningOrderCommitSchema> = {
          idempotencyKey: body.idempotencyKey,
          orderType: body.orderType,
          ...(body.unlimitedRoundId ? { unlimitedRoundId: body.unlimitedRoundId } : {}),
          items: body.items
        };
        if (body.orderType === "unlimited") {
          const activeUnlimited = await tx.unlimitedSession.findFirst({
            where: { dining_session_id: sessionId, status: "active" },
            select: { id: true, pax_count: true }
          });
          if (body.unlimitedSessionId) {
            orderBody.unlimitedSessionId = body.unlimitedSessionId;
          } else if (activeUnlimited) {
            orderBody.unlimitedSessionId = activeUnlimited.id;
          } else {
            const settings = await tx.unlimitedSetting.findFirst();
            if (!settings) {
              throw new InventoryError("Unlimited pricing settings are unavailable.", "UNLIMITED_SETTINGS_MISSING", 503);
            }
            const startedAt = new Date();
            const unlimited = await tx.unlimitedSession.create({
              data: {
                dining_session_id: sessionId,
                table_id: sessionTableId,
                pax_count: body.paxCount!,
                price_per_pax: settings.price_per_person,
                total_paid: 0,
                time_limit_minutes: settings.time_limit_minutes,
                started_at: startedAt,
                first_round_at: null,
                ends_at: new Date(startedAt.getTime() + settings.time_limit_minutes * 60_000),
                status: "active",
                cashier_id: creatorId
              }
            });
            const round = await tx.unlimitedRound.create({
              data: {
                session_id: unlimited.id,
                round_number: 1,
                pax_count: body.paxCount!
              },
              select: { id: true }
            });
            orderBody.unlimitedSessionId = unlimited.id;
            orderBody.unlimitedRoundId = round.id;
          }
        }

        return commitDineInOrder(
          tx,
          sessionId,
          creatorId,
          orderBody,
          orderNumber,
          body.selection.type === "session"
        );
      }, { maxWait: 10_000, timeout: 30_000 });
      return res.status(result.replayed ? 200 : 201).json(result);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const raced = await findReplay(prisma);
        if (raced) return res.json(raced);
      }
      throw error;
    }
  })
);

router.get(
  "/api/pos/kitchen/orders",
  roleGuard(["admin", "cashier", "chef"]),
  asyncRoute(async (_req, res) => {
    const orders = await prisma.diningOrder.findMany({
      where: { status: { in: ["reserved", "prepared", "ready"] } },
      include: {
        dining_session: { include: { table: true } },
        unlimited_session: true,
        items: true
      },
      orderBy: { created_at: "asc" },
      take: 100
    });
    return res.json({ orders });
  })
);

router.patch(
  "/api/pos/kitchen/orders/:id/status",
  roleGuard(["admin", "cashier", "chef"]),
  asyncRoute(async (req, res) => {
    const body = z.object({
      status: z.enum(["prepared", "ready", "released", "cancelled"])
    }).parse(req.body);
    const orderId = z.string().min(1).parse(req.params.id);
    const userId = actorId(req);
    const order = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM dining_orders WHERE id = ${orderId} FOR UPDATE
      `;
      const current = await tx.diningOrder.findUnique({
        where: { id: orderId },
        include: { items: true, ingredient_locks: true, unlimited_session: true }
      });
      if (!current) throw new InventoryError("Kitchen ticket not found.", "ORDER_NOT_FOUND", 404);
      const expected = body.status === "prepared"
        ? "reserved"
        : body.status === "ready"
          ? "prepared"
          : body.status === "released"
            ? "ready"
            : "reserved";
      if (current.status !== expected) {
        throw new InventoryError(`Cannot move this ticket from ${current.status} to ${body.status}.`, "INVALID_ORDER_TRANSITION", 409);
      }

      if (body.status === "cancelled") {
        for (const lock of [...current.ingredient_locks].sort((a, b) => a.raw_material_id.localeCompare(b.raw_material_id))) {
          await lockMaterialForUpdate(tx, lock.raw_material_id);
          const reservedBefore = await getActiveCateringReservationQuantity(tx, lock.raw_material_id);
          await tx.dineInIngredientLock.update({
            where: { id: lock.id },
            data: { is_released: true, released_at: new Date() }
          });
          const reservedAfter = await getActiveCateringReservationQuantity(tx, lock.raw_material_id);
          await recordReservationMovement(tx, {
            raw_material_id: lock.raw_material_id,
            quantity: Number(lock.reserved_quantity),
            unit: lock.unit,
            source_type: "dine-in",
            source_reference: current.order_number,
            action: "Released back",
            reserved_before: reservedBefore,
            reserved_after: reservedAfter,
            actor_id: userId,
            note: "Dine-in kitchen ticket cancelled before preparation"
          });
        }
      }

      if (body.status === "released") {
        for (const lock of [...current.ingredient_locks].sort((a, b) => a.raw_material_id.localeCompare(b.raw_material_id))) {
          await consumeMaterialStock(tx, {
            raw_material_id: lock.raw_material_id,
            quantity: Number(lock.reserved_quantity),
            source_type: "dine-in",
            source_reference: current.order_number,
            actor_id: userId,
            note: `Dine-in ${current.order_type} ticket served`,
            action: "Released",
            releaseReservedQuantity: Number(lock.reserved_quantity)
          });
          await tx.dineInIngredientLock.update({
            where: { id: lock.id },
            data: { is_released: true, released_at: new Date() }
          });
        }
      }
      const now = new Date();
      const updated = await tx.diningOrder.update({
        where: { id: current.id },
        data: {
          status: body.status,
          ...(body.status === "prepared" ? { prepared_at: now } : {}),
          ...(body.status === "ready" ? { ready_at: now } : {}),
          ...(body.status === "released" ? { released_at: now } : {}),
          ...(body.status === "cancelled" ? { cancelled_at: now } : {})
        },
        include: {
          dining_session: { include: { table: true } },
          unlimited_session: true,
          items: { include: { guest: true } }
        }
      });
      return updated;
    });
    return res.json({ order });
  })
);

router.post(
  "/api/pos/dining/sessions/:id/unlimited-sessions",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const body = z.object({
      paxCount: unlimitedPaxCountSchema,
      startTimer: z.boolean().default(true)
    }).parse(req.body);
    const sessionId = z.string().min(1).parse(req.params.id);
    const cashierId = actorId(req);
    const settings = await prisma.unlimitedSetting.findFirst();
    if (!settings) throw new InventoryError("Unlimited pricing settings are unavailable.", "UNLIMITED_SETTINGS_MISSING", 503);
    const unlimited = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM dining_table_sessions WHERE id = ${sessionId} FOR UPDATE
      `;
      const tableSession = await tx.diningTableSession.findUnique({
        where: { id: sessionId },
        include: { table: true }
      });
      if (!tableSession || tableSession.status !== "active") {
        throw new InventoryError("Active dining session not found.", "SESSION_NOT_FOUND", 404);
      }
      const activePackage = await tx.unlimitedSession.findFirst({
        where: { dining_session_id: sessionId, status: "active" },
        include: { rounds: { orderBy: { round_number: "asc" } } }
      });
      if (activePackage) {
        if (!body.startTimer) return activePackage;
        if (activePackage.first_round_at) {
          throw new InventoryError("The current Unlimited timer has already started.", "UNLIMITED_SESSION_ACTIVE", 409);
        }
        const startedAt = new Date();
        const updated = await tx.unlimitedSession.update({
          where: { id: activePackage.id },
          data: {
            started_at: startedAt,
            first_round_at: startedAt,
            ends_at: new Date(startedAt.getTime() + activePackage.time_limit_minutes * 60_000)
          },
          include: { table: true, dining_orders: { include: { items: true } }, extensions: true }
        });
        if (activePackage.rounds.length === 0) {
          await tx.unlimitedRound.create({
            data: {
              session_id: activePackage.id,
              round_number: 1,
              pax_count: activePackage.pax_count
            }
          });
        }
        return updated;
      }
      const startedAt = new Date();
      const endsAt = new Date(startedAt.getTime() + settings.time_limit_minutes * 60_000);
      const created = await tx.unlimitedSession.create({
        data: {
          dining_session_id: sessionId,
          table_id: tableSession.table_id,
          pax_count: body.paxCount,
          price_per_pax: settings.price_per_person,
          total_paid: 0,
          time_limit_minutes: settings.time_limit_minutes,
          started_at: startedAt,
          first_round_at: body.startTimer ? startedAt : null,
          ends_at: endsAt,
          status: "active",
          cashier_id: cashierId
        },
        include: { table: true, dining_orders: { include: { items: true } }, extensions: true }
      });
      await tx.unlimitedRound.create({
        data: {
          session_id: created.id,
          round_number: 1,
          pax_count: body.paxCount
        }
      });
      return created;
    });
    return res.status(201).json({
      unlimited_session: unlimited,
      package_amount_due_after_dining: money(unlimited.pax_count * unlimited.price_per_pax)
    });
  })
);

router.post(
  "/api/pos/dining/unlimited-sessions/:id/rounds",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const body = unlimitedRoundGuestCountSchema.parse(req.body);
    const unlimitedId = z.string().min(1).parse(req.params.id);
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM unlimited_sessions WHERE id = ${unlimitedId} FOR UPDATE
      `;
      const session = await tx.unlimitedSession.findUnique({
        where: { id: unlimitedId },
        include: { rounds: { orderBy: { round_number: "asc" } } }
      });
      if (!session || session.status !== "active" || !session.dining_session_id) {
        throw new InventoryError("Active table Unlimited session not found.", "UNLIMITED_SESSION_NOT_FOUND", 404);
      }
      if (session.pax_count + body.additionalGuests > 100) {
        throw new InventoryError("Unlimited headcount cannot exceed 100 guests.", "UNLIMITED_HEADCOUNT_LIMIT", 400);
      }
      if (session.first_round_at && session.ends_at.getTime() <= Date.now()) {
        throw new InventoryError("The Unlimited timer has expired.", "UNLIMITED_SESSION_EXPIRED", 409);
      }
      let rounds = session.rounds;
      if (rounds.length === 0) {
        rounds = [await tx.unlimitedRound.create({
          data: {
            session_id: session.id,
            round_number: 1,
            pax_count: session.pax_count
          }
        })];
      }
      const round = await tx.unlimitedRound.create({
        data: {
          session_id: session.id,
          round_number: (rounds[rounds.length - 1]?.round_number ?? 0) + 1,
          pax_count: body.additionalGuests
        }
      });
      const updatedSession = await tx.unlimitedSession.update({
        where: { id: session.id },
        data: { pax_count: { increment: body.additionalGuests } },
        include: { rounds: { orderBy: { round_number: "asc" } } }
      });
      return { round, unlimited_session: updatedSession };
    });
    return res.status(201).json(result);
  })
);

router.patch(
  "/api/pos/dining/unlimited-sessions/:id/rounds/:roundId/guests",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const body = unlimitedRoundGuestCountSchema.parse(req.body);
    const unlimitedId = z.string().min(1).parse(req.params.id);
    const roundId = z.string().min(1).parse(req.params.roundId);
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM unlimited_sessions WHERE id = ${unlimitedId} FOR UPDATE
      `;
      const session = await tx.unlimitedSession.findUnique({
        where: { id: unlimitedId },
        include: { rounds: { orderBy: { round_number: "asc" } } }
      });
      if (!session || session.status !== "active" || !session.dining_session_id) {
        throw new InventoryError("Active table Unlimited session not found.", "UNLIMITED_SESSION_NOT_FOUND", 404);
      }
      if (session.first_round_at && session.ends_at.getTime() <= Date.now()) {
        throw new InventoryError("The Unlimited timer has expired.", "UNLIMITED_SESSION_EXPIRED", 409);
      }
      const round = session.rounds.find((item) => item.id === roundId);
      if (!round) {
        throw new InventoryError("The selected Unlimited round does not belong to this package.", "UNLIMITED_ROUND_NOT_FOUND", 404);
      }
      if (round.round_number === 1) {
        throw new InventoryError("The first Unlimited round must have at least one guest.", "UNLIMITED_FIRST_ROUND_GUESTS_REQUIRED", 400);
      }
      const currentGuestCount = round.pax_count ?? 0;
      const nextSessionGuestCount = session.pax_count + body.additionalGuests - currentGuestCount;
      if (nextSessionGuestCount < 1 || nextSessionGuestCount > 100) {
        throw new InventoryError("Unlimited headcount must remain between 1 and 100 guests.", "UNLIMITED_HEADCOUNT_LIMIT", 400);
      }
      const updatedRound = await tx.unlimitedRound.update({
        where: { id: round.id },
        data: { pax_count: body.additionalGuests }
      });
      const updatedSession = await tx.unlimitedSession.update({
        where: { id: session.id },
        data: { pax_count: nextSessionGuestCount },
        include: { rounds: { orderBy: { round_number: "asc" } } }
      });
      return { round: updatedRound, unlimited_session: updatedSession };
    });
    return res.json(result);
  })
);

router.post(
  "/api/pos/dining/unlimited-sessions/:id/extend",
  roleGuard(ROLES.CASHIER),
  asyncRoute(async (req, res) => {
    const unlimitedId = z.string().min(1).parse(req.params.id);
    const approvedBy = actorId(req);
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM unlimited_sessions WHERE id = ${unlimitedId} FOR UPDATE
      `;
      const session = await tx.unlimitedSession.findUnique({ where: { id: unlimitedId } });
      if (!session || session.status !== "active" || !session.dining_session_id) {
        throw new InventoryError("Active table Unlimited session not found.", "UNLIMITED_SESSION_NOT_FOUND", 404);
      }
      const settings = await tx.unlimitedSetting.findFirst();
      if (!settings) throw new InventoryError("Unlimited pricing settings are unavailable.", "UNLIMITED_SETTINGS_MISSING", 503);
      const now = new Date();
      const extensionMinutes = settings.extension_minutes;
      const nextEnd = new Date(Math.max(session.ends_at.getTime(), now.getTime()) + extensionMinutes * 60_000);
      const [extension, updated] = await Promise.all([
        tx.unlimitedExtension.create({
          data: {
            unlimited_session_id: session.id,
            minutes: extensionMinutes,
            approved_by: approvedBy
          }
        }),
        tx.unlimitedSession.update({
          where: { id: session.id },
          data: { ends_at: nextEnd },
          include: { table: true, extensions: { orderBy: { created_at: "asc" } } }
        })
      ]);
      return { extension, session: updated };
    });
    return res.json(result);
  })
);

router.post(
  "/api/pos/dining/unlimited-sessions/:id/end",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const body = z.object({
      leftovers: z.array(z.object({
        productId: z.string().min(1),
        quantity: z.coerce.number().int().positive()
      })).default([])
    }).parse(req.body);
    const unlimitedId = z.string().min(1).parse(req.params.id);
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM unlimited_sessions WHERE id = ${unlimitedId} FOR UPDATE
      `;
      const session = await tx.unlimitedSession.findUnique({
        where: { id: unlimitedId },
        include: {
          dining_orders: {
            where: { order_type: "unlimited", status: { in: ["committed", "released"] } },
            include: { items: true }
          }
        }
      });
      if (!session || session.status !== "active" || !session.dining_session_id) {
        throw new InventoryError("Active table Unlimited session not found.", "UNLIMITED_SESSION_NOT_FOUND", 404);
      }
      const orderedByProduct = new Map<string, number>();
      for (const order of session.dining_orders) {
        for (const item of order.items) {
          if (item.selling_product_id) {
            orderedByProduct.set(item.selling_product_id, (orderedByProduct.get(item.selling_product_id) ?? 0) + item.quantity);
          }
        }
      }
      const requestedLeftovers = new Map<string, number>();
      for (const leftover of body.leftovers) {
        requestedLeftovers.set(
          leftover.productId,
          (requestedLeftovers.get(leftover.productId) ?? 0) + leftover.quantity
        );
      }
      for (const [productId, quantity] of requestedLeftovers) {
        if (quantity > (orderedByProduct.get(productId) ?? 0)) {
          throw new InventoryError("Leftovers cannot exceed the quantity served under Unlimited.", "INVALID_LEFTOVER_QUANTITY", 400);
        }
      }
      const settings = await tx.unlimitedSetting.findFirst();
      if (!settings) throw new InventoryError("Unlimited pricing settings are unavailable.", "UNLIMITED_SETTINGS_MISSING", 503);
      const products = await tx.sellingProduct.findMany({
        where: { id: { in: body.leftovers.map((item) => item.productId) } },
        select: { id: true, price: true }
      });
      const productById = new Map(products.map((product) => [product.id, product]));
      await tx.unlimitedLeftoverItem.createMany({
        data: body.leftovers.map((item) => {
          const product = productById.get(item.productId);
          if (!product) throw new InventoryError("A leftover product was not found.", "PRODUCT_NOT_FOUND", 409);
          return {
            session_id: session.id,
            selling_product_id: item.productId,
            quantity: item.quantity,
            charge_amount: money(
              Number(product.price) * item.quantity * settings.leftover_charge_percent / 100
            )
          };
        })
      });
      return tx.unlimitedSession.update({
        where: { id: session.id },
        data: { status: "completed" },
        include: { leftover_items: { include: { selling_product: true } }, extensions: true }
      });
    });
    return res.json({ unlimited_session: result });
  })
);

router.get(
  "/api/pos/dining/sessions/:id/checkout-preview",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const headcount = checkoutHeadcountSchema.parse(req.query);
    const session = await getDiningSession(prisma, z.string().min(1).parse(req.params.id));
    if (!session || session.status !== "active") {
      throw new InventoryError("Active dining session not found.", "SESSION_NOT_FOUND", 404);
    }
    const totals = await buildCheckout(session, headcount);
    return res.json({
      session_id: session.id,
      table_number: getCommittedTableNumberSnapshot(session) ?? session.table.table_number,
      guest_count: totals.guestCount,
      a_la_carte_lines: totals.aLaCarteItems.map((item) => ({
        name: item.name_snapshot,
        quantity: item.quantity,
        unit_price: Number(item.unit_price),
        total_price: Number(item.total_price)
      })),
      unlimited_order_lines: totals.unlimitedOrderItems.map((item) => ({
        name: item.name_snapshot,
        quantity: item.quantity,
        unit_price: Number(item.unit_price),
        total_price: Number(item.total_price)
      })),
      unlimited_lines: totals.unlimitedPackages.map((item) => ({
        name: item.name,
        quantity: item.covers,
        unit_price: item.price_per_cover,
        total_price: item.total
      })),
      leftover_lines: totals.leftoverLines,
      subtotal: totals.subtotal,
      unlimited_amount: totals.unlimitedAmount,
      leftover_amount: totals.leftoverAmount,
      discount_base_snapshot: totals.discountBaseSnapshot,
      discount_rate_snapshot: totals.discountRateSnapshot,
      discounted_guest_count: totals.discountedGuestCount,
      discount_amount: totals.discountAmount,
      total: totals.total
    });
  })
);

router.post(
  "/api/pos/dining/sessions/:id/bill-printed",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const body = billPrintedBodySchema.parse(req.body);
    const sessionId = z.string().min(1).parse(req.params.id);
    const session = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM dining_table_sessions WHERE id = ${sessionId} FOR UPDATE
      `;
      const current = await getDiningSession(tx, sessionId);
      if (!current || current.status !== "active") {
        throw new InventoryError("Active dining session not found.", "SESSION_NOT_FOUND", 404);
      }
      const totals = await buildCheckout(current, body);
      if (Math.round(totals.total * 100) !== Math.round(body.billTotal * 100)) {
        throw new InventoryError("The bill changed while it was printing. Refresh and print the bill again.", "BILL_CHANGED", 409);
      }
      if (
        current.bill_printed_at
        && current.bill_printed_guest_count === body.guestCount
        && current.bill_printed_senior_pwd_count === body.seniorPwdCount
      ) {
        return current;
      }
      return tx.diningTableSession.update({
        where: { id: sessionId },
        data: {
          bill_printed_at: new Date(),
          bill_printed_guest_count: body.guestCount,
          bill_printed_senior_pwd_count: body.seniorPwdCount
        }
      });
    });
    return res.json({ session });
  })
);

router.get(
  "/api/pos/dining/sessions/:id/checkout-result",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const sessionId = z.string().min(1).parse(req.params.id);
    const transaction = await prisma.posTransaction.findUnique({
      where: { dining_session_id: sessionId },
      include: {
        items: { include: { selling_product: true } },
        charges: true,
        cashier: { select: { id: true, name: true } },
        dining_session: { include: { table: true, guests: true } }
      }
    });
    if (!transaction) {
      throw new InventoryError("Completed table checkout not found.", "CHECKOUT_NOT_FOUND", 404);
    }
    return res.json({ transaction, replayed: true });
  })
);

router.post(
  "/api/pos/dining/sessions/:id/checkout",
  roleGuard(["admin", "cashier"]),
  asyncRoute(async (req, res) => {
    const body = checkoutBodySchema.parse(req.body);
    const sessionId = z.string().min(1).parse(req.params.id);
    const cashierId = actorId(req);
    const transactionNumber = makeReference("POS");
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM dining_table_sessions WHERE id = ${sessionId} FOR UPDATE
      `;
      await lockTablesInStableOrder(tx);
      const existingTransaction = await tx.posTransaction.findUnique({
        where: { dining_session_id: sessionId },
        include: {
          items: { include: { selling_product: true } },
          charges: true,
          cashier: { select: { id: true, name: true } },
          dining_session: { include: { table: true, guests: true } }
        }
      });
      if (existingTransaction) {
        return { transaction: existingTransaction, totals: null, replayed: true };
      }
      const session = await getDiningSession(tx, sessionId);
      if (!session || session.status !== "active") {
        throw new InventoryError("Active dining session not found.", "SESSION_NOT_FOUND", 404);
      }
      const totals = await buildCheckout(session, body);
      if (body.paymentMethod === "cash" && Number(body.cashReceived ?? 0) < totals.total) {
        throw new InventoryError("Cash received must be at least the amount due.", "INSUFFICIENT_CASH", 400);
      }
      const received = body.paymentMethod === "cash" ? Number(body.cashReceived ?? 0) : null;
      const tableIdsSnapshot = Array.from(new Set([
        session.table_id,
        ...session.table.linked_tables.map((table) => table.id),
        ...(session.table_combination?.members.map((member) => member.table_id) ?? [])
      ]));
      const transaction = await tx.posTransaction.create({
        data: {
          transaction_number: transactionNumber,
          customer_name: null,
          dining_session_id: session.id,
          table_number_snapshot: getCommittedTableNumberSnapshot(session),
          table_ids_snapshot: tableIdsSnapshot,
          transaction_type: "dine_in",
          subtotal: totals.subtotal,
          tax: 0,
          unlimited_amount: totals.unlimitedAmount,
          leftover_amount: totals.leftoverAmount,
          discount_amount: totals.discountAmount,
          discount_base_snapshot: totals.discountBaseSnapshot,
          discount_rate_snapshot: totals.discountRateSnapshot,
          guest_count: totals.guestCount,
          discount_guest_count: totals.discountedGuestCount,
          total: totals.total,
          payment_method: body.paymentMethod,
          cash_received: received,
          change_due: received === null ? null : money(received - totals.total),
          status: "paid",
          cashier_id: cashierId,
          items: {
            create: [...totals.aLaCarteItems, ...totals.unlimitedOrderItems].map((item) => ({
              selling_product_id: item.selling_product_id!,
              name_snapshot: item.name_snapshot,
              quantity: item.quantity,
              unit_price: Number(item.unit_price),
              total_price: Number(item.total_price)
            }))
          },
          charges: {
            create: keepPositiveQuantityLines([
              ...totals.unlimitedPackages.map((item) => ({
                line_type: "unlimited_package",
                name_snapshot: `${item.name} - ${item.covers} covers`,
                quantity: item.covers,
                unit_price: item.price_per_cover,
                total_price: item.total
              })),
              ...totals.leftoverLines.map((item) => ({
                line_type: "unlimited_leftover",
                name_snapshot: item.name,
                quantity: item.quantity,
                unit_price: money(item.total / item.quantity),
                total_price: item.total
              }))
            ])
          }
        },
        include: {
          items: { include: { selling_product: true } },
          charges: true,
          cashier: { select: { id: true, name: true } },
          dining_session: { include: { table: true, guests: true } }
        }
      });
      await tx.diningTableSession.update({
        where: { id: session.id },
        data: { status: "closed", closed_at: new Date() }
      });
      if (session.table_combination_id) {
        await tx.tableCombination.updateMany({
          where: { id: session.table_combination_id, status: "active" },
          data: { status: "completed" }
        });
      }
      await tx.table.update({
        where: { id: session.table_id },
        data: session.table.is_temporary
          ? {
              status: "unavailable",
              is_archived: true,
              archived_at: new Date(),
              linked_to_table_id: null,
              unavailable_reason: null
            }
          : { status: "available", unavailable_reason: null }
      });
      await tx.table.updateMany({
        where: { linked_to_table_id: session.table_id, is_archived: false },
        data: { status: "available", linked_to_table_id: null, unavailable_reason: null }
      });
      const seatedReservations = await tx.reservationTableAssignment.findMany({
        where: {
          table_id: { in: tableIdsSnapshot },
          status: "seated",
          reservation: {
            status: { in: ["seated", "preparing", "in_progress", "pending_final_payment"] }
          }
        },
        select: { reservation_id: true, reservation: { select: { status: true } } }
      });
      const completedReservationIds = Array.from(new Set(seatedReservations.map(({ reservation_id }) => reservation_id)));
      if (completedReservationIds.length > 0) {
        await tx.reservation.updateMany({
          where: { id: { in: completedReservationIds } },
          data: { status: "completed" }
        });
        await tx.reservationTableAssignment.updateMany({
          where: { reservation_id: { in: completedReservationIds }, status: "seated" },
          data: { status: "completed" }
        });
        await tx.reservationActivity.createMany({
          data: Array.from(new Map(seatedReservations.map((entry) => [
            entry.reservation_id,
            entry.reservation.status
          ])).entries()).map(([reservation_id, from_status]) => ({
            reservation_id,
            event_type: "status_changed",
            from_status,
            to_status: "completed",
            actor_type: "staff",
            actor_id: cashierId,
            reason: "Table bill completed"
          }))
        });
      }
      for (const unlimited of session.unlimited_sessions.filter((item) => item.status === "completed")) {
        const packageAmount = unlimited.pax_count * Number(unlimited.price_per_pax);
        await tx.unlimitedSession.update({
          where: { id: unlimited.id },
          data: { total_paid: money(packageAmount) }
        });
      }
      return { transaction, totals, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
    return res.status(result.replayed ? 200 : 201).json(result);
  })
);

export default router;
