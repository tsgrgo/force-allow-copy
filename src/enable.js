(() => {
  'use strict';
  // MAIN-world code has no extension privileges or message bridge.
  const enabledMarker = Symbol.for('clean-copy.enabled.v1');
  if (window[enabledMarker]) return;
  window[enabledMarker] = true;

  const selectionStyles = `
    * {
      -webkit-user-select: text !important;
      user-select: text !important;
      -webkit-touch-callout: default !important;
    }
  `;
  const observedRoots = new WeakSet();
  let copyButtonHost;
  let copyButton;
  let selectedText = '';

  function isEditable(event) {
    return event.composedPath().some(node =>
      node instanceof Element &&
      (node.matches('input, textarea, select, button') || node.isContentEditable)
    );
  }

  function createCopyButton() {
    copyButtonHost = document.createElement('div');
    copyButtonHost.style.cssText = 'position:fixed!important;z-index:2147483647!important;';
    const shadowRoot = copyButtonHost.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      button {
        color-scheme: light dark;
        font: 13px/1.5 system-ui, sans-serif;
        padding: 5px 10px;
        border: 1px solid ButtonBorder;
        border-radius: 3px;
        background: Field;
        color: FieldText;
      }
      button:active {
        background: ButtonFace;
        color: ButtonText;
      }
      button:focus-visible {
        outline: 2px solid Highlight;
        outline-offset: 2px;
      }
    `;
    copyButton = document.createElement('button');
    copyButton.type = 'button';
    copyButton.addEventListener('mousedown', event => event.preventDefault());
    copyButton.addEventListener('click', async () => {
      const text = selectedText;
      try {
        await navigator.clipboard.writeText(text);
        copyButton.textContent = 'Copied';
      } catch {
        const wasCopied = copyTextWithTextarea(text, shadowRoot);
        copyButton.textContent = wasCopied ? 'Copied' : 'Use Ctrl+C';
      }
    });
    shadowRoot.append(style, copyButton);
    document.documentElement.append(copyButtonHost);
  }

  // HTTP pages may lack navigator.clipboard.
  function copyTextWithTextarea(text, container) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.cssText = 'position:fixed;left:-10000px;top:0';
    container.append(textarea);
    const previouslyFocusedElement = document.activeElement;
    textarea.focus();
    textarea.select();
    const wasCopied = document.execCommand('copy');
    textarea.remove();
    previouslyFocusedElement?.focus();
    return wasCopied;
  }

  function showCopyButton(event) {
    selectedText = window.getSelection()?.toString() || '';
    if (!selectedText) {
      if (copyButtonHost) copyButtonHost.hidden = true;
      return;
    }
    if (!copyButtonHost) createCopyButton();
    copyButton.textContent = 'Copy';
    copyButtonHost.style.left = `${Math.max(0, Math.min(event.clientX + 12, innerWidth - 110))}px`;
    copyButtonHost.style.top = `${Math.max(0, Math.min(event.clientY + 12, innerHeight - 45))}px`;
    copyButtonHost.hidden = false;
  }

  // Register before the blocker, and wait until the browser updates selection.
  window.addEventListener('mouseup', event => {
    if (!event.composedPath().includes(copyButtonHost) && !isEditable(event)) {
      setTimeout(() => showCopyButton(event), 0);
    }
  }, true);
  window.addEventListener('mousedown', event => {
    if (copyButtonHost && !event.composedPath().includes(copyButtonHost)) copyButtonHost.hidden = true;
  }, true);

  function isSelectionOrClipboardShortcut(event) {
    const key = event.key.toLowerCase();
    const isClipboardShortcut = (event.ctrlKey || event.metaKey) &&
      ['a', 'c', 'x', 'v', 'insert'].includes(key);
    const isShiftShortcut = event.shiftKey &&
      ['insert', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'home', 'end'].includes(key);
    return isClipboardShortcut || isShiftShortcut;
  }

  function stopPageEventHandlers(event) {
    if (event.composedPath().includes(copyButtonHost) && event.type !== 'copy') return;
    const isKeyboardEvent = event.type.startsWith('key');
    if (isKeyboardEvent && !isSelectionOrClipboardShortcut(event)) return;
    // Keep editing controls usable; still bypass explicit clipboard restrictions.
    const shouldBypassEditableHandlers = ['copy', 'cut', 'paste', 'contextmenu', 'selectstart'].includes(event.type);
    if (isEditable(event) && !shouldBypassEditableHandlers) return;
    event.stopImmediatePropagation();
    // Never preventDefault: native selection and clipboard behavior must survive.
  }

  for (const type of ['copy', 'cut', 'paste', 'beforecopy', 'beforecut', 'beforepaste',
    'contextmenu', 'selectstart', 'dragstart', 'mousedown', 'mouseup', 'mousemove',
    'pointerdown', 'pointerup', 'pointermove', 'keydown', 'keypress', 'keyup']) {
    window.addEventListener(type, stopPageEventHandlers, true);
  }

  function enableElementSelection(element) {
    if (!element.style) return;
    // Keep unrelated inline layout and styles intact.
    for (const property of ['user-select', '-webkit-user-select']) {
      if (element.style.getPropertyValue(property) === 'none') {
        element.style.setProperty(property, 'text', 'important');
      }
    }
    element.removeAttribute('unselectable');
    if (element.shadowRoot) observeSelectionRestrictions(element.shadowRoot);
  }

  function enableSelectionInSubtree(node) {
    if (node.nodeType === Node.ELEMENT_NODE) enableElementSelection(node);
    for (const element of node.querySelectorAll?.('*') || []) {
      enableElementSelection(element);
    }
  }

  function observeSelectionRestrictions(root) {
    if (observedRoots.has(root)) return;
    observedRoots.add(root);
    const style = document.createElement('style');
    style.textContent = selectionStyles;
    root.append(style);
    new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'attributes') {
          enableElementSelection(record.target);
        } else {
          for (const node of record.addedNodes) enableSelectionInSubtree(node);
        }
      }
    }).observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['style', 'unselectable']
    });
    enableSelectionInSubtree(root);
  }

  if (document.documentElement) {
    observeSelectionRestrictions(document.documentElement);
  } else {
    new MutationObserver((_, observer) => {
      if (!document.documentElement) return;
      observer.disconnect();
      observeSelectionRestrictions(document.documentElement);
    }).observe(document, { childList: true });
  }
})();
