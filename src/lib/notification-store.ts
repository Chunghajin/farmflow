import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type NotifLevel = 0 | 1 | 2 | 3;
export type NotifType = 'alert' | 'nudge' | 'achievement' | 'system';

export interface AppNotif {
  id: string;
  level: NotifLevel;
  type: NotifType;
  title: string;
  body: string;
  route?: string;
  isRead: boolean;
  createdAt: string;
}

interface NotifState {
  notifications: AppNotif[];
  markRead: (id: string) => void;
  markAllRead: () => void;
  dismiss: (id: string) => void;
  upsertNotif: (n: AppNotif) => void;
}

export const useNotifStore = create<NotifState>()(
  persist(
    (set) => ({
      notifications: [],

      markRead: (id) => set((s) => ({
        notifications: s.notifications.map((n) =>
          n.id === id ? { ...n, isRead: true } : n,
        ),
      })),

      markAllRead: () => set((s) => ({
        notifications: s.notifications.map((n) => ({ ...n, isRead: true })),
      })),

      dismiss: (id) => set((s) => ({
        notifications: s.notifications.filter((n) => n.id !== id),
      })),

      upsertNotif: (n) => set((s) => {
        const exists = s.notifications.some((x) => x.id === n.id);
        return exists ? s : { notifications: [n, ...s.notifications] };
      }),
    }),
    {
      name: 'farmflow-notifs-v1',
      storage: createJSONStorage(() => AsyncStorage),
    },
  ),
);

export const unreadCount = (notifs: AppNotif[]) =>
  notifs.filter((n) => !n.isRead && n.level >= 2).length;
