<template>
  <FooterCollapsibleSection :collapsed="collapsed">
    <template #control>
      <span class="sharer" @click="toggleView">{{ message }}</span>
    </template>
    <template #content>
      <a
        ref="linkRef"
        :class="{ copied, 'link-collapsed': collapsed }"
        class="sharing-link"
        :href="shareUrl"
        :data-copied-text="messages.linkCopied"
        @click.prevent="copyUrlToClipboard"
      >
        {{ shareUrl }}
      </a>
    </template>
  </FooterCollapsibleSection>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { messages } from "../../common/i18n";
import FooterCollapsibleSection from "./FooterCollapsibleSection.vue";

const shareUrl = window.location.href;
const linkRef = ref<HTMLAnchorElement | null>(null);
const collapsed = ref(true);
const copied = ref(false);

let hideTimer: number | undefined;
let copiedTimer: number | undefined;

const message = computed(() =>
  collapsed.value ? messages.value.inviteFriends : messages.value.linkToShare,
);

function clearTimers(): void {
  if (typeof hideTimer !== "undefined") {
    window.clearTimeout(hideTimer);
    hideTimer = undefined;
  }
  if (typeof copiedTimer !== "undefined") {
    window.clearTimeout(copiedTimer);
    copiedTimer = undefined;
  }
}

function hideLink(): void {
  collapsed.value = true;
  copied.value = false;
  clearTimers();
}

function showLink(): void {
  clearTimers();
  collapsed.value = false;
  hideTimer = window.setTimeout(hideLink, 20_000);
}

function toggleView(): void {
  if (collapsed.value) {
    showLink();
  } else {
    hideLink();
  }
}

async function copyUrlToClipboard(): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareUrl);
    } else if (linkRef.value) {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(linkRef.value);
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.execCommand("copy");
    }
  } catch (err) {
    console.warn("Clipboard copy failed", err);
  }

  copied.value = true;
  clearTimers();
  copiedTimer = window.setTimeout(() => {
    copied.value = false;
  }, 600);
  hideTimer = window.setTimeout(hideLink, 900);
}

onBeforeUnmount(clearTimers);
</script>

<style scoped>
.sharer {
  cursor: pointer;
  display: inline-block;
  margin-right: 10px;
}

a.sharing-link {
  color: white !important;
  font-size: 1.1em;
  font-weight: bold;
  display: inline-block;
  white-space: nowrap;
  vertical-align: bottom;
}

a.sharing-link:hover {
  color: white !important;
}

a.sharing-link:not(.link-collapsed):after {
  display: block;
  content: attr(data-copied-text);
  background-color: black;
  padding: 5px 10px;
  position: absolute;
  top: -10px;
  left: 50%;
  opacity: 0;
  font-size: 0.8em;
  transition: all 0.2s ease-in;
}

a.sharing-link:not(.link-collapsed).copied:after {
  top: -25px;
  opacity: 1;
  transition: all 0.2s ease-out;
}
</style>
