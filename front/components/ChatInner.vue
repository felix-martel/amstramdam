<template>
  <div class="inner-chat">
    <div class="messages-wrapper">
      <div id="chat-messages" class="chat-messages">
        <ChatMessage
          v-for="(msg, idx) in store.chat.messages"
          :key="`${msg.time}-${idx}`"
          :item="msg"
        />
      </div>
    </div>
    <div class="input">
      <textarea
        name="chat-input"
        id="chat-input"
        ref="chatInputRef"
        class="chat-input"
        @keyup.enter.prevent="sendMessage"
        @keyup.esc="emit('close')"
        :placeholder="messages.sendMessage"
        v-model="draft"
      ></textarea>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { messages } from "../common/i18n";
import { useGameSocket } from "../composables/useGameSocket";
import { useGameStore } from "../stores/game";
import ChatMessage from "./ChatMessage.vue";

const emit = defineEmits<{
  close: [];
}>();

const store = useGameStore();
const socket = useGameSocket();

const draft = ref("");
const chatInputRef = ref<HTMLTextAreaElement | null>(null);

onMounted(() => {
  chatInputRef.value?.focus();
});

function handleSpecialCommand(raw: string): boolean {
  const command = raw.trim();
  if (command === "notif:on") {
    store.enableNotifications();
    return true;
  }
  if (command === "notif:off") {
    store.disableNotifications();
    return true;
  }
  return false;
}

function sendMessage(): void {
  const text = draft.value.trim();
  draft.value = "";
  if (!text) return;
  if (handleSpecialCommand(text)) return;

  if (store.playerId) {
    store.addMessage(store.playerId, text);
  }
  socket.emit("chat:send", text);
}
</script>

<style scoped>
textarea {
  font-size: 0.9em;
}

.inner-chat {
  position: absolute;
  bottom: 0;
  right: 0;
  left: 0;
  top: 0;
  overflow: hidden;
}

.chat-messages {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  box-sizing: border-box;
}

.inner-chat .input {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 50px;
}

.chat-input {
  resize: none;
  border: none;
  border-top: 1px solid lightgray;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 5px;
}

.chat-input:focus {
  outline: none;
}

.messages-wrapper {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 50px;
  box-sizing: border-box;
  overflow: auto;
}
</style>
