import { defineStore } from "pinia";
import { CHAT_ITEM_TYPES, GAME_STATUS } from "../common/constants";
import type {
  ChatItem,
  ChatNotificationContent,
  CorrectionStatusPayload,
  FinishedStatusPayload,
  GameParams,
  GameStatus,
  InitPayload,
  LaunchStatusPayload,
  LeaderboardEntry,
  NewPlayerPayload,
  RunningStatusPayload,
  StatusUpdateEvent,
} from "../types/game";

export interface GuessBadge {
  name: string;
  distance: number;
}

export interface LastRunSummary {
  score: number;
  distance: number;
  sdistance: number;
  delay: number;
  sdelay: number;
  inside?: boolean;
}

/** What the countdown between two rounds leads to: a key of the interface messages. */
export type TransitionMessage = "beforeGameStart" | "beforeNewRun" | "beforeGameEnd";

export interface PlayerParams {
  autozoom: boolean;
  inverted: boolean;
}

export const useGameStore = defineStore("game", {
  state: () => ({
    params: null as GameParams | null,
    playerId: undefined as string | undefined,
    pseudos: {} as Record<string, string>,
    leaderboard: [] as LeaderboardEntry[],
    playerParams: {
      autozoom: true,
      inverted: false,
    } as PlayerParams,
    firstLaunch: true,
    ui: {
      chatBox: false,
      scoreBox: true,
      resultBox: false,
      resultPopup: false,
      showGameCreator: false,
      state: {
        duration: -1,
        transition: false,
        hint: false,
        message: "" as TransitionMessage | "",
      },
      blinking: false,
      blinkTimeout: undefined as number | undefined,
      notificationEnabled: false,
    },
    score: {
      total: 0,
      last: 0,
      high: undefined as number | undefined,
      newHigh: undefined as number | undefined,
      beaten: false,
    },
    game: {
      launched: false,
      done: false,
      small: false,
      hasAnswered: false,
      resultsReceived: false,
      currentRun: 0,
      currentPlace: "",
      currentPlaceEn: undefined as string | undefined,
      currentHint: "",
      nRuns: 0,
      displayName: "",
      status: GAME_STATUS.NOT_LAUNCHED as GameStatus,
    },
    chat: {
      messages: [] as ChatItem[],
      unread: false,
    },
    lastRun: {
      score: 0,
      distance: 0,
      sdistance: 0,
      delay: 0,
      sdelay: 0,
    } as LastRunSummary,
    guesses: [] as GuessBadge[],
  }),

  getters: {
    getPlayerName: (state) => {
      return (id: string | undefined): string => {
        if (!id) return "";
        return state.pseudos[id] || id;
      };
    },

    playerName(state): string {
      if (!state.playerId) return "";
      return state.pseudos[state.playerId] || state.playerId;
    },

    autozoom(): boolean {
      // Disabled to reduce tile provider usage (matches existing product choice).
      return false;
    },

    selfScore(state): number {
      const selfResult = state.leaderboard.find((rec) => rec.player === state.playerId);
      return selfResult?.score ?? 0;
    },

    finalScore(state): number | undefined {
      if (state.game.status === GAME_STATUS.FINISHED) {
        const selfResult = state.leaderboard.find((rec) => rec.player === state.playerId);
        return selfResult?.score ?? 0;
      }
      return undefined;
    },

    newHighScore(): boolean {
      const final = this.finalScore;
      const high = this.score.high;
      return typeof final !== "undefined" && (typeof high === "undefined" || final > high);
    },

    showResults(state): boolean {
      return (
        state.game.status === GAME_STATUS.CORRECTION ||
        (state.game.status === GAME_STATUS.RUNNING &&
          (state.game.resultsReceived || state.guesses.length > 0))
      );
    },
  },

  actions: {
    setGameParams(params: GameParams) {
      this.params = params;
    },

    setHighScore(score: number) {
      this.score.high = score;
    },

    setNewHighScore(score: number) {
      this.score.newHigh = score;
      this.score.beaten = true;
    },

    resetHighScore() {
      if (this.newHighScore && typeof this.finalScore !== "undefined") {
        this.score.high = this.finalScore;
      }
      if (this.score.beaten && typeof this.score.newHigh !== "undefined") {
        this.score.high = this.score.newHigh;
        this.score.newHigh = undefined;
        this.score.beaten = false;
      }
    },

    updateParam<K extends keyof PlayerParams>(key: K, value: PlayerParams[K]) {
      this.playerParams[key] = value;
    },

    showGameCreator() {
      this.ui.showGameCreator = true;
    },

    hideGameCreator() {
      this.ui.showGameCreator = false;
    },

    displayResultPopup() {
      this.ui.resultPopup = true;
    },

    hideResultPopup() {
      this.ui.resultPopup = false;
    },

    showChatBox() {
      this.ui.chatBox = true;
      this.chat.unread = false;
    },

    hideChatBox() {
      this.ui.chatBox = false;
    },

    toggleChatBox() {
      if (this.ui.chatBox) {
        this.hideChatBox();
      } else {
        this.showChatBox();
      }
    },

    enableNotifications() {
      this.ui.notificationEnabled = true;
    },

    disableNotifications() {
      this.ui.notificationEnabled = false;
    },

    addMessage(author: string, message: string) {
      const last = this.chat.messages[this.chat.messages.length - 1];
      if (last && last.type === CHAT_ITEM_TYPES.MESSAGE && last.author === author) {
        last.messages.push(message);
      } else {
        this.chat.messages.push({
          type: CHAT_ITEM_TYPES.MESSAGE,
          author,
          messages: [message],
          time: Date.now(),
        });
      }
      if (!this.ui.chatBox) {
        this.chat.unread = true;
      }
    },

    addNotification(content: ChatNotificationContent) {
      if (!this.ui.notificationEnabled) return;
      this.chat.messages.push({
        type: CHAT_ITEM_TYPES.NOTIFICATION,
        time: Date.now(),
        content,
      });
    },

    setLastRun(summary: LastRunSummary) {
      this.lastRun = { ...summary };
      this.game.resultsReceived = true;
      this.ui.resultBox = true;
    },

    clearAndHideResults() {
      this.ui.resultBox = false;
      this.guesses = [];
      this.game.resultsReceived = false;
      this.game.hasAnswered = false;
      this.lastRun = { score: 0, distance: 0, sdistance: 0, delay: 0, sdelay: 0, inside: false };
    },

    addGuess(name: string, distance: number) {
      this.guesses.push({ name, distance });
    },

    markAnswered() {
      this.game.hasAnswered = true;
    },

    addPlayer({ player, pseudo, score }: NewPlayerPayload) {
      if (player === this.playerId) return;
      if (this.leaderboard.some((item) => item.player === player)) return;
      this.leaderboard.push(score);
      if (pseudo) {
        this.pseudos[player] = pseudo;
      }
    },

    removePlayer(playerId: string) {
      const index = this.leaderboard.findIndex((rec) => rec.player === playerId);
      if (index >= 0) {
        this.leaderboard.splice(index, 1);
      }
      delete this.pseudos[playerId];
    },

    renamePlayer(playerId: string, pseudo: string) {
      this.pseudos[playerId] = pseudo;
    },

    startRunTimer() {
      this.stopRunTimer();
      const duration = this.params?.duration ?? 10;
      const blinkDelaySec = 3;
      const delayMs = Math.max(0, (duration - blinkDelaySec) * 1000);
      this.ui.blinkTimeout = window.setTimeout(() => {
        this.ui.blinking = true;
      }, delayMs);
    },

    stopRunTimer() {
      if (typeof this.ui.blinkTimeout !== "undefined") {
        window.clearTimeout(this.ui.blinkTimeout);
        this.ui.blinkTimeout = undefined;
      }
      this.ui.blinking = false;
    },

    initialize(payload: InitPayload) {
      this.pseudos = { ...payload.pseudos };
      this.playerId = payload.player;
      this.game.currentRun = payload.current + 1;
      this.game.nRuns = payload.runs;
      this.game.displayName = payload.game_name;
      this.leaderboard = [...payload.leaderboard];
      this.game.launched = payload.launched;
      this.ui.state = {
        transition: false,
        hint: false,
        duration: -1,
        message: "",
      };
    },

    updateStatus(event: StatusUpdateEvent) {
      switch (event.status) {
        case GAME_STATUS.LAUNCHING:
          this.setLaunching(event.payload);
          break;
        case GAME_STATUS.RUNNING:
          this.setRunning(event.payload);
          break;
        case GAME_STATUS.CORRECTION:
          this.setCorrection(event.payload);
          break;
        case GAME_STATUS.FINISHED:
          this.setFinished(event.payload);
          break;
        case GAME_STATUS.NOT_LAUNCHED:
          break;
      }
      this.game.status = event.status;
    },

    setLaunching(payload: LaunchStatusPayload) {
      this.resetHighScore();
      this.clearAndHideResults();
      this.stopRunTimer();

      this.game.currentRun = 1;
      this.game.nRuns = payload.runs;
      this.game.launched = true;
      this.game.done = false;
      this.game.small = payload.small_scale;

      this.addNotification({
        type: this.firstLaunch
          ? CHAT_ITEM_TYPES.NOTIF_LAUNCH
          : CHAT_ITEM_TYPES.NOTIF_RELAUNCH,
        from: payload.by,
      });

      this.leaderboard = this.leaderboard.map((item) => ({
        ...item,
        score: 0,
        dist: "-",
        delta: "-",
      }));
      this.ui.resultPopup = false;
      this.ui.showGameCreator = false;
      this.ui.state = {
        transition: true,
        hint: false,
        message: "beforeGameStart",
        duration: 3,
      };
      this.firstLaunch = false;
    },

    setRunning(payload: RunningStatusPayload) {
      this.clearAndHideResults();
      this.game.nRuns = payload.total;
      this.game.currentRun = payload.current + 1;
      this.game.currentPlace = payload.hint;
      this.game.currentPlaceEn = payload.hint_en;
      this.game.currentHint = "";
      this.ui.state = {
        transition: false,
        hint: true,
        duration: this.params?.duration ?? 10,
        message: "",
      };
      this.startRunTimer();
      this.addNotification({
        type: CHAT_ITEM_TYPES.NOTIF_NEW_HINT,
        hint: payload.hint,
        hint_en: payload.hint_en,
      });
    },

    setCorrection(payload: CorrectionStatusPayload) {
      this.stopRunTimer();
      this.game.done = payload.done;
      this.ui.state = {
        transition: true,
        hint: false,
        message: payload.done ? "beforeGameEnd" : "beforeNewRun",
        duration: payload.wait_time,
      };
      this.leaderboard = [...payload.leaderboard];
      this.ui.resultBox = true;
    },

    setFinished(payload: FinishedStatusPayload) {
      this.stopRunTimer();
      this.game.launched = false;
      this.game.hasAnswered = false;
      this.ui.state = {
        transition: false,
        hint: false,
        duration: -1,
        message: "",
      };
      this.leaderboard = [...payload.leaderboard];
      this.ui.resultPopup = true;
      if (payload.leaderboard.length > 0) {
        this.addNotification({
          type: CHAT_ITEM_TYPES.NOTIF_WINNER,
          player: payload.leaderboard[0].player,
          score: payload.leaderboard[0].score,
        });
      }
    },
  },
});
