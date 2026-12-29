<template>
  <div class="box" id="chat-box">
    <i id="close-chatbox" class="fas fa-times" @click="store.hideChatBox()"></i>
    <ChatInner @close="store.hideChatBox()" />
  </div>
</template>

<script setup lang="ts">
import ChatInner from "../../components/ChatInner.vue";
import { useGameStore } from "../../stores/game";

const store = useGameStore();
</script>

<style scoped>
#chat-box {
  position: relative;
  height: 100%;
  overflow-x: hidden;
  overflow-y: auto;
  box-sizing: border-box;
}

#close-chatbox {
  position: absolute;
  top: 7px;
  right: 7px;
  color: #a1a1a1;
  cursor: pointer;
  z-index: 1;
}

#close-chatbox:hover {
  color: blue;
}
</style>
