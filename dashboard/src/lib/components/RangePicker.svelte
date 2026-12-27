<script lang="ts">
  import type { Range } from '../aggregate';

  let {
    value,
    onChange,
  }: {
    value: Range;
    onChange: (range: Range) => void;
  } = $props();

  const options: { value: Range; label: string }[] = [
    { value: '7', label: '7 days' },
    { value: '30', label: '30 days' },
    { value: '90', label: '90 days' },
    { value: 'all', label: 'All' },
  ];
</script>

<div class="range-picker" role="group" aria-label="Date range">
  {#each options as option (option.value)}
    <button
      type="button"
      aria-pressed={value === option.value}
      onclick={() => onChange(option.value)}
    >
      {option.label}
    </button>
  {/each}
</div>

<style>
  .range-picker {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }
</style>
