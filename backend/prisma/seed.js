/* eslint-disable no-console */
/**
 * Idempotent development database seed for ServiceFlow.
 *
 * Required by the assessment: seeded test accounts for both roles.
 * Also creates a few sample requests (disable with SEED_SAMPLE_REQUESTS=false).
 *
 * Safety: demo seeding is only allowed when NODE_ENV=development. The script
 * refuses to run in production/test/unknown environments, and credentials are
 * never written to stdout/stderr (see README.md for local demo accounts).
 *
 * Demo credentials can be overridden via env:
 *   SEED_CUSTOMER_PASSWORD, SEED_PROVIDER_PASSWORD
 */
const NODE_ENV = process.env.NODE_ENV || '';
if (NODE_ENV !== 'development') {
  console.error(
    `[seed] Refusing to run demo seed: NODE_ENV must be "development" (received "${NODE_ENV || 'unset'}"). ` +
      'Demo accounts are for local development only; production accounts must be provisioned separately.',
  );
  process.exit(1);
}

const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

const DEMO_CUSTOMER_EMAIL = (process.env.SEED_CUSTOMER_EMAIL || 'customer@demo.test').toLowerCase();
const DEMO_PROVIDER_EMAILS = (
  process.env.SEED_PROVIDER_EMAILS || 'provider1@demo.test,provider2@demo.test,provider3@demo.test'
)
  .split(',')
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);

const DEMO_CUSTOMER_PASSWORD = process.env.SEED_CUSTOMER_PASSWORD || 'Customer@123!';
const DEMO_PROVIDER_PASSWORD = process.env.SEED_PROVIDER_PASSWORD || 'Provider@123!';

const SAMPLE_REQUESTS = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    reference: 'SR-1000A1',
    pickupLatitude: 30.06,
    pickupLongitude: 31.22,
    pickupLabel: 'Zamalek, Cairo',
    destinationLatitude: 29.96,
    destinationLongitude: 31.26,
    destinationLabel: 'Maadi, Cairo',
    notes: 'Two sealed boxes. Please call on arrival at the pickup gate.',
    status: 'PENDING',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    reference: 'SR-1000A2',
    pickupLatitude: 30.008,
    pickupLongitude: 31.49,
    pickupLabel: 'New Cairo - 5th Settlement',
    destinationLatitude: 30.091,
    destinationLongitude: 31.322,
    destinationLabel: 'Heliopolis, Cairo',
    notes: 'Fragile electronics. Handle with care.',
    status: 'PENDING',
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    reference: 'SR-1000A3',
    pickupLatitude: 30.0444,
    pickupLongitude: 31.2357,
    pickupLabel: 'Downtown Cairo - Tahrir',
    destinationLatitude: 30.0131,
    destinationLongitude: 31.2089,
    destinationLabel: 'Dokki, Giza',
    notes: 'Completed demo request for history.',
    status: 'COMPLETED',
    assignedProviderEmail: DEMO_PROVIDER_EMAILS[0] || 'provider1@demo.test',
  },
];

function daysAgo(days, extraMinutes = 0) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000 + extraMinutes * 60 * 1000);
}

async function seedUser({ email, passwordHash, fullName, role, availability, latitude, longitude }) {
  return prisma.user.upsert({
    where: { email },
    // Never overwrite a demo user's current state (availability/location/password) on restart.
    update: {},
    create: {
      email,
      passwordHash,
      fullName,
      role,
      availability,
      currentLatitude: latitude ?? null,
      currentLongitude: longitude ?? null,
    },
  });
}

async function main() {
  console.log('Seeding ServiceFlow demo data...');

  const customerHash = bcrypt.hashSync(DEMO_CUSTOMER_PASSWORD, 12);
  const providerHash = bcrypt.hashSync(DEMO_PROVIDER_PASSWORD, 12);

  const customer = await seedUser({
    email: DEMO_CUSTOMER_EMAIL,
    passwordHash: customerHash,
    fullName: 'Mariam Hassan',
    role: 'CUSTOMER',
    availability: 'UNAVAILABLE',
  });

  const providerSeeds = [
    {
      email: DEMO_PROVIDER_EMAILS[0] || 'provider1@demo.test',
      fullName: 'Omar Khaled',
      availability: 'AVAILABLE',
      latitude: 30.0444,
      longitude: 31.2357,
    },
    {
      email: DEMO_PROVIDER_EMAILS[1] || 'provider2@demo.test',
      fullName: 'Sara Nabil',
      availability: 'AVAILABLE',
      latitude: 30.0131,
      longitude: 31.2089,
    },
    {
      email: DEMO_PROVIDER_EMAILS[2] || 'provider3@demo.test',
      fullName: 'Youssef Adel',
      availability: 'UNAVAILABLE',
      latitude: 30.108,
      longitude: 31.31,
    },
  ];

  const providers = [];
  for (const provider of providerSeeds) {
    providers.push(
      await seedUser({
        email: provider.email,
        passwordHash: providerHash,
        fullName: provider.fullName,
        role: 'PROVIDER',
        availability: provider.availability,
        latitude: provider.latitude,
        longitude: provider.longitude,
      }),
    );
  }

  if (String(process.env.SEED_SAMPLE_REQUESTS ?? 'true').toLowerCase() !== 'false') {
    for (const sample of SAMPLE_REQUESTS) {
      const existing = await prisma.serviceRequest.findUnique({ where: { id: sample.id } });
      if (existing) continue;

      const now = new Date();
      const base = {
        id: sample.id,
        reference: sample.reference,
        customerId: customer.id,
        pickupLatitude: sample.pickupLatitude,
        pickupLongitude: sample.pickupLongitude,
        pickupLabel: sample.pickupLabel,
        destinationLatitude: sample.destinationLatitude,
        destinationLongitude: sample.destinationLongitude,
        destinationLabel: sample.destinationLabel,
        notes: sample.notes,
      };

      if (sample.status === 'COMPLETED') {
        const provider =
          providers.find((candidate) => candidate.email === sample.assignedProviderEmail) || providers[0];
        const createdAt = daysAgo(3);
        const acceptedAt = daysAgo(3, 25);
        const completedAt = daysAgo(3, 70);
        await prisma.serviceRequest.create({
          data: {
            ...base,
            status: 'COMPLETED',
            assignedProviderId: provider.id,
            acceptedAt,
            completedAt,
            cancelledAt: null,
            version: 2,
            createdAt,
            updatedAt: completedAt,
          },
        });
      } else {
        await prisma.serviceRequest.create({
          data: {
            ...base,
            status: 'PENDING',
            createdAt: now,
            updatedAt: now,
          },
        });
      }
    }
  }

  console.log(
    'Seed complete. Demo accounts are ready; credentials are never printed to logs (see README.md for local demo accounts).',
  );
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
