<script lang="ts">
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import { decodeSchema, JsonObjectSchema, type AdminEndpointResult } from '@supauth/shared';
  import { errorMessage } from '#lib/resource-page.js';
  import { onMount } from 'svelte';
  import { deleteTenantConfig, listTenantConfigs, upsertTenantConfig } from '#lib/api/client.js';
  import { confirm } from '#lib/confirm-dialog.svelte.js';
  import { t } from '#lib/i18n.js';
  import { Button } from '@svadmin/ui/components/ui/button/index.js';
  import { Input } from '@svadmin/ui/components/ui/input/index.js';
  import { Textarea } from '@svadmin/ui/components/ui/textarea/index.js';
  import { notification } from '@svadmin/ui';
  import UnsavedChangesBar from '#lib/components/UnsavedChangesBar.svelte';
  import SignInExperiencePreview from './SignInExperiencePreview.svelte';

  const INITIAL_PROFILE_DEFINITION = '{\n  "fields": ["name", "email", "phone"]\n}';
  let loading = $state(true);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let profileFields = $state<AdminEndpointResult<'listTenantConfigs'>['items']>([]);
  let fieldKey = $state('default');
  let fieldDefinition = $state(INITIAL_PROFILE_DEFINITION);
  let savedDraft = $state({ key: 'default', definition: INITIAL_PROFILE_DEFINITION });
  let dirty = $derived(
    !loading &&
      (fieldKey !== savedDraft.key || fieldDefinition !== savedDraft.definition),
  );

  const parsedProfileFieldNames = $derived.by(() => {
    try {
      const parsed: unknown = JSON.parse(fieldDefinition);
      if (parsed && typeof parsed === 'object' && 'fields' in parsed && Array.isArray(parsed.fields)) {
        return parsed.fields.map((entry) => String(entry));
      }
    } catch {
      // Ignore draft parse errors in preview.
    }
    return [];
  });

  async function loadProfileFields() {
    loading = true;
    error = null;
    try {
      const response = await listTenantConfigs('profile_field');
      profileFields = response.items || [];
    } catch (requestError) {
      error = errorMessage(requestError);
    }
    loading = false;
  }

  async function saveProfileField() {
    saving = true;
    error = null;
    try {
      await upsertTenantConfig('profile_field', fieldKey.trim(), {
        enabled: true,
        value: decodeSchema(JsonObjectSchema, JSON.parse(fieldDefinition)),
      });
      await loadProfileFields();
      savedDraft = { key: fieldKey, definition: fieldDefinition };
      notification.success(t('toast.saved'));
    } catch (requestError) {
      error = requestError instanceof SyntaxError ? t('profileFields.invalidJson') : errorMessage(requestError);
    }
    saving = false;
  }

  async function removeProfileField(profileField: AdminEndpointResult<'listTenantConfigs'>['items'][number]) {
    if (!(await confirm(t('profileFields.deleteConfirm')))) return;
    try {
      await deleteTenantConfig('profile_field', profileField.key);
      await loadProfileFields();
      notification.success(t('toast.deleted'));
    } catch (requestError) {
      error = errorMessage(requestError);
    }
  }

  onMount(loadProfileFields);
</script>

<div class="mb-6">
  <ContentPageHeader title={t('profileFields.title')} headingLevel="h2" />
  <p class="mt-1 text-sm text-surface-500">{t('profileFields.description')}</p>
</div>

{#if error}<FeedbackNotice message={error} tone="danger" priority="blocking" class="mb-4" />{/if}

<div class="grid gap-6 xl:grid-cols-[1.15fr_0.85fr] xl:items-start">
  <div>
    <section class="console-card mb-6 space-y-4 p-6">
      <div>
        <label for="profile-field-key" class="mb-1 block text-sm font-medium text-surface-700">{t('profileFields.key')}</label>
        <Input id="profile-field-key" bind:value={fieldKey} class="w-full" placeholder="default" />
      </div>
      <div>
        <label for="profile-field-definition" class="mb-1 block text-sm font-medium text-surface-700">{t('profileFields.definition')}</label>
        <Textarea id="profile-field-definition" bind:value={fieldDefinition} rows={8} class="w-full font-mono" />
      </div>
      <Button onclick={saveProfileField} disabled={saving || !fieldKey.trim()}>
        {saving ? t('Saving...') : t('Save')}
      </Button>
    </section>

    {#if loading}
      <div class="h-24 animate-pulse rounded-xl border border-surface-200 bg-white" aria-busy="true"></div>
    {:else}
      <div class="space-y-3">
        {#each profileFields as profileField (profileField.id)}
          <article class="console-card flex items-start justify-between gap-4 p-5">
            <div class="min-w-0">
              <h3 class="font-semibold text-surface-900">{profileField.key}</h3>
              <pre class="mt-2 overflow-auto rounded-lg bg-surface-50 p-3 text-xs">{JSON.stringify(profileField.value, null, 2)}</pre>
            </div>
            <Button onclick={() => removeProfileField(profileField)} variant="destructive" size="sm">{t('Delete')}</Button>
          </article>
        {:else}
          <div class="rounded-xl border border-surface-200 bg-surface-50 p-8 text-center text-surface-500">{t('profileFields.empty')}</div>
        {/each}
      </div>
    {/if}
  </div>

  <SignInExperiencePreview profileFields={parsedProfileFieldNames} />
</div>

<UnsavedChangesBar
  {dirty}
  {saving}
  disabled={!fieldKey.trim()}
  onSave={saveProfileField}
  onDiscard={() => {
    fieldKey = savedDraft.key;
    fieldDefinition = savedDraft.definition;
    error = null;
  }}
/>
