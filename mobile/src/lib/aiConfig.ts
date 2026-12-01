import * as SecureStore from 'expo-secure-store';

/**
 * Local AI settings, mirroring the web's `pcl-ai-config-v1` shape so both
 * clients send the same BYOK fields to /study-plan/generate/.
 *
 * Persisted with expo-secure-store - the same Expo Go module that already
 * holds this app's JWT pair - so it works in Expo Go AND in dev builds.
 * (@react-native-async-storage/async-storage is a dev-client-only native
 * module and throws "Native module is null" inside Expo Go.)
 *
 * Deliberately non-secret: provider, an optional custom endpoint, and the
 * chosen model. The API key lives only on the server (encrypted); it is
 * never written to device storage, logs, or responses.
 */
const STORAGE_KEY = 'pcl-ai-config-v1';

export interface AiLocalConfig {
  provider: string;
  endpoint: string;
  model: string;
}

export const EMPTY_AI_CONFIG: AiLocalConfig = { provider: '', endpoint: '', model: '' };

export async function loadAiConfig(): Promise<AiLocalConfig> {
  try {
    const raw = await SecureStore.getItemAsync(STORAGE_KEY);
    if (!raw) {
      return EMPTY_AI_CONFIG;
    }
    const parsed = JSON.parse(raw) as Partial<AiLocalConfig>;
    return {
      provider: typeof parsed.provider === 'string' ? parsed.provider : '',
      endpoint: typeof parsed.endpoint === 'string' ? parsed.endpoint : '',
      model: typeof parsed.model === 'string' ? parsed.model : '',
    };
  } catch {
    // Unavailable/corrupt storage: fall back to the empty config.
    return EMPTY_AI_CONFIG;
  }
}

export async function saveAiConfig(config: AiLocalConfig): Promise<void> {
  await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(config));
}

export async function clearAiConfig(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(STORAGE_KEY);
  } catch {
    // Nothing stored yet: a delete miss is not an error.
  }
}
