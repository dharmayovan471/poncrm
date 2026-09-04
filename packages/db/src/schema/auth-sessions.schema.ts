import { boolean, index, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id'),
    platformUserId: uuid('platform_user_id'),
    tokenHash: varchar('token_hash', { length: 255 }).notNull().unique(),
    familyId: uuid('family_id').notNull(),
    ipAddress: varchar('ip_address', { length: 45 }),
    userAgent: varchar('user_agent', { length: 1000 }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    replacedByTokenId: uuid('replaced_by_token_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('refresh_tokens_family_id_idx').on(table.familyId),
    index('refresh_tokens_user_id_idx').on(table.userId),
    index('refresh_tokens_platform_user_id_idx').on(table.platformUserId),
  ],
);

export const loginActivity = pgTable(
  'login_activity',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id'),
    platformUserId: uuid('platform_user_id'),
    tenantId: uuid('tenant_id'),
    emailAttempted: varchar('email_attempted', { length: 255 }).notNull(),
    success: boolean('success').notNull(),
    failureReason: varchar('failure_reason', { length: 100 }),
    ipAddress: varchar('ip_address', { length: 45 }),
    userAgent: varchar('user_agent', { length: 1000 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('login_activity_email_created_idx').on(table.emailAttempted, table.createdAt),
    index('login_activity_user_id_idx').on(table.userId),
  ],
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id'),
    platformUserId: uuid('platform_user_id'),
    tokenHash: varchar('token_hash', { length: 255 }).notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
);
