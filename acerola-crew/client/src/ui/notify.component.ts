// Notifications (opt-in): the browser Notification for alerts while the tab is hidden, notice sounds (the "needs you" bell and
// the completion pop, through the UI sound board) and the counter in the tab title when agents are waiting for you.
import type { Notice } from '../../../shared/types.type';
import type { SoundBoard } from '../audio/board.component';
import type { UiComponent, UiContext } from './context.type';
import { computeCounters } from './model.module';
import { tr } from '../../../shared/i18n.module';

const BASE_TITLE = 'Crew';
const NOTIFICATION_ICON = '/assets/brand/favicon-32.png';

/** What the browser says about notifications: unsupported, or the permission state. */
export type NotificationState = 'unsupported' | 'default' | 'granted' | 'denied';

/** The browser's notification permission, or "unsupported" where there is no Notification API. */
export function notificationState(): NotificationState {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

/** Plays the notice sounds, raises browser notifications for alerts and keeps the tab title counting who needs you. */
export class Notifier implements UiComponent {
  private lastTitle = '';

  constructor(
    private ctx: UiContext,
    private sounds: SoundBoard,
  ) {
    ctx.store.on('notice', (notice) => this.onNotice(notice));
  }

  /** Asks for the notification permission when the option is switched on. Returns the final state. */
  async enableBrowserNotifications(): Promise<NotificationState> {
    const state = notificationState();
    if (state === 'unsupported' || state === 'denied' || state === 'granted') return state;
    try {
      return await Notification.requestPermission();
    } catch {
      return notificationState();
    }
  }

  render(): void {
    // Live, even during the timelapse: the tab title says who needs you right now.
    const waiting = computeCounters(this.ctx.store.liveSnapshot).waiting;
    const title = waiting > 0 ? `(${waiting}) ${BASE_TITLE}` : BASE_TITLE;
    if (title !== this.lastTitle) {
      this.lastTitle = title;
      document.title = title;
    }
  }

  private onNotice(notice: Notice): void {
    // The bell rings even with the tab hidden (it is what calls you back); the pop only with the tab in sight.
    if (notice.level === 'alert') this.sounds.play('chime');
    else if (notice.level === 'success') this.sounds.play('pop');
    const wantsBrowserAlert =
      notice.level === 'alert' && this.ctx.prefs.browserNotifications && document.hidden && notificationState() === 'granted';
    if (wantsBrowserAlert) this.raiseBrowserNotification(notice);
  }

  private raiseBrowserNotification(notice: Notice): void {
    try {
      const notification = new Notification(tr('Crew — precisa de você'), {
        body: notice.text,
        tag: notice.agentId ?? notice.id,
        icon: NOTIFICATION_ICON,
      });
      notification.onclick = () => {
        window.focus();
        if (notice.agentId && this.ctx.agent(notice.agentId)) this.ctx.select({ type: 'agent', id: notice.agentId }, { focus: true });
        notification.close();
      };
    } catch {
      // Some browsers only allow notifications through a service worker; the toast keeps showing.
    }
  }
}
