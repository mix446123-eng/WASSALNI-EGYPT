import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

// Public client configuration. The publishable key is designed for client apps;
// database access is protected by Supabase Auth and Row Level Security.
const url = 'https://rdqbgnxbohcdvmjxvgqy.supabase.co';
const anonKey = 'sb_publishable_w8rswfAER89xp1QwaCz8yw_s9tf6uz1';

export const isBackendConfigured = Boolean(url && anonKey);
export const supabase = createClient(url, anonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
