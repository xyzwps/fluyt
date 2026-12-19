import type { AppMeta } from '@fluyt/app-kit'


/**
 * AppMeta: this app's outward shape for the @fluyt/app-kit renderer shell.
 *
 * Only facts about this app itself: the icon is the one file at the app root, and the
 * app-kit shell handles window chrome and layout.
 */
export const app: AppMeta = {
  name: 'Fluyt Icon Helper',
  description: 'One SVG in, standard Electron icons out: icon.ico, icon.icns and a 512 px icon.png',
  // dialog asks for targets and picks files; reading the SVG and writing both outputs go to the bundled backend (the target comes from saveFile)
  frameless: true,
  defaultWidth: 720,
  defaultHeight: 780
}
