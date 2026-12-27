/**
 * The one account that signs in with a password, for Apple's reviewer, who can't read
 * an emailed code. The password is only in Supabase and App Store Connect.
 * supabase/demo/reset-demo.sql sets up what the account sees.
 */
const DEMO_EMAIL = 'reviewer@tacetplans.com';

export const isDemoEmail = (email: string) => email.trim().toLowerCase() === DEMO_EMAIL;
