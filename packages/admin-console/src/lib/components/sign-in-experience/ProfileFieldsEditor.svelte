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
  import { Select } from '@svadmin/ui/components/ui/select/index.js';
  import { Textarea } from '@svadmin/ui/components/ui/textarea/index.js';
  import { notification } from '@svadmin/ui';
  import UnsavedChangesBar from '#lib/components/UnsavedChangesBar.svelte';
  import SignInExperiencePreview from './SignInExperiencePreview.svelte';

  const INITIAL_PROFILE_DEFINITION = '{\n  "fields": ["name", "email", "phone"]\n}';
  const FIELD_TYPES = ['text', 'email', 'tel', 'url', 'number', 'select', 'checkbox'] as const;
  let loading = $state(true);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let profileFields = $state<AdminEndpointResult<'listTenantConfigs'>['items']>([]);
  let fieldKey = $state('default');
  let fieldDefinition = $state(INITIAL_PROFILE_DEFINITION);
  let fieldBuilder = $state({
    name: '',
    label: '',
    type: 'text',
    required: false,
    placeholder: '',
    options: '',
  });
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
      if (parsed && typeof parsed === 'object' && 'name' in parsed && typeof parsed.name === 'string') {
        const label = 'label' in parsed && typeof parsed.label === 'string' && parsed.label ? parsed.label : parsed.name;
        return [label];
      }
    } catch {
      // Ignore draft parse errors in preview.
    }
    return [];
  });

  function applyStructuredBuilder() {
    const trimmedName = fieldBuilder.name.trim() || fieldKey.trim();
    if (!trimmedName) return;
    if (!fieldKey.trim() || fieldKey === 'default') {
      fieldKey = trimmedName;
    }
    const payload: Record<string, unknown> = {
      name: trimmedName,
      label: fieldBuilder.label.trim() || trimmedName,
      type: fieldBuilder.type,
      required: fieldBuilder.required,
    };
    const placeholder = fieldBuilder.placeholder.trim();
    if (placeholder) payload["placeholder"] = placeholder;
    if (fieldBuilder.type === 'select') {
      const options = fieldBuilder.options
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
      if (options.length > 0) payload["options"] = options;
    }
    fieldDefinition = JSON.stringify(payload, null, 2);
  }

  function loadFieldIntoBuilder(profileField: AdminEndpointResult<'listTenantConfigs'>['items'][number]) {
    fieldKey = profileField.key;
    fieldDefinition = JSON.stringify(profileField.value, null, 2);
    try {
      const val = decodeSchema(JsonObjectSchema, profileField.value);
      const rawType = typeof val["type"] === 'string' ? val["type"] : 'text';
      const resolvedType = FIELD_TYPES.find((candidate) => candidate === rawType) ?? 'text';
      fieldBuilder = {
        name: typeof val["name"] === 'string' ? val["name"] : profileField.key,
        label: typeof val["label"] === 'string' ? val["label"] : '',
        type: resolvedType,
        required: val["required"] === true,
        placeholder: typeof val["placeholder"] === 'string' ? val["placeholder"] : '',
        options: Array.isArray(val["options"]) ? val["options"].map((o) => String(o)).join(', ') : '',
      };
    } catch {
      // Non-object tenant values keep JSON-only representation.
    }
  }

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
      <div class="rounded-lg border border-surface-200 bg-surface-50 p-4 space-y-3">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-semibold text-surface-800">{t('profileFields.builderTitle')}</h3>
          <Button type="button" variant="outline" size="sm" onclick={applyStructuredBuilder}>
            {t('profileFields.applyBuilder')}
          </Button>
        </div>
        <div class="grid gap-3 md:grid-cols-2">
          <div>
            <label for="pf-name" class="mb-1 block text-xs font-medium text-surface-600">{t('profileFields.fieldName')}</label>
            <Input id="pf-name" bind:value={fieldBuilder.name} placeholder="company" />
          </div>
          <div>
            <label for="pf-label" class="mb-1 block text-xs font-medium text-surface-600">{t('profileFields.fieldLabel')}</label>
            <Input id="pf-label" bind:value={fieldBuilder.label} placeholder="Company Name" />
          </div>
          <div>
            <label for="pf-type" class="mb-1 block text-xs font-medium text-surface-600">{t('profileFields.fieldType')}</label>
            <Select id="pf-type" bind:value={fieldBuilder.type} class="w-full">
              {#each FIELD_TYPES as fieldType (fieldType)}
                <option value={fieldType}>{fieldType}</option>
              {/each}
            </Select>
          </div>
          <div>
            <label for="pf-placeholder" class="mb-1 block text-xs font-medium text-surface-600">{t('profileFields.fieldPlaceholder')}</label>
            <Input id="pf-placeholder" bind:value={fieldBuilder.placeholder} placeholder="Acme Corp" />
          </div>
        </div>
        {#if fieldBuilder.type === 'select'}
          <div>
            <label for="pf-options" class="mb-1 block text-xs font-medium text-surface-600">{t('profileFields.fieldOptions')}</label>
            <Input id="pf-options" bind:value={fieldBuilder.options} placeholder="Startup, Enterprise, Agency" />
          </div>
        {/if}
        <label class="flex items-center gap-2 text-xs font-medium text-surface-700">
          <input type="checkbox" bind:checked={fieldBuilder.required} />
          <span>{t('profileFields.fieldRequired')}</span>
        </label>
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
            <div class="flex shrink-0 gap-2">
              <Button onclick={() => loadFieldIntoBuilder(profileField)} variant="outline" size="sm">{t('Edit')}</Button>
              <Button onclick={() => removeProfileField(profileField)} variant="destructive" size="sm">{t('Delete')}</Button>
            </div>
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
