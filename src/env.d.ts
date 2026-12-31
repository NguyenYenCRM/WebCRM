import type { WebCrmApi } from '../shared/ipc';

declare global {
  interface Window {
    webcrm: WebCrmApi;
  }
}
