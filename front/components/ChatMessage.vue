<template>
  <div class="chat-message" v-if="item.type === 'message'">
    <span class="chat-author">{{ author }}</span>
    <br />
    <div class="chat-message-content">
      <div
        class="chat-message-content"
        v-for="(msg, idx) in item.messages"
        :key="idx"
      >
        {{ msg }}
      </div>
    </div>
  </div>
  <div class="chat-notification" v-else>
    <span class="notif">{{ notification }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { CHAT_ITEM_TYPES } from "../common/constants";
import { localize, messages } from "../common/i18n";
import { useGameStore } from "../stores/game";
import type { ChatItem } from "../types/game";

const props = defineProps<{
  item: ChatItem;
}>();

const store = useGameStore();

const author = computed(() =>
  props.item.type === "message" ? store.getPlayerName(props.item.author) : "",
);

const notification = computed(() => {
  if (props.item.type !== "notification") return "";
  const content = props.item.content;
  switch (content.type) {
    case CHAT_ITEM_TYPES.NOTIF_LAUNCH:
      return messages.value.hasLaunched(store.getPlayerName(content.from));
    case CHAT_ITEM_TYPES.NOTIF_RELAUNCH:
      return messages.value.hasRelaunched(store.getPlayerName(content.from));
    case CHAT_ITEM_TYPES.NOTIF_WINNER:
      return messages.value.hasWon(store.getPlayerName(content.player));
    case CHAT_ITEM_TYPES.NOTIF_NEW_SCORE:
      return messages.value.hasScored(store.getPlayerName(content.player), content.score);
    case CHAT_ITEM_TYPES.NOTIF_NEW_HINT:
      return messages.value.toFind(localize(content.hint, content.hint_en));
    default:
      return "";
  }
});
</script>

<style scoped>
.chat-message {
  text-align: left;
  padding: 5px 10px;
}

.chat-notification {
  text-align: left;
  padding: 1px 10px;
}

.chat-author {
  font-size: 0.8em;
  color: gray;
  margin-right: 15px;
  font-style: italic;
}

.notif {
  font-size: 0.8em;
  font-style: italic;
  color: gray;
}
</style>
