export const en = {
  meta: {
    skip: 'Skip to content',
    language: 'Language',
    switchTo: 'Bahasa Indonesia',
  },
  nav: {
    home: 'Xentinel home',
    games: 'Games',
    rooms: 'Rooms',
    settings: 'Settings',
    menu: 'Menu',
    close: 'Close menu',
  },
  home: {
    title: 'Brain battles for one screen or a whole room',
    lead: 'Mental math, memory, logic and spatial challenges inspired by Clash of Champions. Play alone, pass one device around, or have everyone join from their own phone.',
    pickGame: 'Pick a game',
    startRoom: 'Start a room',
    pipHello: 'Pip, the Xentinel penguin. Click him to say hello.',
  },
  modes: {
    solo: 'Solo',
    oneDevice: 'One device',
    multiDevice: 'Every device',
  },
  pending: {
    gamesTitle: 'The game list is still being charted',
    gamesBody: 'Pip is mapping every challenge onto the ice. The full list arrives in the next phase.',
    roomsTitle: 'Rooms open soon',
    roomsBody: 'This is where everyone in the room will join with a code from their own phone.',
    settingsTitle: 'Settings are on their way',
    settingsBody: 'Sound, display, gameplay, language and accessibility controls will live here. Your choices already save on this device.',
    back: 'Back to the surface',
  },
  notFound: {
    title: 'Nothing down here but krill',
    body: 'This page does not exist. Check the address or head back to the surface.',
  },
  footer: {
    disclaimer: 'Fan-made and free. Games are inspired by Clash of Champions; Xentinel is not affiliated with Ruangguru.',
    saved: 'No account needed. Settings and scores stay on this device.',
  },
}

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> }
export type Dict = Widen<typeof en>
