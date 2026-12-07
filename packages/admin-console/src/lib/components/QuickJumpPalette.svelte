<script lang="ts">
  // @svadmin/ui 0.142 移除了 ActionPalette；CommandPalette 依赖 QueryClient 与
  // AdminContext 的访问控制查询，本控制台的 BFF facade 不提供该 provider 栈。
  // 因此这里用同一套 ui/command 原语实现等价的命令面板，保持既有交互与 a11y。
  import { Command } from '@svadmin/ui/components/ui/command/index.js';
  import { t } from '#lib/i18n.js';

  export interface QuickJumpItem {
    id: string;
    label: string;
    category?: string;
    description?: string;
    shortcut?: string;
  }

  let {
    open = $bindable(false),
    items = [],
    placeholder = t('layout.quickJumpPlaceholder'),
    label = t('layout.quickJump'),
    onExecuteAction = null,
  }: {
    open?: boolean;
    items?: readonly QuickJumpItem[];
    placeholder?: string;
    label?: string;
    onExecuteAction?: ((actionId: string) => void) | null;
  } = $props();

  const groups = $derived.by(() => {
    const grouped = new Map<string, QuickJumpItem[]>();
    for (const item of items) {
      const key = item.category ?? '';
      const bucket = grouped.get(key);
      if (bucket) bucket.push(item);
      else grouped.set(key, [item]);
    }
    return [...grouped.entries()];
  });

  function run(item: QuickJumpItem): void {
    open = false;
    onExecuteAction?.(item.id);
  }
</script>

{#snippet groupItemsMarkup(groupItems: QuickJumpItem[])}
  {#each groupItems as item (item.id)}
    <Command.Item
      value={`${item.id} ${item.label} ${item.category ?? ''} ${item.description ?? ''}`}
      onSelect={() => run(item)}
      class="flex items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-sm"
    >
      <span class="flex min-w-0 flex-col">
        <span class="truncate">{item.label}</span>
        {#if item.description}
          <span class="truncate text-xs text-muted-foreground">{item.description}</span>
        {/if}
      </span>
      {#if item.shortcut}
        <kbd class="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
          {item.shortcut}
        </kbd>
      {/if}
    </Command.Item>
  {/each}
{/snippet}

<Command.Dialog bind:open {label}>
  <Command.Input {placeholder} data-quick-jump-input="" />
  <Command.List>
    <Command.Empty class="py-6 text-center text-sm text-muted-foreground">{t('common.noData')}</Command.Empty>
    {#each groups as [category, groupItems] (category)}
      {#if category}
        <Command.Group heading={category}>
          {@render groupItemsMarkup(groupItems)}
        </Command.Group>
      {:else}
        <Command.Group>
          {@render groupItemsMarkup(groupItems)}
        </Command.Group>
      {/if}
    {/each}
  </Command.List>
</Command.Dialog>