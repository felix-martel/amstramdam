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
      return `${store.getPlayerName(content.from)} a lancé la partie`;
    case CHAT_ITEM_TYPES.NOTIF_RELAUNCH:
      return `${store.getPlayerName(content.from)} a relancé la partie`;
    case CHAT_ITEM_TYPES.NOTIF_WINNER:
      return `${store.getPlayerName(content.player)} a remporté la partie !`;
    case CHAT_ITEM_TYPES.NOTIF_NEW_SCORE:
      return (
        `${store.getPlayerName(content.player)} a marqué ${content.score} point` +
        (content.score > 1 ? "s" : "")
      );
    case CHAT_ITEM_TYPES.NOTIF_NEW_HINT:
      return `À trouver : ${content.hint}`;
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
