import 'expo-sqlite/localStorage/install';

const KEY = 'pending-invite';

// An invite opened before sign-in, kept until the person has joined or declined.
export const savePendingInvite = (code: string) => localStorage.setItem(KEY, code);
export const getPendingInvite = () => localStorage.getItem(KEY);
export const clearPendingInvite = () => localStorage.removeItem(KEY);
