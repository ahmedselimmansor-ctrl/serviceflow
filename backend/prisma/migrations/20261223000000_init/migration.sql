-- ServiceFlow initial schema
-- PostgreSQL is the source of truth for assignment and lifecycle invariants.

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('CUSTOMER', 'PROVIDER');

-- CreateEnum
CREATE TYPE "AvailabilityStatus" AS ENUM ('AVAILABLE', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('PENDING', 'ACCEPTED', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "full_name" VARCHAR(120) NOT NULL,
    "role" "Role" NOT NULL,
    "availability" "AvailabilityStatus" NOT NULL DEFAULT 'UNAVAILABLE',
    "current_latitude" DOUBLE PRECISION,
    "current_longitude" DOUBLE PRECISION,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "users_provider_location_pair" CHECK (
        ("role" = 'PROVIDER' AND (
            ("current_latitude" IS NULL AND "current_longitude" IS NULL)
            OR ("current_latitude" IS NOT NULL AND "current_longitude" IS NOT NULL)
        ))
        OR ("role" = 'CUSTOMER' AND "current_latitude" IS NULL AND "current_longitude" IS NULL)
    ),
    CONSTRAINT "users_provider_coordinates_valid" CHECK (
        ("current_latitude" IS NULL OR ("current_latitude" >= -90 AND "current_latitude" <= 90))
        AND ("current_longitude" IS NULL OR ("current_longitude" >= -180 AND "current_longitude" <= 180))
    ),
    CONSTRAINT "users_customer_not_available" CHECK (
        "role" = 'PROVIDER' OR "availability" = 'UNAVAILABLE'
    ),
    CONSTRAINT "users_email_lowercase" CHECK ("email" = lower("email"))
);

-- CreateTable
CREATE TABLE "service_requests" (
    "id" UUID NOT NULL,
    "reference" VARCHAR(24) NOT NULL,
    "customer_id" UUID NOT NULL,
    "assigned_provider_id" UUID,
    "pickup_latitude" DOUBLE PRECISION NOT NULL,
    "pickup_longitude" DOUBLE PRECISION NOT NULL,
    "pickup_label" VARCHAR(160),
    "destination_latitude" DOUBLE PRECISION NOT NULL,
    "destination_longitude" DOUBLE PRECISION NOT NULL,
    "destination_label" VARCHAR(160),
    "notes" VARCHAR(500),
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "accepted_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "service_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "service_requests_coordinates_valid" CHECK (
        "pickup_latitude" >= -90 AND "pickup_latitude" <= 90
        AND "pickup_longitude" >= -180 AND "pickup_longitude" <= 180
        AND "destination_latitude" >= -90 AND "destination_latitude" <= 90
        AND "destination_longitude" >= -180 AND "destination_longitude" <= 180
    ),
    CONSTRAINT "service_requests_distinct_endpoints" CHECK (
        "pickup_latitude" <> "destination_latitude"
        OR "pickup_longitude" <> "destination_longitude"
    ),
    CONSTRAINT "service_requests_assignment_integrity" CHECK (
        (
            "status" = 'PENDING'
            AND "assigned_provider_id" IS NULL
            AND "accepted_at" IS NULL
            AND "completed_at" IS NULL
            AND "cancelled_at" IS NULL
        )
        OR (
            "status" = 'ACCEPTED'
            AND "assigned_provider_id" IS NOT NULL
            AND "assigned_provider_id" <> "customer_id"
            AND "accepted_at" IS NOT NULL
            AND "completed_at" IS NULL
            AND "cancelled_at" IS NULL
        )
        OR (
            "status" = 'COMPLETED'
            AND "assigned_provider_id" IS NOT NULL
            AND "assigned_provider_id" <> "customer_id"
            AND "accepted_at" IS NOT NULL
            AND "completed_at" IS NOT NULL
            AND "completed_at" >= "accepted_at"
            AND "cancelled_at" IS NULL
        )
        OR (
            "status" = 'CANCELLED'
            AND "assigned_provider_id" IS NULL
            AND "accepted_at" IS NULL
            AND "completed_at" IS NULL
            AND "cancelled_at" IS NOT NULL
        )
    ),
    CONSTRAINT "service_requests_version_non_negative" CHECK ("version" >= 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_role_availability_idx" ON "users"("role", "availability");

-- CreateIndex
CREATE UNIQUE INDEX "service_requests_reference_key" ON "service_requests"("reference");

-- CreateIndex
CREATE INDEX "service_requests_customer_id_created_at_idx" ON "service_requests"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "service_requests_assigned_provider_id_status_idx" ON "service_requests"("assigned_provider_id", "status");

-- CreateIndex
CREATE INDEX "service_requests_status_created_at_idx" ON "service_requests"("status", "created_at");

-- Database-level guarantee: a provider can hold at most ONE active (ACCEPTED) request.
-- COMPLETED requests are not active and therefore do not consume this slot.
CREATE UNIQUE INDEX "service_requests_one_active_per_provider_idx"
    ON "service_requests"("assigned_provider_id")
    WHERE "status" = 'ACCEPTED';

-- AddForeignKey
ALTER TABLE "service_requests"
    ADD CONSTRAINT "service_requests_customer_id_fkey"
    FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_requests"
    ADD CONSTRAINT "service_requests_assigned_provider_id_fkey"
    FOREIGN KEY ("assigned_provider_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
