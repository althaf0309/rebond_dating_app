-- Prices an owner changed on the dashboard; items without a row sell at the catalog default.
CREATE TABLE "prices" (
    "sku" TEXT NOT NULL,
    "price_inr" INTEGER NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID NOT NULL,

    CONSTRAINT "prices_pkey" PRIMARY KEY ("sku"),
    CONSTRAINT "prices_price_inr_check" CHECK ("price_inr" BETWEEN 1 AND 100000)
);
