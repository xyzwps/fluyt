import type { AppMeta } from '@fluyt/app-kit'


/**
 * S3: the UI for object storage.
 *
 * Everything network- and disk-related lives in the backend process that ships
 * in the app directory (`backend.ts`, bundled to `backend.js` by `fluyt build`): the
 * window makes no requests and touches no disk.
 *
 * `dialog` only serves "let the user pick a local path" (upload sources, download
 * destinations; creating a folder picks no image); the bytes are read and written
 * by the backend process itself at that path. Copying a temporary link goes
 * through the browser-native clipboard, and `settings` stores the list of sources.
 */
export const app: AppMeta = {
  name: 'Fluyt S3',
  description: 'Browse buckets and objects on an S3-compatible store: browse, upload, download, preview, delete, copy temporary links',
  // The app fills the whole window itself: the top bar, left rail and table each
  // bring their own padding — an app-kit margin on top would be a white border in the window
  flush: true,
  frameless: true,
  defaultWidth: 1180,
  defaultHeight: 760
}
