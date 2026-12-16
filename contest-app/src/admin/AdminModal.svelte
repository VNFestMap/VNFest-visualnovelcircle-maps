<script>
  let { open = false, title = '', onClose, width = '620px', children, footer } = $props();
  let dialog = $state(null);

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });

  function cancel(event) {
    event.preventDefault();
    onClose?.();
  }

  function close() {
    if (dialog?.open) dialog.close();
    else onClose?.();
  }

  function backdrop(event) {
    if (event.target === dialog) onClose?.();
  }
</script>

<dialog
  bind:this={dialog}
  class="ad-dialog"
  style={`--ad-modal-width:${width}`}
  aria-label={title}
  oncancel={cancel}
  onclose={() => onClose?.()}
  onclick={backdrop}
>
  <div class="ad-modal-card">
    <header class="ad-modal-head">
      <h2>{title}</h2>
      <button type="button" class="ad-icon-btn" aria-label="关闭弹窗" onclick={close}>×</button>
    </header>
    <div class="ad-modal-body">{@render children?.()}</div>
    {#if footer}
      <footer class="ad-modal-footer">{@render footer()}</footer>
    {/if}
  </div>
</dialog>
