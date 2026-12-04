import { restoreWestAccount, westAccountSnapshot } from '../westAccount';

export interface UserProfile {
  displayName: string;
  givenName: string;
  photoUrl: string;
  email: string;
}

export async function getProfile(): Promise<UserProfile | null> {
  await restoreWestAccount();
  const account = westAccountSnapshot();
  if (!account.connected) return null;
  return { displayName: account.name, givenName: account.name.split(' ')[0] || '', photoUrl: account.photo || '', email: account.email || '' };
}
