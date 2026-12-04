import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { useAuth } from '@/components/auth-provider';
import { supabase } from '../../lib/supabase';
import { KlippColors } from '@/lib/brand';

export function NotificationTabIcon({ color }: { color: string }) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const [unread, setUnread] = useState(0);

  const loadUnread = useCallback(async () => {
    if (!userId) {
      setUnread(0);
      return;
    }
    try {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('show_in_app', true)
        .is('read_at', null);
      if (!error) setUnread(count ?? 0);
    } catch {
      // Keep the last known badge while the inbox is temporarily unavailable.
    }
  }, [userId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadUnread();
      return undefined;
    });
    return () => { active = false; };
  }, [loadUnread]);

  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`notification-tab-badge:${userId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      }, () => { void loadUnread(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [userId, loadUnread]);

  return (
    <View style={styles.container}>
      <SymbolView name={{ ios: 'bell', android: 'notifications', web: 'notifications' }} tintColor={color} size={20} />
      {unread > 0 && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: 28, height: 24, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -7, right: -9, minWidth: 16, height: 16, paddingHorizontal: 3, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: KlippColors.danger, borderWidth: 1, borderColor: KlippColors.white },
  badgeText: { color: KlippColors.white, fontSize: 9, fontWeight: '800' },
});
