import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import { useSession } from '@/state/session';
import type { InventoryChangedEvent, ListChangedEvent } from '@freshhome/shared';
import { toast } from '@/components/Toaster';
import i18n from '@/i18n';
import { API_URL, isWeb } from './http';
import { queryKeys, useMe } from './queries';

/**
 * Keeps a socket to /realtime while signed in. Server events are hints: the
 * client invalidates the affected queries and refetches from the source of truth.
 *
 * The server joins the socket to the user's households at connect time; any
 * household created or joined later is subscribed explicitly (household.subscribe),
 * and the subscription is re-sent after every reconnect.
 */
export function useRealtimeSync(): void {
  const qc = useQueryClient();
  const signedIn = useSession((s) => s.status === 'signedIn');
  const me = useMe();
  const socketRef = useRef<Socket | null>(null);
  const householdIds = (me.data?.households ?? []).map((h) => h.id).sort().join(',');
  const idsRef = useRef(householdIds);
  idsRef.current = householdIds;

  useEffect(() => {
    // The PWA is served same-origin (API_URL empty) — that must still connect.
    if (!signedIn || (!API_URL && !isWeb)) return;
    const socket: Socket = io(`${API_URL}/realtime`, {
      transports: ['websocket'],
      // Fresh token on every (re)connect attempt.
      auth: (cb) => {
        useSession
          .getState()
          .getAccessToken()
          .then((token) => cb({ token }))
          .catch(() => cb({}));
      },
      reconnectionDelayMax: 10_000,
    });
    socketRef.current = socket;

    const subscribeAll = () => {
      for (const id of idsRef.current.split(',').filter(Boolean)) socket.emit('household.subscribe', { householdId: id });
    };
    const refreshHousehold = () => void qc.invalidateQueries({ queryKey: queryKeys.me });

    socket.on('ready', () => {
      subscribeAll();
      // Anything may have changed while we were disconnected.
      refreshHousehold();
      void qc.invalidateQueries({ queryKey: ['lists'] });
      void qc.invalidateQueries({ queryKey: ['list'] });
    });
    socket.on('list.changed', (e: ListChangedEvent) => {
      void qc.invalidateQueries({ queryKey: ['lists', e.householdId] });
      void qc.invalidateQueries({ queryKey: ['list', e.listId] });
      // Attribution for other members' changes ("Μαρία: πρόσθεσε «γάλα»"); your own are silent.
      if (e.actor.id !== useSession.getState().user?.id && e.actor.displayName) {
        toast({ message: i18n.t(`lists.activity.${e.action}`, { name: e.actor.displayName.split(' ')[0], item: e.itemName ?? '' }) });
      }
    });
    socket.on('spending.changed', (e: { householdId: string }) => {
      void qc.invalidateQueries({ queryKey: ['spending', e.householdId] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    });
    socket.on('inventory.changed', (e: InventoryChangedEvent) => {
      void qc.invalidateQueries({ queryKey: ['inventory', e.householdId] });
      if (e.actor.id !== useSession.getState().user?.id && e.actor.displayName && e.action !== 'CHECKOUT') {
        toast({ message: i18n.t(`pantry.activity.${e.action}`, { name: e.actor.displayName.split(' ')[0], item: e.itemName ?? '', count: e.count ?? 0 }) });
      }
    });
    socket.on('household.member_joined', refreshHousehold);
    socket.on('household.member_left', refreshHousehold);
    socket.on('household.updated', refreshHousehold);

    return () => {
      socket.removeAllListeners();
      socket.close();
      socketRef.current = null;
    };
  }, [signedIn, qc]);

  // New household created/joined during this connection → subscribe to its room.
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket?.connected) return;
    for (const id of householdIds.split(',').filter(Boolean)) socket.emit('household.subscribe', { householdId: id });
  }, [householdIds]);
}
