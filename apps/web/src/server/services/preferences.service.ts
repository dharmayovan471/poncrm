import { eq } from 'drizzle-orm';
import { db, platformUsers, users } from '../db';
import type { ActorType } from '@pon/shared';
import { DEFAULT_PREFERENCES, type UpdatePreferencesInput, type UserPreferences } from '@pon/shared';
import { NotFoundError } from '@/lib/http';

export async function getPreferences(actorType: ActorType, userId: string): Promise<UserPreferences> {
  if (actorType === 'SUPER_ADMIN') {
    const admin = await db.query.platformUsers.findFirst({ where: eq(platformUsers.id, userId) });
    if (!admin) throw new NotFoundError('Account');
    return admin.preferences;
  }
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) throw new NotFoundError('Account');
  return user.preferences;
}

export async function updatePreferences(actorType: ActorType, userId: string, partial: UpdatePreferencesInput): Promise<UserPreferences> {
  if (actorType === 'SUPER_ADMIN') {
    const admin = await db.query.platformUsers.findFirst({ where: eq(platformUsers.id, userId) });
    if (!admin) throw new NotFoundError('Account');
    const merged: UserPreferences = { ...(admin.preferences ?? DEFAULT_PREFERENCES), ...partial };
    await db.update(platformUsers).set({ preferences: merged }).where(eq(platformUsers.id, userId));
    return merged;
  }

  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) throw new NotFoundError('Account');
  const merged: UserPreferences = { ...(user.preferences ?? DEFAULT_PREFERENCES), ...partial };
  await db.update(users).set({ preferences: merged }).where(eq(users.id, userId));
  return merged;
}
