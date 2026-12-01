import Constants from 'expo-constants';
const extra = Constants.expoConfig?.extra || {};
export const API_BASE = process.env.EXPO_PUBLIC_API_BASE || extra.apiBase || 'https://loudentify.app';
/** The name of the server this build talks to, e.g. "loudentify.app". Used to tell a test build from the real one. */
export const API_HOST = String(API_BASE).replace(/^[a-z]+:\/\//i, '').split(/[/:?#]/)[0].toLowerCase();
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || extra.supabaseUrl;
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || extra.supabaseAnonKey;
