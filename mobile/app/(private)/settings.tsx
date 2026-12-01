import { type ComponentProps, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { LabeledInput } from '@/components/LabeledInput';
import { ModelDropdown } from '@/components/ModelDropdown';
import { PrimaryButton } from '@/components/PrimaryButton';
import {
  Card,
  Chip,
  InlineMessage,
  LoadingState,
  Screen,
  ScreenHeader,
  SecondaryButton,
  SectionHeading,
} from '@/components/ui';
import {
  ApiError,
  fetchAiCredentialStatus,
  fetchAiModels,
  fetchAiProviders,
  validateAiKey,
  validateAiModel,
} from '@/lib/api';
import { loadAiConfig, saveAiConfig } from '@/lib/aiConfig';
import type { AiCredentialStatus, AiModel, AiProvider } from '@/lib/types';
import type { Tone } from '@/lib/booking';
import { colors, fonts, radii, spacing } from '@/theme';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

/**
 * Settings screen — the mobile mirror of the web "Settings" AI card.
 *
 * The API key is verified against the chosen provider and stored encrypted on
 * the server (POST /api/ai/validate/); it never lands in local storage. The
 * chosen provider/endpoint/model is kept locally (`pcl-ai-config-v1`, the
 * same shape the web uses) and attached to /study-plan/generate/ so the
 * backend's BYOK branch runs with the user's own key.
 */
export default function SettingsScreen() {
  const router = useRouter();

  const [providers, setProviders] = useState<AiProvider[]>([]);
  const [provider, setProvider] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  /** The model that was actually verified AND saved - the banner and the
   *  "Clear" action key off this, never off the raw input. */
  const [savedModel, setSavedModel] = useState('');
  const [models, setModels] = useState<AiModel[]>([]);
  const [status, setStatus] = useState<AiCredentialStatus | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [checkingModel, setCheckingModel] = useState(false);
  const [keyNote, setKeyNote] = useState<{ tone: Tone; text: string } | null>(null);
  const [modelNote, setModelNote] = useState<{ tone: Tone; text: string } | null>(null);
  /** Display state for the key field - pure UI, no logic behind it. */
  const [showKey, setShowKey] = useState(false);
  /** Brief success toast: replaces the persistent green boxes on success. */
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function showToast(text: string) {
    if (toastTimer.current) {
      clearTimeout(toastTimer.current);
    }
    setToast(text);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }

  useEffect(
    () => () => {
      if (toastTimer.current) {
        clearTimeout(toastTimer.current);
      }
    },
    [],
  );

  /** Load providers + stored-credential status + local config. Used on mount
   *  and by the "Try again" button when that load fails. */
  async function loadAll() {
    setLoading(true);
    setLoadError(null);
    try {
      const [providerData, statusData, saved] = await Promise.all([
        fetchAiProviders(),
        fetchAiCredentialStatus(),
        loadAiConfig(),
      ]);
      setProviders(providerData.providers ?? []);
      setStatus(statusData);
      // Local config wins, then the stored credential's provider, then the
      // first catalog entry.
      setProvider(saved.provider || statusData.provider || (providerData.providers?.[0]?.id ?? ''));
      setEndpoint(saved.endpoint || '');
      setModel(saved.model || '');
      setSavedModel(saved.model || '');
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : 'Could not load the AI settings.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The custom endpoint is only sent when the user actually typed one;
   *  built-in providers resolve their own base URL server-side. */
  const endpointOverride = () => endpoint.trim() || undefined;

  /** Human-readable label for the stored credential's provider. */
  const statusProviderLabel = status?.provider
    ? providers.find((item) => item.id === status.provider)?.label || status.provider
    : '';

  async function handleVerifyKey() {
    if (!provider || !apiKey.trim()) {
      return;
    }
    setVerifying(true);
    setKeyNote(null);
    const providerLabel = providers.find((item) => item.id === provider)?.label || provider;
    try {
      const result = await validateAiKey({
        provider,
        apiKey: apiKey.trim(),
        endpoint: endpointOverride(),
      });
      if (result.valid) {
        setApiKey('');
        // Optimistic status first: the key WAS just verified server-side, so
        // the model actions must unlock even if the refresh below fails.
        setStatus({
          configured: true,
          provider,
          key_hint: result.key_hint,
          verified: true,
          validated_at: new Date().toISOString(),
        });
        // The follow-ups (local save, status refresh) must never turn a
        // successful validation into a failure - success is a brief toast,
        // and the status pill reflects the credential.
        try {
          await saveAiConfig({ provider, endpoint: endpoint.trim(), model });
          setStatus(await fetchAiCredentialStatus());
          showToast(result.message);
        } catch {
          showToast(`${result.message} The status line will refresh on pull down.`);
        }
      } else {
        // The backend says the key was checked and rejected - name the
        // provider so a provider mismatch is obvious.
        setKeyNote({
          tone: 'danger',
          text: `${result.message} Check that this key belongs to ${providerLabel} - keys are provider-specific, and each provider issues its own.`,
        });
      }
    } catch (err) {
      setKeyNote({
        tone: 'danger',
        text:
          err instanceof ApiError
            ? err.message
            : `Key validation failed while talking to the ${providerLabel} endpoint - check your connection and try again.`,
      });
    } finally {
      setVerifying(false);
    }
  }

  async function handleLoadModels() {
    setLoadingModels(true);
    setModelNote(null);
    try {
      const result = await fetchAiModels({ endpoint: endpointOverride() });
      setModels(result.models ?? []);
      if (result.error) {
        setModelNote({ tone: 'danger', text: result.error });
      }
    } catch (err) {
      setModelNote({
        tone: 'danger',
        text: err instanceof ApiError ? err.message : 'Could not load the model list.',
      });
    } finally {
      setLoadingModels(false);
    }
  }

  async function handleVerifyModel() {
    if (!model.trim()) {
      return;
    }
    setCheckingModel(true);
    setModelNote(null);
    try {
      const result = await validateAiModel({ model: model.trim(), endpoint: endpointOverride() });
      if (result.valid) {
        setSavedModel(model.trim());
        // A failed local save must not read as a failed validation - the
        // provider already accepted the model. Success is a brief toast;
        // the "Using ..." pill under the model field reflects the state.
        try {
          await saveAiConfig({ provider, endpoint: endpoint.trim(), model: model.trim() });
          showToast(`Saved - study plans will use ${result.model || model.trim()}.`);
        } catch {
          setModelNote({
            tone: 'warning',
            text: `Verified ${result.model || model.trim()}, but the local save failed - device storage is unavailable, so it will not be sent on the next study plan.`,
          });
        }
      } else {
        setModelNote({
          tone: 'danger',
          text: `${result.message || 'The model could not be verified with the stored key.'} If you are sure the model works, save it without verification below.`,
        });
      }
    } catch (err) {
      // Surface the HTTP status so timeouts (5xx / no response) read as
      // "try again or save anyway" instead of a dead end.
      setModelNote({
        tone: 'danger',
        text:
          err instanceof ApiError
            ? err.status >= 500 || err.status === 0
              ? `${err.message} (HTTP ${err.status === 0 ? 'no response' : err.status}). The check may have timed out - try again, or save the model without verification below.`
              : err.message
            : 'Model validation failed - check your connection, or save the model without verification below.',
      });
    } finally {
      setCheckingModel(false);
    }
  }

  /** The verification ping is only a pre-check; generation calls the
   *  provider directly with the model. When the ping fails but the user
   *  knows the model works (e.g. reasoning models that need more than the
   *  ping's 1 output token), let them save it anyway. */
  async function handleSaveModelAnyway() {
    if (!model.trim()) {
      return;
    }
    try {
      await saveAiConfig({ provider, endpoint: endpoint.trim(), model: model.trim() });
      setSavedModel(model.trim());
      setModelNote(null);
      showToast(
        `Saved ${model.trim()} without verification - study plans will use it. If generation fails, double-check the model id or the endpoint.`,
      );
    } catch {
      setModelNote({
        tone: 'danger',
        text: 'Could not save the model locally - device storage is unavailable. The provider accepted it, but it will not be sent on the next study plan.',
      });
    }
  }

  async function handleClearModel() {
    try {
      await saveAiConfig({ provider, endpoint: endpoint.trim(), model: '' });
    } catch {
      // Storage unavailable: still clear the in-memory view so the UI is honest.
    }
    setModel('');
    setSavedModel('');
    setModelNote(null);
  }

  const keyBlocked = !provider || !apiKey.trim();

  return (
    <View style={{ flex: 1 }}>
      <Screen
        refreshing={loading}
        onRefresh={() => void loadAll()}
        contentContainerStyle={contentStyles}
      >
        <ScreenHeader
          title="AI Settings"
          subtitle="Your key is stored encrypted on the server."
          onBack={() => router.back()}
        />

        {loading ? (
          <LoadingState label="Loading AI settings..." />
        ) : loadError ? (
          <View style={{ gap: spacing.sm }}>
            <InlineMessage tone="danger">{loadError}</InlineMessage>
            <SecondaryButton label="Try again" onPress={() => void loadAll()} />
          </View>
        ) : (
          <View style={{ gap: spacing.sm }}>
            {/* ------------------------------ API key card ------------------ */}
            <Card>
              <SectionHeading
                title="API key"
                subtitle="Pick a provider, then verify and store your key."
              />

              {providers.length ? (
                <View style={{ gap: spacing.sm }}>
                  <Text style={fieldLabelStyles}>Provider</Text>
                  <View style={chipGridStyles}>
                    {providers.map((item) => (
                      <ProviderChip
                        key={item.id}
                        label={item.label}
                        selected={item.id === provider}
                        onPress={() => setProvider(item.id)}
                      />
                    ))}
                  </View>
                </View>
              ) : null}

              {provider === 'custom' ? (
                <LabeledInput
                  label="Custom endpoint"
                  value={endpoint}
                  onChangeText={setEndpoint}
                  placeholder="https://api.example.com/v1"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  hint="Base URL of an OpenAI-compatible API."
                />
              ) : null}

              <LabeledInput
                label="API key"
                value={apiKey}
                onChangeText={setApiKey}
                secureTextEntry={!showKey}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Paste your API key"
                hint="Sent to the PCL Tutor backend only, and stored encrypted there."
                endContent={
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={showKey ? 'Hide API key' : 'Show API key'}
                    hitSlop={6}
                    onPress={() => setShowKey((value) => !value)}
                  >
                    <Ionicons
                      name={showKey ? 'eye-off-outline' : 'eye-outline'}
                      size={20}
                      color={colors.muted}
                    />
                  </Pressable>
                }
              />

              <StatusPill
                tone={status?.configured ? (status.verified ? 'success' : 'warning') : 'neutral'}
                icon={
                  status?.configured
                    ? status.verified
                      ? 'checkmark-circle'
                      : 'alert-circle-outline'
                    : 'information-circle-outline'
                }
              >
                {status?.configured
                  ? status.verified
                    ? `Verified ${statusProviderLabel ? `${statusProviderLabel} · ` : ''}key ending ${status.key_hint || '····'}`
                    : `${statusProviderLabel ? `${statusProviderLabel} ` : ''}key stored - could not be verified on this server`
                  : 'No API key is stored yet'}
              </StatusPill>

              <PrimaryButton
                label="Verify & save key"
                loading={verifying}
                disabled={keyBlocked}
                onPress={handleVerifyKey}
                style={
                  !verifying && keyBlocked
                    ? { backgroundColor: colors.faint, elevation: 0, opacity: 1, shadowOpacity: 0 }
                    : undefined
                }
              />

              {keyNote ? <InlineMessage tone={keyNote.tone}>{keyNote.text}</InlineMessage> : null}
            </Card>

            {/* ------------------------------- Model card ------------------- */}
            <Card>
              <SectionHeading
                title="Model"
                subtitle="The model your key will use for study plans."
              />

              <LabeledInput
                label="Model ID"
                value={model}
                onChangeText={setModel}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="e.g. gpt-4o-mini"
                hint="Leave empty to let the backend pick its default."
                endContent={
                  model.trim() || savedModel ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Clear saved model"
                      hitSlop={6}
                      onPress={() => void handleClearModel()}
                    >
                      <Text style={clearButtonStyles}>Clear</Text>
                    </Pressable>
                  ) : null
                }
              />

              <View style={actionRowStyles}>
                <SecondaryButton
                  label={loadingModels ? 'Loading models' : 'Load models'}
                  loading={loadingModels}
                  disabled={!status?.configured}
                  style={{ flex: 1 }}
                  onPress={handleLoadModels}
                />
                <SecondaryButton
                  label={checkingModel ? 'Checking model' : 'Verify model'}
                  loading={checkingModel}
                  disabled={!status?.configured || !model.trim()}
                  style={{ flex: 1 }}
                  onPress={handleVerifyModel}
                />
              </View>

              {models.length > 1 ? (
                <ModelDropdown
                  label="Available models"
                  value={model}
                  options={models.map((item) => item.id)}
                  onSelect={setModel}
                  title="Models your key can use"
                  placeholder="Pick a model"
                />
              ) : models.length === 1 ? (
                <Chip
                  label={models[0].id}
                  selected={models[0].id === model}
                  onPress={() => setModel(models[0].id)}
                />
              ) : null}

              <StatusPill
                tone={savedModel ? 'success' : 'neutral'}
                icon={savedModel ? 'checkmark-circle' : 'information-circle-outline'}
              >
                {savedModel ? `Using ${savedModel}` : 'No model saved yet'}
              </StatusPill>

              {modelNote ? <InlineMessage tone={modelNote.tone}>{modelNote.text}</InlineMessage> : null}
              {modelNote?.tone === 'danger' && model.trim() ? (
                <SecondaryButton
                  label="Save model anyway (use it in study plans)"
                  onPress={handleSaveModelAnyway}
                />
              ) : null}
            </Card>
          </View>
        )}
      </Screen>

      {toast ? (
        <View pointerEvents="none" style={toastStyles}>
          <Text style={toastTextStyles}>{toast}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Filled-green, content-sized provider chip for the wrapping grid - names
 *  are never truncated; long labels wrap to the next row. */
function ProviderChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        providerChipStyles,
        selected ? providerChipSelectedStyles : null,
        pressed ? { opacity: 0.85 } : null,
      ]}
    >
      <Text style={selected ? providerChipTextSelectedStyles : providerChipTextStyles}>{label}</Text>
    </Pressable>
  );
}

/** One status line per card: a small left-aligned pill under the field. */
function StatusPill({
  tone,
  icon,
  children,
}: {
  tone: 'success' | 'warning' | 'neutral';
  icon: IoniconName;
  children: string;
}) {
  const palette =
    tone === 'success'
      ? { background: colors.primarySoft, text: colors.primaryDark }
      : tone === 'warning'
        ? { background: '#FEF3C7', text: '#92400E' }
        : { background: colors.surfaceSoft, text: colors.muted };
  return (
    <View style={[pillStyles, { backgroundColor: palette.background }]}>
      <Ionicons name={icon} size={13} color={palette.text} />
      <Text style={[pillTextStyles, { color: palette.text }]}>{children}</Text>
    </View>
  );
}

const contentStyles: StyleProp<ViewStyle> = {
  paddingBottom: spacing.xl + 16,
  paddingHorizontal: spacing.md,
  paddingTop: spacing.md,
};

const chipGridStyles: StyleProp<ViewStyle> = {
  flexWrap: 'wrap',
  flexDirection: 'row',
  gap: spacing.sm,
};

const providerChipStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  backgroundColor: colors.surface,
  borderColor: colors.borderStrong,
  borderRadius: 999,
  borderWidth: 1,
  justifyContent: 'center',
  minHeight: 36,
  paddingHorizontal: 14,
  paddingVertical: 6,
};

const providerChipSelectedStyles: StyleProp<ViewStyle> = {
  backgroundColor: colors.primary,
  borderColor: colors.primary,
};

const providerChipTextStyles: StyleProp<TextStyle> = {
  color: colors.text,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '600',
};

const providerChipTextSelectedStyles: StyleProp<TextStyle> = {
  color: colors.surface,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '700',
};

const fieldLabelStyles: StyleProp<TextStyle> = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 12,
  fontWeight: '600',
};

const clearButtonStyles: StyleProp<TextStyle> = {
  color: colors.primaryDark,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '700',
};

const actionRowStyles: StyleProp<ViewStyle> = {
  flexDirection: 'row',
  gap: spacing.sm,
};

const pillStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  alignSelf: 'flex-start',
  borderRadius: 999,
  flexDirection: 'row',
  gap: 5,
  maxWidth: '100%',
  paddingHorizontal: 10,
  paddingVertical: 5,
};

const pillTextStyles: StyleProp<TextStyle> = {
  fontFamily: fonts.body,
  fontSize: 12,
  fontWeight: '700',
  maxWidth: '82%',
};

const toastStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  backgroundColor: colors.text,
  borderRadius: radii.md,
  bottom: spacing.lg,
  elevation: 8,
  left: spacing.md,
  position: 'absolute',
  paddingHorizontal: spacing.md,
  paddingVertical: 12,
  right: spacing.md,
  shadowColor: colors.text,
  shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.25,
  shadowRadius: 12,
};

const toastTextStyles: StyleProp<TextStyle> = {
  color: colors.surface,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '600',
  textAlign: 'center',
};
