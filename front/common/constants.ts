export const COLORS = {
  TRUE: "blue",
  SELF: "red",
  BASE: "purple",
} as const;

export const MAP_ANIMATION = {
  duration: 0.5,
  deltaPad: 0.5,
} as const;

export const GAME_STATUS = {
  NOT_LAUNCHED: "not-launched",
  LAUNCHING: "before-start",
  RUNNING: "running",
  CORRECTION: "correction",
  FINISHED: "finished",
} as const;

export const TRANSITION_TEXT = {
  beforeNewRun: "Prochaine manche dans ",
  beforeGameEnd: "Partie finie, palmarès dans ",
  beforeGameStart: "Début de partie dans ",
} as const;

export const CHAT_ITEM_TYPES = {
  MESSAGE: "message",
  NOTIFICATION: "notification",
  NOTIF_NEW_SCORE: "notif-new-score",
  NOTIF_LAUNCH: "notif-launch",
  NOTIF_RELAUNCH: "notif-relaunch",
  NOTIF_WINNER: "notif-winner",
  NOTIF_NEW_HINT: "notif-new-hint",
} as const;
